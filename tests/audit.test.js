// End-to-end over the fake portal. Every expected number below is derived by
// hand from the fixture in fake-hubspot.js, not computed by the code under test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { HubSpotClient } from '../lib/hubspot-client.js';
import { runAudit } from '../lib/audit.js';
import { auditToCsv } from '../lib/report.js';
import { createFakeHubSpot, buildFixture, NOW, XSS_NAME } from './fake-hubspot.js';

async function audit(fakeOptions, auditOptions = {}) {
    const fake = createFakeHubSpot(buildFixture(), fakeOptions);
    const client = new HubSpotClient({
        token: 'pat-test', fetchImpl: fake.fetchImpl, sleep: async () => {}, minIntervalMs: 0, searchMinIntervalMs: 0
    });
    const result = await runAudit(client, { now: NOW, ...auditOptions });
    const byId = Object.fromEntries(result.findings.map((f) => [f.id, f]));
    return { result, byId, fake };
}

test('full audit of the fixture portal', async (t) => {
    const { result, byId } = await audit();

    await t.test('finding ids are unique', () => {
        assert.equal(new Set(result.findings.map((f) => f.id)).size, result.findings.length);
    });

    await t.test('contact completeness: exact counts per field', () => {
        const f = byId['contacts-fill'];
        // Owner is missing on 100 of 250 (40%) but is not a key field: warning, not critical.
        assert.equal(f.severity, 'warning');
        assert.match(f.details, /Email: 10 missing \(4\.0%\)/);
        assert.match(f.details, /First name: 20 missing \(8\.0%\)/);
        assert.match(f.details, /Last name: 5 missing \(2\.0%\)/);
        assert.match(f.details, /Lifecycle stage: 50 missing \(20\.0%\)/);
        assert.match(f.details, /Contact owner: 100 missing \(40\.0%\)/);
    });

    await t.test('duplicate emails are matched case- and whitespace-insensitively', () => {
        const f = byId['contacts-duplicate-email'];
        assert.equal(f.severity, 'warning');
        assert.match(f.description, /^1 email address shared by 2 contacts/);
        assert.equal(f.details, 'dup@example.com (2 contacts)');
        assert.equal(f.coverage, 'Scanned all 250 contacts.');
    });

    await t.test('contacts sharing a full name', () => {
        const f = byId['contacts-duplicate-name'];
        assert.equal(f.severity, 'info');
        assert.match(f.description, /^1 full name shared by 3 contacts/);
    });

    await t.test('malformed emails', () => {
        const f = byId['contacts-invalid-email'];
        assert.equal(f.severity, 'critical');
        assert.equal(f.details, 'not-an-email (contact 11)\nfoo@bar (contact 12)');
    });

    await t.test('company completeness and duplicate domains', () => {
        assert.equal(byId['companies-fill'].severity, 'info');
        assert.match(byId['companies-fill'].details, /Company domain: 6 missing \(5\.0%\)/);

        const f = byId['companies-duplicate-domain'];
        assert.equal(f.severity, 'warning');
        assert.equal(f.details, 'acme.com (3 companies)');
    });

    await t.test('open deals: 9 of 30 overdue, missing amount and close date', () => {
        const overdue = byId['deals-overdue'];
        assert.equal(overdue.severity, 'critical');
        assert.match(overdue.description, /^9 of 30 open deals \(30\.0%\)/);

        const fill = byId['deals-fill'];
        assert.equal(fill.severity, 'info');
        assert.match(fill.details, /Amount: 3 missing \(10\.0%\)/);
        assert.match(fill.details, /Close date: 3 missing \(10\.0%\)/);
        assert.match(fill.details, /Deal owner: 0 missing/);
    });

    await t.test('pipelines: one empty pipeline and one unused stage', () => {
        assert.equal(byId['pipelines-deal-length'].severity, 'passed');
        const f = byId['pipelines-deal-unused'];
        assert.equal(f.severity, 'warning');
        assert.equal(f.details, 'Partner (entire pipeline empty)\nSales → Negotiation');
    });

    await t.test('contact properties: descriptions, shared labels, usage', () => {
        const descriptions = byId['properties-contact-descriptions'];
        assert.equal(descriptions.severity, 'info');
        assert.match(descriptions.description, /^2 of 4 custom contact properties have no description \(50\.0%\)/);

        assert.equal(byId['properties-contact-labels'].details, '"score": c_score, c_score2');

        const usage = byId['properties-contact-usage'];
        assert.equal(usage.severity, 'warning');
        assert.equal(usage.details, 'Legacy ID (c_legacy): empty\nRare field (c_rare): 2 filled (0.8%)');
        assert.match(usage.coverage, /^Measured 4 of 4 custom contact properties against 250 records\.$/);
    });

    await t.test('objects without or with healthy custom properties', () => {
        assert.equal(byId['properties-company-definitions'].severity, 'info');
        assert.equal(byId['properties-deal-descriptions'].severity, 'passed');
        assert.equal(byId['properties-deal-usage'].severity, 'passed');
    });

    await t.test('workflows: one stale, one shared name, one placeholder', () => {
        const stale = byId['workflows-stale'];
        assert.equal(stale.severity, 'info');
        assert.equal(stale.details, 'Unnamed workflow: last edited 2025-01-01');

        const naming = byId['workflows-naming'];
        assert.equal(naming.severity, 'warning');
        assert.equal(naming.details, '"nurture" used by 2 workflows\nUnnamed workflow');
    });

    await t.test('records owned by the deactivated owner', () => {
        const f = byId['owners-deactivated'];
        assert.equal(f.severity, 'warning');
        assert.match(f.description, /^12 records still assigned to 1 deactivated owner/);
        assert.equal(f.details, 'contacts: 10\ncompanies: 0\ndeals: 2');
    });

    await t.test('super admins and API usage', () => {
        assert.equal(byId['users-super-admins'].severity, 'warning');
        assert.match(byId['users-super-admins'].description, /^4 of 6 users are super admins/);

        assert.equal(byId['api-usage'].severity, 'warning');
        assert.match(byId['api-usage'].description, /90\.0%/);
    });

    await t.test('summary adds up and nothing was skipped', () => {
        const total = Object.values(result.summary).reduce((a, b) => a + b, 0);
        assert.equal(total, result.findings.length);
        assert.equal(result.summary.skipped, 0);
        assert.deepEqual(result.summary, { critical: 2, warning: 10, info: 6, passed: 3, skipped: 0 });
    });

    await t.test('links point at the audited portal', () => {
        assert.equal(byId['contacts-fill'].link, 'https://app.hubspot.com/contacts/123456/objects/0-1/views/all/list');
    });

    await t.test('CSV has one row per finding and survives hostile text', () => {
        const csv = auditToCsv(result);
        assert.equal(csv.trimEnd().split('\r\n"').length, result.findings.length + 1);
        assert.ok(csv.includes(XSS_NAME.toLowerCase().replace(/"/g, '""')));
    });
});

test('a scan limit is reported as partial coverage, not as a clean result', async () => {
    const { byId } = await audit({}, { maxScanRecords: 100 });
    assert.equal(
        byId['contacts-duplicate-email'].coverage,
        'Scanned the first 100 of 250 contacts (scan limit reached), so counts are a lower bound.'
    );
    // Completeness uses Search totals, so it stays exact.
    assert.match(byId['contacts-fill'].details, /Contact owner: 100 missing/);
});

test('a missing scope becomes a "not checked" finding and the audit continues', async () => {
    const { result, byId } = await audit({ forbidden: ['/settings/v3/users', '/automation/v4/flows'] });

    assert.equal(result.summary.skipped, 2);
    assert.equal(byId['users-super-admins'].severity, 'skipped');
    assert.match(byId['users-super-admins'].description, /settings\.users\.read/);
    assert.equal(byId.workflows.severity, 'skipped');
    assert.equal(byId['api-usage'].severity, 'warning');
});

test('an invalid token aborts the audit', async () => {
    const client = new HubSpotClient({
        token: 'bad', fetchImpl: async () => new Response('{}', { status: 401 }), minIntervalMs: 0
    });
    await assert.rejects(runAudit(client, { now: NOW }), /invalid or expired/);
});

test('property usage can be switched off', async () => {
    const on = await audit();
    const off = await audit({}, { propertyUsage: false });
    assert.equal(off.byId['properties-contact-usage'], undefined);
    assert.ok(off.byId['properties-contact-descriptions']);
    // Saved calls: 4 contact + 1 deal custom properties, plus the deal total they are measured against.
    assert.equal(on.fake.calls.length - off.fake.calls.length, 6);
});

test('rate limiting mid-audit does not change the result', async () => {
    const clean = await audit();
    const limited = await audit({ rateLimitFirst: 5 });
    assert.deepEqual(limited.result.findings, clean.result.findings);
});
