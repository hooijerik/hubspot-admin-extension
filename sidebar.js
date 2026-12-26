// Side panel UI. All HubSpot-derived text is written with textContent, never innerHTML.

import { HubSpotClient } from './lib/hubspot-client.js';
import { runAudit, CATEGORIES, DEFAULT_OPTIONS } from './lib/audit.js';
import { auditToCsv, auditFilename } from './lib/report.js';

const SEVERITY_LABEL = {
    critical: 'Critical',
    warning: 'Warning',
    info: 'Info',
    passed: 'Passed',
    skipped: 'Not checked'
};

const $ = (id) => document.getElementById(id);

const state = {
    token: '',
    maxScanRecords: DEFAULT_OPTIONS.maxScanRecords,
    propertyUsage: DEFAULT_OPTIONS.propertyUsage,
    audit: null,
    running: false
};

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

async function loadSettings() {
    const stored = await chrome.storage.local.get(['token', 'maxScanRecords', 'propertyUsage']);

    // Earlier versions kept the token in chrome.storage.sync, which copies it
    // to every signed-in browser. Move it to local storage and remove the synced copy.
    if (!stored.token) {
        const legacy = await chrome.storage.sync.get(['apiKey']);
        if (legacy.apiKey) {
            stored.token = legacy.apiKey;
            await chrome.storage.local.set({ token: legacy.apiKey });
        }
    }
    await chrome.storage.sync.remove(['apiKey', 'portalId', 'userRole']);

    state.token = stored.token || '';
    state.maxScanRecords = stored.maxScanRecords || DEFAULT_OPTIONS.maxScanRecords;
    state.propertyUsage = stored.propertyUsage ?? DEFAULT_OPTIONS.propertyUsage;

    $('token').value = state.token;
    $('maxScanRecords').value = String(state.maxScanRecords);
    $('propertyUsage').checked = state.propertyUsage;
}

function setStatus(kind, text) {
    $('statusDot').className = `status-dot ${kind}`;
    $('statusText').textContent = text;
}

function showMessage(node, text, kind) {
    node.textContent = text;
    node.className = `message ${kind}`;
    node.hidden = false;
}

async function testConnection() {
    if (!state.token) {
        setStatus('error', 'No access token configured');
        return false;
    }
    setStatus('', 'Checking connection…');
    try {
        const account = await new HubSpotClient({ token: state.token }).request('/account-info/v3/details');
        setStatus('connected', `Connected to portal ${account.portalId}`);
        return true;
    } catch (error) {
        setStatus('error', error.message);
        return false;
    }
}

async function saveSettings() {
    state.token = $('token').value.trim();
    state.maxScanRecords = Number($('maxScanRecords').value);
    state.propertyUsage = $('propertyUsage').checked;
    await chrome.storage.local.set({
        token: state.token,
        maxScanRecords: state.maxScanRecords,
        propertyUsage: state.propertyUsage
    });
    const ok = await testConnection();
    showMessage(
        $('settingsMessage'),
        ok ? 'Saved. Connection works.' : `Saved, but the connection failed: ${$('statusText').textContent}`,
        ok ? 'success' : 'error'
    );
}

async function clearToken() {
    state.token = '';
    $('token').value = '';
    await chrome.storage.local.remove('token');
    setStatus('error', 'No access token configured');
    showMessage($('settingsMessage'), 'Token removed from this browser.', 'success');
}

function switchTab(name) {
    document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === name));
    document.querySelectorAll('.tab-content').forEach((tab) => tab.classList.toggle('active', tab.id === `${name}-tab`));
}

async function startAudit() {
    if (state.running) return;
    $('auditError').hidden = true;
    if (!state.token) {
        showMessage($('auditError'), 'Add a private app access token in Settings first.', 'error');
        return;
    }

    state.running = true;
    $('runAudit').disabled = true;
    $('exportAudit').disabled = true;
    $('auditOutput').hidden = true;
    $('auditProgress').hidden = false;

    try {
        const client = new HubSpotClient({ token: state.token });
        state.audit = await runAudit(client, {
            maxScanRecords: state.maxScanRecords,
            propertyUsage: state.propertyUsage,
            onProgress: ({ percent, label }) => {
                $('progressFill').style.width = `${percent}%`;
                $('progressText').textContent = `${label}…`;
            }
        });
        renderAudit(state.audit);
        $('exportAudit').disabled = false;
    } catch (error) {
        showMessage($('auditError'), `Audit failed: ${error.message}`, 'error');
    } finally {
        state.running = false;
        $('runAudit').disabled = false;
        $('auditProgress').hidden = true;
    }
}

function renderFinding(finding) {
    const item = el('article', `audit-item severity-${finding.severity}`);
    item.dataset.severity = finding.severity;

    const header = el('div', 'audit-item-header');
    header.append(
        el('span', `severity-badge ${finding.severity}`, SEVERITY_LABEL[finding.severity]),
        el('h4', '', finding.title)
    );
    item.append(header, el('p', 'audit-description', finding.description));

    if (finding.details) {
        const details = el('details');
        details.append(el('summary', '', 'Show details'), el('pre', '', finding.details));
        item.append(details);
    }
    if (finding.coverage) item.append(el('p', 'audit-coverage', finding.coverage));

    const recommendation = el('p', 'audit-recommendation');
    recommendation.append(el('strong', '', 'Recommendation: '), finding.recommendation);
    item.append(recommendation);

    if (finding.link && finding.link.startsWith('https://')) {
        const link = el('a', 'audit-link', 'Open in HubSpot →');
        link.href = finding.link;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        item.append(link);
    }
    return item;
}

function renderAudit(audit) {
    for (const severity of Object.keys(SEVERITY_LABEL)) {
        $(`${severity}Count`).textContent = audit.summary[severity];
    }
    const { account } = audit;
    $('auditMeta').textContent =
        `Portal ${account.portalId} (${String(account.accountType || 'standard').toLowerCase()} account, ${account.timeZone || 'unknown time zone'}) · ` +
        `${new Date(audit.finishedAt).toLocaleString()} · ${audit.requestCount} API calls`;

    const results = $('auditResults');
    results.replaceChildren();
    for (const category of CATEGORIES) {
        const findings = audit.findings.filter((f) => f.category === category.id);
        if (!findings.length) continue;
        const section = el('section', 'audit-section');
        section.dataset.category = category.id;
        section.append(el('h3', 'section-title', category.label), ...findings.map(renderFinding));
        results.append(section);
    }

    $('categoryFilter').value = 'all';
    $('severityFilter').value = 'all';
    $('auditOutput').hidden = false;
}

function applyFilters() {
    const category = $('categoryFilter').value;
    const severity = $('severityFilter').value;
    document.querySelectorAll('.audit-section').forEach((section) => {
        let visible = 0;
        section.querySelectorAll('.audit-item').forEach((item) => {
            item.hidden = severity !== 'all' && item.dataset.severity !== severity;
            if (!item.hidden) visible++;
        });
        section.hidden = (category !== 'all' && section.dataset.category !== category) || visible === 0;
    });
}

function exportCsv() {
    if (!state.audit) return;
    // The BOM makes Excel read the file as UTF-8.
    const blob = new Blob(['\ufeff', auditToCsv(state.audit)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = auditFilename(state.audit);
    link.click();
    URL.revokeObjectURL(url);
}

async function init() {
    const categoryFilter = $('categoryFilter');
    categoryFilter.append(new Option('All categories', 'all'), ...CATEGORIES.map((c) => new Option(c.label, c.id)));

    document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
    $('runAudit').addEventListener('click', startAudit);
    $('exportAudit').addEventListener('click', exportCsv);
    $('saveSettings').addEventListener('click', saveSettings);
    $('clearToken').addEventListener('click', clearToken);
    categoryFilter.addEventListener('change', applyFilters);
    $('severityFilter').addEventListener('change', applyFilters);

    await loadSettings();
    if (!state.token) switchTab('settings');
    await testConnection();
}

init();
