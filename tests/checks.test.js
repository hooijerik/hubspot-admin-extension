import test from 'node:test';
import assert from 'node:assert/strict';
import * as checks from '../lib/checks.js';
import { csvCell } from '../lib/report.js';

test('normalizeDomain strips protocol, www, path and case', () => {
    assert.equal(checks.normalizeDomain('https://www.Acme.com/about?x=1'), 'acme.com');
    assert.equal(checks.normalizeDomain(' ACME.COM '), 'acme.com');
    assert.equal(checks.normalizeDomain('sub.acme.com'), 'sub.acme.com');
    assert.equal(checks.normalizeDomain(undefined), '');
});

test('isValidEmail', () => {
    for (const ok of ['a@b.co', 'first.last+tag@sub.example.com', ' a@b.nl ']) {
        assert.equal(checks.isValidEmail(ok), true, ok);
    }
    for (const bad of ['', 'plain', 'a@b', 'a b@c.com', '@b.com', 'a@b.c']) {
        assert.equal(checks.isValidEmail(bad), false, bad);
    }
});

test('findDuplicateGroups ignores empty keys and sorts largest first', () => {
    const records = [
        { id: '1', k: 'a' }, { id: '2', k: 'b' }, { id: '3', k: 'b' },
        { id: '4', k: '' }, { id: '5', k: '' }, { id: '6', k: 'c' }, { id: '7', k: 'c' }, { id: '8', k: 'c' }
    ];
    assert.deepEqual(checks.findDuplicateGroups(records, (r) => r.k), [
        { key: 'c', ids: ['6', '7', '8'] },
        { key: 'b', ids: ['2', '3'] }
    ]);
});

test('checkFillRates severity thresholds', () => {
    const run = (missing, key = false) => checks.checkFillRates({
        id: 'x', noun: 'contacts', total: 100, fields: [{ label: 'Field', missing, key }]
    }).severity;

    assert.equal(run(0), 'passed');
    assert.equal(run(2), 'passed');
    assert.equal(run(3), 'info');
    assert.equal(run(10), 'info');
    assert.equal(run(11), 'warning');
    assert.equal(run(60), 'warning');
    assert.equal(run(25, true), 'warning');
    assert.equal(run(26, true), 'critical');
});

test('checkFillRates with no records is informational, not a pass', () => {
    const f = checks.checkFillRates({ id: 'x', noun: 'contacts', total: 0, fields: [{ label: 'Email', missing: 0 }] });
    assert.equal(f.severity, 'info');
});

test('duplicates above 5% of scanned records are critical', () => {
    const contacts = [
        ...Array.from({ length: 6 }, (_, i) => ({ id: `d${i}`, properties: { email: 'same@x.com' } })),
        ...Array.from({ length: 94 }, (_, i) => ({ id: `u${i}`, properties: { email: `u${i}@x.com` } }))
    ];
    assert.equal(checks.checkDuplicateContactEmails({ contacts, total: 100, truncated: false }).severity, 'critical');
});

test('long detail lists are capped with a remainder line', () => {
    const contacts = Array.from({ length: 40 }, (_, i) => ({ id: String(i), properties: { email: `bad${i}` } }));
    const lines = checks.checkInvalidEmails({ contacts, total: 40, truncated: false }).details.split('\n');
    assert.equal(lines.length, checks.THRESHOLDS.maxDetailLines + 1);
    assert.equal(lines.at(-1), '… and 15 more');
});

test('checkPipelines flags pipelines over the stage limit and skips unmeasured counts', () => {
    const stages = Array.from({ length: 11 }, (_, i) => ({ label: `S${i}`, count: null }));
    const findings = checks.checkPipelines({ noun: 'deal', pipelines: [{ label: 'Big', stages }] });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].severity, 'warning');
    assert.equal(findings[0].details, 'Big: 11 stages');
});

test('checkWorkflows: mostly-inactive portal with stale workflows is a warning', () => {
    const now = Date.parse('2026-06-01T00:00:00Z');
    const flows = [
        { id: '1', name: 'Active one', isEnabled: true, updatedAt: '2026-05-01T00:00:00Z' },
        { id: '2', name: 'Old A', isEnabled: false, updatedAt: '2024-01-01T00:00:00Z' },
        { id: '3', name: 'Old B', isEnabled: false, updatedAt: '2025-12-04T00:00:00Z' }
    ];
    const [stale, naming] = checks.checkWorkflows({ flows, now });
    assert.equal(stale.severity, 'warning');
    // 2025-12-04 is 179 days before now: not stale yet.
    assert.equal(stale.details, 'Old A: last edited 2024-01-01');
    assert.equal(naming.severity, 'passed');
});

test('checkDeactivatedOwnerRecords passes when there is nothing to reassign', () => {
    assert.equal(checks.checkDeactivatedOwnerRecords({ deactivatedOwners: 0, counts: {} }).severity, 'passed');
    assert.equal(checks.checkDeactivatedOwnerRecords({ deactivatedOwners: 3, counts: { contacts: 0 } }).severity, 'passed');
});

test('checkSuperAdmins threshold', () => {
    const users = (admins) => Array.from({ length: 10 }, (_, i) => ({ id: String(i), email: `u${i}@x.com`, superAdmin: i < admins }));
    assert.equal(checks.checkSuperAdmins({ users: users(3) }).severity, 'passed');
    assert.equal(checks.checkSuperAdmins({ users: users(4) }).severity, 'warning');
});

test('checkApiUsage thresholds', () => {
    const run = (currentUsage) => checks.checkApiUsage({ usage: [{ name: 'daily', currentUsage, usageLimit: 1000 }] }).severity;
    assert.equal(run(799), 'passed');
    assert.equal(run(800), 'warning');
    assert.equal(run(950), 'critical');
    assert.equal(checks.checkApiUsage({ usage: [] }).severity, 'info');
});

test('skippedFinding never reads as a verdict', () => {
    const f = checks.skippedFinding('users', 'security', 'super admin access', Object.assign(new Error('no scope'), { status: 403 }));
    assert.equal(f.severity, 'skipped');
    assert.equal(f.title, 'Not checked: super admin access');
    assert.match(f.recommendation, /scope/);
});

test('csvCell quotes, escapes and defuses formulas', () => {
    assert.equal(csvCell('plain'), '"plain"');
    assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
    assert.equal(csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
    assert.equal(csvCell('+31 6 1234'), '"\'+31 6 1234"');
    assert.equal(csvCell(undefined), '""');
    assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
});
