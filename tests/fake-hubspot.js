// In-memory HubSpot API used by the unit tests and the browser test.
// The fixture is built so every expected audit number can be derived by hand;
// the expectations live in tests/audit.test.js, not here.

export const NOW = Date.parse('2026-06-01T12:00:00Z');
export const XSS_NAME = '<img src=x onerror="window.__xss=1">';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const record = (id, properties) => ({
    id: String(id),
    properties: Object.fromEntries(Object.entries(properties).filter(([, v]) => v !== undefined && v !== null))
});

export function buildFixture() {
    const contacts = range(1, 250).map((i) => {
        let email = `user${i}@example.com`;
        if (i <= 10) email = undefined;
        if (i === 11) email = 'not-an-email';
        if (i === 12) email = 'foo@bar';
        if (i === 13) email = ' DUP@Example.com ';
        if (i === 14) email = 'dup@example.com';

        const sharedName = i >= 30 && i <= 32;
        return record(i, {
            email,
            firstname: i <= 20 ? undefined : sharedName ? XSS_NAME : `First${i}`,
            lastname: i <= 5 ? undefined : sharedName ? 'Jansen' : `Last${i}`,
            lifecyclestage: i <= 50 ? undefined : 'lead',
            hubspot_owner_id: i <= 100 ? undefined : i <= 110 ? '900' : '1',
            c_score: i > 100 ? '5' : undefined,
            c_rare: i === 200 || i === 201 ? 'x' : undefined,
            c_score2: '1'
        });
    });

    const companies = range(1, 120).map((i) => {
        let domain = `company${i}.com`;
        if (i <= 6) domain = undefined;
        if (i === 7) domain = 'https://www.Acme.com/about';
        if (i === 8) domain = 'acme.com';
        if (i === 9) domain = 'ACME.COM';
        return record(i, { domain, name: `Company ${i}`, hubspot_owner_id: '1' });
    });

    const deals = range(1, 40).map((i) => {
        const open = i <= 30;
        let closedate = '2026-12-31T00:00:00Z';
        if (i <= 9) closedate = '2026-01-15T00:00:00Z';
        if (i >= 28 && i <= 30) closedate = undefined;
        return record(i, {
            dealname: `Deal ${i}`,
            hs_is_closed: open ? 'false' : 'true',
            closedate,
            amount: i <= 3 ? undefined : '1000',
            hubspot_owner_id: i === 35 || i === 36 ? '900' : '1',
            pipeline: 'default',
            dealstage: i % 2 ? 's1' : 's2',
            d_region: 'EMEA'
        });
    });

    const property = (name, label, extra = {}) => ({
        name, label, hubspotDefined: false, archived: false, description: '', createdAt: '2024-01-01T00:00:00Z', ...extra
    });

    return {
        account: { portalId: 123456, uiDomain: 'app.hubspot.com', accountType: 'STANDARD', timeZone: 'Europe/Amsterdam' },
        objects: { contacts, companies, deals },
        properties: {
            contacts: [
                property('email', 'Email', { hubspotDefined: true }),
                property('firstname', 'First name', { hubspotDefined: true }),
                property('c_score', 'Score', { description: 'Lead score from the scoring workflow.' }),
                property('c_legacy', 'Legacy ID'),
                property('c_rare', 'Rare field'),
                property('c_score2', 'score ', { description: 'Second scoring attempt.' })
            ],
            companies: [property('domain', 'Company domain', { hubspotDefined: true })],
            deals: [
                property('amount', 'Amount', { hubspotDefined: true }),
                property('d_region', 'Region', { description: 'Sales region.' })
            ]
        },
        pipelines: {
            deals: [
                { id: 'default', label: 'Sales', archived: false, stages: [
                    { id: 's1', label: 'Qualified' }, { id: 's2', label: 'Proposal' }, { id: 's3', label: 'Negotiation' }
                ] },
                { id: 'partner', label: 'Partner', archived: false, stages: [
                    { id: 'p1', label: 'Intro' }, { id: 'p2', label: 'Signed' }
                ] }
            ]
        },
        flows: [
            { id: '1', name: 'Lead assignment', isEnabled: true, updatedAt: '2026-05-20T00:00:00Z' },
            { id: '2', name: 'Welcome email', isEnabled: true, updatedAt: '2026-04-01T00:00:00Z' },
            { id: '3', name: 'Unnamed workflow', isEnabled: false, updatedAt: '2025-01-01T00:00:00Z' },
            { id: '4', name: 'Nurture', isEnabled: false, updatedAt: '2026-05-01T00:00:00Z' },
            { id: '5', name: 'Nurture', isEnabled: true, updatedAt: '2026-05-02T00:00:00Z' }
        ],
        archivedOwners: [{ id: '900', email: 'left@example.com', archived: true }],
        users: range(1, 6).map((i) => ({ id: String(i), email: `user${i}@example.com`, superAdmin: i <= 4 })),
        apiUsage: [{ name: 'private-apps-api-calls-daily', currentUsage: 450000, usageLimit: 500000 }]
    };
}

function matches(recordItem, filter) {
    const value = recordItem.properties[filter.propertyName];
    const has = value !== undefined && value !== '';
    switch (filter.operator) {
        case 'HAS_PROPERTY': return has;
        case 'NOT_HAS_PROPERTY': return !has;
        case 'EQ': return has && value === filter.value;
        case 'IN': return has && filter.values.includes(value);
        case 'LT': return has && Date.parse(value) < Number(filter.value);
        default: throw new Error(`Fake HubSpot: unsupported operator ${filter.operator}`);
    }
}

// Returns handle(url, init) -> { status, headers, body }.
// options.forbidden: path prefixes that answer 403 MISSING_SCOPES.
// options.rateLimitFirst: number of initial requests that answer 429.
export function createFakeHubSpot(fixture = buildFixture(), options = {}) {
    const calls = [];
    let rateLimited = options.rateLimitFirst || 0;

    const page = (items, query) => {
        const limit = Number(query.get('limit') || 10);
        const start = Number(query.get('after') || 0);
        const body = { results: items.slice(start, start + limit) };
        if (start + limit < items.length) body.paging = { next: { after: String(start + limit) } };
        return body;
    };

    function route(method, path, query, payload) {
        let match;
        if (path === '/account-info/v3/details') return fixture.account;
        if (path === '/account-info/v3/api-usage/daily/private-apps') return { results: fixture.apiUsage };
        if ((match = path.match(/^\/crm\/v3\/objects\/(\w+)\/search$/)) && method === 'POST') {
            const filters = payload.filterGroups?.[0]?.filters || [];
            const found = fixture.objects[match[1]].filter((r) => filters.every((f) => matches(r, f)));
            return { total: found.length, results: found.slice(0, payload.limit) };
        }
        if ((match = path.match(/^\/crm\/v3\/objects\/(\w+)$/))) {
            const wanted = (query.get('properties') || '').split(',');
            const items = fixture.objects[match[1]].map((r) => ({
                id: r.id,
                properties: Object.fromEntries(wanted.filter((p) => p in r.properties).map((p) => [p, r.properties[p]]))
            }));
            return page(items, query);
        }
        if ((match = path.match(/^\/crm\/v3\/properties\/(\w+)$/))) return { results: fixture.properties[match[1]] };
        if ((match = path.match(/^\/crm\/v3\/pipelines\/(\w+)$/))) return { results: fixture.pipelines[match[1]] };
        if (path === '/automation/v4/flows') return page(fixture.flows, query);
        if (path === '/crm/v3/owners') return page(query.get('archived') === 'true' ? fixture.archivedOwners : [], query);
        if (path === '/settings/v3/users') return page(fixture.users, query);
        return null;
    }

    function handle(url, init = {}) {
        const { pathname, searchParams } = new URL(url);
        const method = init.method || 'GET';
        calls.push({ method, path: pathname, query: searchParams.toString() });

        if (rateLimited > 0) {
            rateLimited--;
            return { status: 429, headers: { 'Retry-After': '1' }, body: { message: 'rate limited' } };
        }
        if ((options.forbidden || []).some((prefix) => pathname.startsWith(prefix))) {
            return {
                status: 403,
                headers: {},
                body: { category: 'MISSING_SCOPES', errors: [{ context: { requiredGranularScopes: ['settings.users.read'] } }] }
            };
        }
        const body = route(method, pathname, searchParams, init.body ? JSON.parse(init.body) : undefined);
        return body ? { status: 200, headers: {}, body } : { status: 404, headers: {}, body: { message: 'not found' } };
    }

    const fetchImpl = async (url, init) => {
        const { status, headers, body } = handle(url, init);
        return new Response(JSON.stringify(body), { status, headers });
    };

    return { handle, fetchImpl, calls };
}
