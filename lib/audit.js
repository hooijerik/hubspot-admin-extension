// Audit orchestration: fetches portal data through HubSpotClient and feeds it
// to the pure checks. A step that fails (missing scope, API error) becomes a
// 'skipped' finding instead of aborting the audit or inventing a result.

import * as checks from './checks.js';

export const DEFAULT_OPTIONS = {
    maxScanRecords: 50000,          // per object, for scans that need every record
    propertyUsage: true,            // one Search call per custom property
    maxPropertiesPerObject: 100,
    maxStageCounts: 60              // skip per-stage counts beyond this many stages
};

export const CATEGORIES = [
    { id: 'data-quality', label: 'Data Quality' },
    { id: 'configuration', label: 'Configuration' },
    { id: 'automation', label: 'Automation' },
    { id: 'security', label: 'Users & Security' }
];

const OBJECTS = [
    { type: 'contacts', noun: 'contact', typeId: '0-1' },
    { type: 'companies', noun: 'company', typeId: '0-2' },
    { type: 'deals', noun: 'deal', typeId: '0-3' }
];

const missing = (propertyName) => ({ propertyName, operator: 'NOT_HAS_PROPERTY' });
const OPEN_DEAL = { propertyName: 'hs_is_closed', operator: 'EQ', value: 'false' };

export async function runAudit(client, options = {}) {
    const opts = { ...DEFAULT_OPTIONS, ...options };
    const now = opts.now ?? Date.now();
    const onProgress = opts.onProgress ?? (() => {});
    const startedAt = new Date(now).toISOString();
    const findings = [];
    const totals = {};

    // A bad token fails here, before any check runs.
    const account = await client.request('/account-info/v3/details');
    const links = buildLinks(account);

    const steps = [];
    const step = (label, id, category, title, run) => steps.push({ label, id, category, title, run });
    const total = async (type) => (totals[type] ??= await client.searchTotal(type));

    step('Measuring contact completeness', 'contacts-fill', 'data-quality', 'contact completeness', async () => {
        const count = await total('contacts');
        const fields = [];
        for (const [name, label, key] of [
            ['email', 'Email', true],
            ['firstname', 'First name', false],
            ['lastname', 'Last name', false],
            ['lifecyclestage', 'Lifecycle stage', false],
            ['hubspot_owner_id', 'Contact owner', false]
        ]) {
            fields.push({ label, key, missing: count ? await client.searchTotal('contacts', [missing(name)]) : 0 });
        }
        return checks.checkFillRates({ id: 'contacts-fill', noun: 'contacts', total: count, fields, link: links.contacts });
    });

    step('Scanning contacts for duplicates', 'contacts-scan', 'data-quality', 'contact duplicates and email validity', async () => {
        const { results, truncated } = await client.getAll('/crm/v3/objects/contacts', {
            params: { properties: 'email,firstname,lastname' },
            maxRecords: opts.maxScanRecords
        });
        const input = { contacts: results, total: await total('contacts'), truncated };
        return [
            checks.checkDuplicateContactEmails({ ...input, link: links.contactDuplicates }),
            checks.checkDuplicateContactNames({ ...input, link: links.contactDuplicates }),
            checks.checkInvalidEmails({ ...input, link: links.contacts })
        ];
    });

    step('Measuring company completeness', 'companies-fill', 'data-quality', 'company completeness', async () => {
        const count = await total('companies');
        const fields = [];
        for (const [name, label, key] of [
            ['domain', 'Company domain', true],
            ['name', 'Company name', false],
            ['hubspot_owner_id', 'Company owner', false]
        ]) {
            fields.push({ label, key, missing: count ? await client.searchTotal('companies', [missing(name)]) : 0 });
        }
        return checks.checkFillRates({ id: 'companies-fill', noun: 'companies', total: count, fields, link: links.companies });
    });

    step('Scanning companies for duplicates', 'companies-scan', 'data-quality', 'company duplicates', async () => {
        const { results, truncated } = await client.getAll('/crm/v3/objects/companies', {
            params: { properties: 'domain,name' },
            maxRecords: opts.maxScanRecords
        });
        return checks.checkDuplicateCompanyDomains({
            companies: results, total: await total('companies'), truncated, link: links.companyDuplicates
        });
    });

    step('Checking open deals', 'deals-open', 'data-quality', 'open deal hygiene', async () => {
        const openTotal = await client.searchTotal('deals', [OPEN_DEAL]);
        if (!openTotal) return checks.checkOverdueDeals({ openTotal, overdue: 0 });
        const overdue = await client.searchTotal('deals', [
            OPEN_DEAL,
            { propertyName: 'closedate', operator: 'LT', value: String(now) }
        ]);
        const fields = [];
        for (const [name, label, key] of [
            ['amount', 'Amount', true],
            ['closedate', 'Close date', true],
            ['hubspot_owner_id', 'Deal owner', false]
        ]) {
            fields.push({ label, key, missing: await client.searchTotal('deals', [OPEN_DEAL, missing(name)]) });
        }
        return [
            checks.checkOverdueDeals({ openTotal, overdue, link: links.deals }),
            checks.checkFillRates({ id: 'deals-fill', noun: 'open deals', total: openTotal, fields, link: links.deals })
        ];
    });

    step('Reviewing deal pipelines', 'pipelines-deal', 'configuration', 'deal pipelines', async () => {
        const data = await client.request('/crm/v3/pipelines/deals');
        const raw = (data.results || []).filter((p) => !p.archived);
        const stageTotal = raw.reduce((sum, p) => sum + (p.stages || []).length, 0);
        const countStages = stageTotal <= opts.maxStageCounts;
        const pipelines = [];
        for (const pipeline of raw) {
            const stages = [];
            for (const stage of pipeline.stages || []) {
                stages.push({
                    label: stage.label,
                    count: countStages
                        ? await client.searchTotal('deals', [
                            { propertyName: 'pipeline', operator: 'EQ', value: pipeline.id },
                            { propertyName: 'dealstage', operator: 'EQ', value: stage.id }
                        ])
                        : null
                });
            }
            pipelines.push({ label: pipeline.label, stages });
        }
        return checks.checkPipelines({ noun: 'deal', pipelines });
    });

    for (const object of OBJECTS) {
        step(`Reviewing ${object.noun} properties`, `properties-${object.noun}`, 'configuration', `${object.noun} properties`, async () => {
            const data = await client.request(`/crm/v3/properties/${object.type}`);
            const properties = data.results || [];
            const link = links.properties?.(object.typeId);
            const result = checks.checkPropertyDefinitions({ noun: object.noun, properties, link });
            if (!opts.propertyUsage) return result;

            const custom = properties
                .filter((p) => !p.hubspotDefined && !p.archived)
                .sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
            if (!custom.length) return result;

            const count = await total(object.type);
            const usage = [];
            for (const property of custom.slice(0, opts.maxPropertiesPerObject)) {
                let filled = null;
                if (count) {
                    try {
                        filled = await client.searchTotal(object.type, [
                            { propertyName: property.name, operator: 'HAS_PROPERTY' }
                        ]);
                    } catch (error) {
                        if (error.status === 401 || error.status === 403) throw error;
                        // Some property types cannot be filtered; report them as unmeasured.
                    }
                }
                usage.push({ name: property.name, label: property.label, filled });
            }
            result.push(checks.checkPropertyUsage({
                noun: object.noun, total: count, usage, customTotal: custom.length, link
            }));
            return result;
        });
    }

    step('Reviewing workflows', 'workflows', 'automation', 'workflows', async () => {
        const { results } = await client.getAll('/automation/v4/flows');
        return checks.checkWorkflows({ flows: results, now, link: links.workflows });
    });

    step('Checking deactivated owners', 'owners-deactivated', 'security', 'records owned by deactivated users', async () => {
        const { results } = await client.getAll('/crm/v3/owners', { params: { archived: 'true' } });
        const ids = results.map((o) => o.id);
        const counts = {};
        for (const object of OBJECTS) {
            counts[object.type] = 0;
            for (let i = 0; i < ids.length; i += 50) {
                counts[object.type] += await client.searchTotal(object.type, [
                    { propertyName: 'hubspot_owner_id', operator: 'IN', values: ids.slice(i, i + 50) }
                ]);
            }
        }
        return checks.checkDeactivatedOwnerRecords({ deactivatedOwners: ids.length, counts, link: links.users });
    });

    step('Reviewing user permissions', 'users-super-admins', 'security', 'super admin access', async () => {
        const { results } = await client.getAll('/settings/v3/users');
        return checks.checkSuperAdmins({ users: results, link: links.users });
    });

    step('Checking API usage', 'api-usage', 'security', 'daily API usage', async () => {
        const data = await client.request('/account-info/v3/api-usage/daily/private-apps');
        return checks.checkApiUsage({ usage: data.results || [] });
    });

    for (const [index, current] of steps.entries()) {
        onProgress({ percent: Math.round((index / steps.length) * 100), label: current.label });
        try {
            findings.push(...[].concat(await current.run()));
        } catch (error) {
            if (error.status === 401) throw error;
            findings.push(checks.skippedFinding(current.id, current.category, current.title, error));
        }
    }
    onProgress({ percent: 100, label: 'Done' });

    return {
        account,
        findings,
        summary: summarize(findings),
        startedAt,
        finishedAt: new Date(opts.now ?? Date.now()).toISOString(),
        requestCount: client.requestCount
    };
}

export function summarize(findings) {
    const summary = { critical: 0, warning: 0, info: 0, passed: 0, skipped: 0 };
    for (const finding of findings) summary[finding.severity]++;
    return summary;
}

function buildLinks(account) {
    const portalId = account?.portalId;
    if (!portalId) return {};
    const domain = /^[a-z0-9.-]+\.hubspot\.com$/i.test(account.uiDomain || '') ? account.uiDomain : 'app.hubspot.com';
    const base = `https://${domain}`;
    return {
        contacts: `${base}/contacts/${portalId}/objects/0-1/views/all/list`,
        companies: `${base}/contacts/${portalId}/objects/0-2/views/all/list`,
        deals: `${base}/contacts/${portalId}/objects/0-3/views/all/list`,
        contactDuplicates: `${base}/duplicates/${portalId}/contacts`,
        companyDuplicates: `${base}/duplicates/${portalId}/companies`,
        workflows: `${base}/workflows/${portalId}`,
        users: `${base}/settings/${portalId}/users`,
        properties: (typeId) => `${base}/property-settings/${portalId}/properties?type=${typeId}`
    };
}
