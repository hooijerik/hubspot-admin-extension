// Loads the unpacked extension in Chromium, answers api.hubapi.com from the
// fake portal, and drives the side panel page like a user would.
// Run with: npm run test:e2e

import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createFakeHubSpot, buildFixture } from '../fake-hubspot.js';

// require() also finds a globally installed Playwright, which import does not.
const { chromium } = createRequire(import.meta.url)('playwright');

const extensionDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const screenshotPath = process.argv[2];
const profileDir = await mkdtemp(path.join(tmpdir(), 'audit-ext-'));
const fake = createFakeHubSpot(buildFixture(), { rateLimitFirst: 1 });

const context = await chromium.launchPersistentContext(profileDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]
});

try {
    const errors = [];
    const foreignRequests = [];
    const tokens = [];
    await context.route('https://api.hubapi.com/**', async (route) => {
        const request = route.request();
        tokens.push(request.headers().authorization);
        const { status, headers, body } = fake.handle(request.url(), {
            method: request.method(),
            body: request.postData() || undefined
        });
        await route.fulfill({
            status,
            headers: { ...headers, 'access-control-allow-origin': '*' },
            contentType: 'application/json',
            body: JSON.stringify(body)
        });
    });

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;

    const page = await context.newPage();
    await page.setViewportSize({ width: 420, height: 900 });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith('chrome-extension://') && !url.startsWith('https://api.hubapi.com/') && !url.startsWith('blob:')) {
            foreignRequests.push(url);
        }
    });

    // A token left in synced storage by version 1 must be migrated and removed.
    await worker.evaluate(() => chrome.storage.sync.set({ apiKey: 'pat-old-synced', portalId: '1', userRole: 'Admin' }));
    await page.goto(`chrome-extension://${extensionId}/sidebar.html`);
    await page.waitForFunction(() => document.getElementById('statusText').textContent.startsWith('Connected'));
    assert.deepEqual(await worker.evaluate(() => chrome.storage.sync.get(null)), {});
    assert.equal((await worker.evaluate(() => chrome.storage.local.get('token'))).token, 'pat-old-synced');

    // Replace it through the Settings form.
    await page.click('[data-tab="settings"]');
    await page.fill('#token', 'pat-e2e-token');
    await page.click('#saveSettings');
    await page.waitForSelector('#settingsMessage.success');
    assert.equal(await page.textContent('#statusText'), 'Connected to portal 123456');

    // Run the audit: every call from here on must carry the new token.
    tokens.length = 0;
    await page.click('[data-tab="audit"]');
    await page.click('#runAudit');
    await page.waitForSelector('#auditOutput:not([hidden])', { timeout: 120000 });

    assert.deepEqual([...new Set(tokens)], ['Bearer pat-e2e-token']);

    const counts = {};
    for (const severity of ['critical', 'warning', 'info', 'passed', 'skipped']) {
        counts[severity] = Number(await page.textContent(`#${severity}Count`));
    }
    assert.deepEqual(counts, { critical: 2, warning: 10, info: 6, passed: 3, skipped: 0 });
    assert.equal(await page.locator('.audit-item').count(), 21);

    // Pagination really happened in the browser: 3 pages of contacts, 2 of companies.
    const listCalls = (object) => fake.calls.filter((c) => c.method === 'GET' && c.path === `/crm/v3/objects/${object}`).length;
    assert.equal(listCalls('contacts'), 3);
    assert.equal(listCalls('companies'), 2);

    // The hostile contact name is shown as text and never becomes markup.
    const nameFinding = page.locator('.audit-item', { hasText: 'Possible duplicate contacts' });
    assert.match(await nameFinding.locator('pre').textContent(), /<img src=x onerror="window.__xss=1"> jansen \(3 contacts\)/);
    assert.equal(await page.locator('#auditResults img').count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    // Filters.
    await page.selectOption('#severityFilter', 'critical');
    assert.equal(await page.locator('.audit-item:visible').count(), 2);
    assert.equal(await page.locator('.audit-section:visible').count(), 1);
    await page.selectOption('#severityFilter', 'all');
    await page.selectOption('#categoryFilter', 'automation');
    assert.equal(await page.locator('.audit-item:visible').count(), 2);
    await page.selectOption('#categoryFilter', 'all');

    // CSV export.
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportAudit')]);
    assert.match(download.suggestedFilename(), /^hubspot-audit-123456-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await readFile(await download.path(), 'utf8');
    assert.equal(csv.trimEnd().split('\r\n"').length, 22);

    if (screenshotPath) {
        await nameFinding.locator('summary').click();
        await page.screenshot({ path: screenshotPath, fullPage: true });
    }

    // Removing the token clears it from storage.
    await page.click('[data-tab="settings"]');
    await page.click('#clearToken');
    assert.equal((await worker.evaluate(() => chrome.storage.local.get('token'))).token, undefined);

    assert.deepEqual(foreignRequests, [], 'the extension must only talk to api.hubapi.com');
    // The single 429 is the rate limit this test injects to exercise the retry.
    const unexpected = errors.filter((text) => !text.includes('status of 429'));
    assert.equal(errors.length - unexpected.length, 1);
    assert.deepEqual(unexpected, [], 'no page or console errors');
    console.log(`e2e passed: ${fake.calls.length} API calls served, counts ${JSON.stringify(counts)}`);
} finally {
    await context.close();
    await rm(profileDir, { recursive: true, force: true });
}
