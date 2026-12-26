import test from 'node:test';
import assert from 'node:assert/strict';
import { HubSpotClient, HubSpotApiError } from '../lib/hubspot-client.js';
import { createFakeHubSpot } from './fake-hubspot.js';

function clientFor(fake, extra = {}) {
    const sleeps = [];
    const client = new HubSpotClient({
        token: 'pat-test',
        fetchImpl: fake.fetchImpl,
        sleep: async (ms) => { sleeps.push(ms); },
        minIntervalMs: 0,
        searchMinIntervalMs: 0,
        ...extra
    });
    return { client, sleeps };
}

test('requires a token', () => {
    assert.throws(() => new HubSpotClient({ token: '' }), /token/);
});

test('getAll follows the paging cursor through every page', async () => {
    const fake = createFakeHubSpot();
    const { client } = clientFor(fake);
    const { results, truncated } = await client.getAll('/crm/v3/objects/contacts', { params: { properties: 'email' } });

    assert.equal(results.length, 250);
    assert.equal(truncated, false);
    assert.equal(new Set(results.map((r) => r.id)).size, 250);
    assert.deepEqual(fake.calls.map((c) => new URLSearchParams(c.query).get('after')), [null, '100', '200']);
});

test('getAll stops at maxRecords and reports truncation', async () => {
    const fake = createFakeHubSpot();
    const { client } = clientFor(fake);
    const { results, truncated } = await client.getAll('/crm/v3/objects/contacts', { maxRecords: 150 });

    assert.equal(results.length, 150);
    assert.equal(truncated, true);
    assert.equal(fake.calls.length, 2);
});

test('getAll is not truncated when the record count equals maxRecords', async () => {
    const { client } = clientFor(createFakeHubSpot());
    const { results, truncated } = await client.getAll('/crm/v3/objects/contacts', { maxRecords: 250 });
    assert.equal(results.length, 250);
    assert.equal(truncated, false);
});

test('searchTotal returns the exact total for a filter', async () => {
    const { client } = clientFor(createFakeHubSpot());
    assert.equal(await client.searchTotal('contacts'), 250);
    assert.equal(await client.searchTotal('contacts', [{ propertyName: 'email', operator: 'NOT_HAS_PROPERTY' }]), 10);
});

test('retries a 429 after the Retry-After delay', async () => {
    const fake = createFakeHubSpot(undefined, { rateLimitFirst: 2 });
    const { client, sleeps } = clientFor(fake);
    const account = await client.request('/account-info/v3/details');

    assert.equal(account.portalId, 123456);
    assert.equal(fake.calls.length, 3);
    assert.deepEqual(sleeps, [1000, 1000]);
});

test('gives up on a 429 after maxRetries', async () => {
    const fake = createFakeHubSpot(undefined, { rateLimitFirst: 99 });
    const { client } = clientFor(fake, { maxRetries: 2 });

    await assert.rejects(client.request('/account-info/v3/details'), (error) => {
        assert.ok(error instanceof HubSpotApiError);
        assert.equal(error.status, 429);
        return true;
    });
    assert.equal(fake.calls.length, 3);
});

test('a 403 names the missing scope and is not retried', async () => {
    const fake = createFakeHubSpot(undefined, { forbidden: ['/settings/v3/users'] });
    const { client } = clientFor(fake);

    await assert.rejects(client.request('/settings/v3/users'), (error) => {
        assert.equal(error.status, 403);
        assert.match(error.message, /settings\.users\.read/);
        return true;
    });
    assert.equal(fake.calls.length, 1);
});

test('a 401 says the token is invalid', async () => {
    const fetchImpl = async () => new Response('{}', { status: 401 });
    const client = new HubSpotClient({ token: 'bad', fetchImpl, minIntervalMs: 0 });
    await assert.rejects(client.request('/account-info/v3/details'), /invalid or expired/);
});

test('throttle spaces requests by the minimum interval', async () => {
    let clock = 1000;
    const sleeps = [];
    const client = new HubSpotClient({
        token: 'pat-test',
        fetchImpl: createFakeHubSpot().fetchImpl,
        now: () => clock,
        sleep: async (ms) => { sleeps.push(ms); clock += ms; },
        minIntervalMs: 100,
        searchMinIntervalMs: 300
    });

    await client.request('/account-info/v3/details');
    await client.request('/account-info/v3/details');
    await client.searchTotal('contacts');
    await client.searchTotal('contacts');

    assert.deepEqual(sleeps, [100, 300]);
});

test('sends the token as a bearer header', async () => {
    let seen;
    const fetchImpl = async (url, init) => { seen = init.headers.Authorization; return new Response('{}'); };
    await new HubSpotClient({ token: 'pat-secret', fetchImpl, minIntervalMs: 0 }).request('/x');
    assert.equal(seen, 'Bearer pat-secret');
});
