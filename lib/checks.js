// Pure audit checks: data in, findings out. No network, DOM or clock access
// (callers pass `now`), so every rule here is unit-tested against fixtures.
//
// Finding: { id, category, severity, title, description, details?, recommendation, link?, coverage? }
// severity: 'critical' | 'warning' | 'info' | 'passed' | 'skipped'
// 'skipped' means the check could not run (missing scope, API error). It is never a verdict.

export const THRESHOLDS = {
    fillPassPct: 2,            // up to this % missing still counts as healthy
    fillWarnPct: 10,           // above this % missing is a warning
    keyFieldCriticalPct: 25,   // above this % missing on a key field is critical
    duplicateCriticalPct: 5,   // % of scanned records involved in duplicates
    overdueCriticalPct: 25,    // % of open deals past their close date
    maxPipelineStages: 10,
    staleWorkflowDays: 180,
    lowFillPct: 1,             // custom property filled on fewer than this % of records
    maxSuperAdmins: 3,
    apiUsageWarnPct: 80,
    apiUsageCriticalPct: 95,
    maxDetailLines: 25
};

const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const fmt = (n) => Number(n).toLocaleString('en-US');
const pct = (n, total) => (total > 0 ? (n / total) * 100 : 0);
const fmtPct = (n, total) => `${pct(n, total).toFixed(1)}%`;
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

function capLines(lines, max = THRESHOLDS.maxDetailLines) {
    if (lines.length <= max) return lines.join('\n');
    return [...lines.slice(0, max), `… and ${fmt(lines.length - max)} more`].join('\n');
}

export function coverageText(scanned, total, truncated, noun) {
    if (!truncated) return `Scanned all ${fmt(scanned)} ${noun}.`;
    const of = total > scanned ? ` of ${fmt(total)}` : '';
    return `Scanned the first ${fmt(scanned)}${of} ${noun} (scan limit reached), so counts are a lower bound.`;
}

export function normalizeEmail(value) {
    return String(value ?? '').trim().toLowerCase();
}

export function isValidEmail(value) {
    return EMAIL_RE.test(String(value ?? '').trim());
}

export function normalizeDomain(value) {
    return String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/^[a-z]+:\/\//, '')
        .replace(/^www\./, '')
        .replace(/[/?#].*$/, '');
}

// Groups records by a normalized key and returns the groups with more than one record.
export function findDuplicateGroups(records, getKey) {
    const groups = new Map();
    for (const record of records) {
        const key = getKey(record);
        if (!key) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(record.id);
    }
    return [...groups.entries()]
        .filter(([, ids]) => ids.length > 1)
        .map(([key, ids]) => ({ key, ids }))
        .sort((a, b) => b.ids.length - a.ids.length || a.key.localeCompare(b.key));
}

export function skippedFinding(id, category, title, error) {
    return {
        id,
        category,
        severity: 'skipped',
        title: `Not checked: ${title}`,
        description: error?.message || String(error),
        recommendation: error?.status === 403
            ? 'Add the missing scope to the private app and run the audit again.'
            : 'Fix the cause and run the audit again.'
    };
}

// fields: [{ label, missing, key? }]. `total` is the exact record count the
// missing counts are measured against.
export function checkFillRates({ id, category = 'data-quality', noun, total, fields, link }) {
    if (!total) {
        return {
            id, category, severity: 'info',
            title: `No ${noun} to check`,
            description: `The portal has no ${noun}.`,
            recommendation: 'Nothing to do.'
        };
    }
    const worst = Math.max(...fields.map((f) => pct(f.missing, total)));
    const keyWorst = Math.max(0, ...fields.filter((f) => f.key).map((f) => pct(f.missing, total)));

    let severity = 'info';
    if (keyWorst > THRESHOLDS.keyFieldCriticalPct) severity = 'critical';
    else if (worst > THRESHOLDS.fillWarnPct) severity = 'warning';
    else if (worst <= THRESHOLDS.fillPassPct) severity = 'passed';

    const gaps = fields.filter((f) => f.missing > 0).sort((a, b) => b.missing - a.missing);
    return {
        id, category, severity,
        title: severity === 'passed'
            ? `Core fields are filled on ${noun}`
            : `Missing core fields on ${noun}`,
        description: gaps.length
            ? `Of ${fmt(total)} ${noun}, the largest gap is ${gaps[0].label} (missing on ${fmt(gaps[0].missing)}, ${fmtPct(gaps[0].missing, total)}).`
            : `All ${fmt(total)} ${noun} have every checked field filled.`,
        details: fields
            .map((f) => `${f.label}: ${fmt(f.missing)} missing (${fmtPct(f.missing, total)})`)
            .join('\n'),
        recommendation: severity === 'passed'
            ? 'Keep required fields enforced on forms and imports.'
            : 'Make these fields required on forms and imports, and backfill the existing records.',
        coverage: `Exact counts over all ${fmt(total)} ${noun}.`,
        link
    };
}

export function checkDuplicateContactEmails({ contacts, total, truncated, link }) {
    const groups = findDuplicateGroups(contacts, (c) => normalizeEmail(c.properties?.email));
    const involved = groups.reduce((sum, g) => sum + g.ids.length, 0);
    const coverage = coverageText(contacts.length, total, truncated, 'contacts');
    if (!groups.length) {
        return {
            id: 'contacts-duplicate-email', category: 'data-quality', severity: 'passed',
            title: 'No duplicate contact emails',
            description: 'No two scanned contacts share the same email address.',
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: 'contacts-duplicate-email', category: 'data-quality',
        severity: pct(involved, contacts.length) > THRESHOLDS.duplicateCriticalPct ? 'critical' : 'warning',
        title: 'Duplicate contact emails',
        description: `${plural(groups.length, 'email address', 'email addresses')} shared by ${plural(involved, 'contact')}.`,
        details: capLines(groups.map((g) => `${g.key} (${g.ids.length} contacts)`)),
        recommendation: 'Merge the duplicate contacts.',
        coverage, link
    };
}

export function checkDuplicateContactNames({ contacts, total, truncated, link }) {
    const groups = findDuplicateGroups(contacts, (c) => {
        const first = String(c.properties?.firstname ?? '').trim().toLowerCase();
        const last = String(c.properties?.lastname ?? '').trim().toLowerCase();
        return first && last ? `${first} ${last}` : '';
    });
    const involved = groups.reduce((sum, g) => sum + g.ids.length, 0);
    const coverage = coverageText(contacts.length, total, truncated, 'contacts');
    if (!groups.length) {
        return {
            id: 'contacts-duplicate-name', category: 'data-quality', severity: 'passed',
            title: 'No contacts share a full name',
            description: 'No two scanned contacts have the same first and last name.',
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: 'contacts-duplicate-name', category: 'data-quality',
        severity: pct(involved, contacts.length) > THRESHOLDS.duplicateCriticalPct ? 'warning' : 'info',
        title: 'Possible duplicate contacts (same full name)',
        description: `${plural(groups.length, 'full name')} shared by ${plural(involved, 'contact')}. Same name is not proof of a duplicate, so review before merging.`,
        details: capLines(groups.map((g) => `${g.key} (${g.ids.length} contacts)`)),
        recommendation: 'Review these in HubSpot\'s duplicate management tool and merge the real duplicates.',
        coverage, link
    };
}

export function checkInvalidEmails({ contacts, total, truncated, link }) {
    const invalid = contacts.filter((c) => c.properties?.email && !isValidEmail(c.properties.email));
    const coverage = coverageText(contacts.length, total, truncated, 'contacts');
    if (!invalid.length) {
        return {
            id: 'contacts-invalid-email', category: 'data-quality', severity: 'passed',
            title: 'Email addresses are well-formed',
            description: 'Every scanned contact with an email has a syntactically valid address.',
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: 'contacts-invalid-email', category: 'data-quality', severity: 'critical',
        title: 'Malformed email addresses',
        description: `${plural(invalid.length, 'contact has', 'contacts have')} an email address that is not syntactically valid.`,
        details: capLines(invalid.map((c) => `${c.properties.email} (contact ${c.id})`)),
        recommendation: 'Correct or clear these addresses; they bounce and hurt sender reputation.',
        coverage, link
    };
}

export function checkDuplicateCompanyDomains({ companies, total, truncated, link }) {
    const groups = findDuplicateGroups(companies, (c) => normalizeDomain(c.properties?.domain));
    const involved = groups.reduce((sum, g) => sum + g.ids.length, 0);
    const coverage = coverageText(companies.length, total, truncated, 'companies');
    if (!groups.length) {
        return {
            id: 'companies-duplicate-domain', category: 'data-quality', severity: 'passed',
            title: 'No duplicate company domains',
            description: 'No two scanned companies share the same domain.',
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: 'companies-duplicate-domain', category: 'data-quality',
        severity: pct(involved, companies.length) > THRESHOLDS.duplicateCriticalPct ? 'critical' : 'warning',
        title: 'Duplicate company domains',
        description: `${plural(groups.length, 'domain')} shared by ${plural(involved, 'company', 'companies')}. Duplicate companies split contacts, deals and reporting.`,
        details: capLines(groups.map((g) => `${g.key} (${g.ids.length} companies)`)),
        recommendation: 'Merge the duplicate companies.',
        coverage, link
    };
}

export function checkOverdueDeals({ openTotal, overdue, link }) {
    if (!openTotal) {
        return {
            id: 'deals-overdue', category: 'data-quality', severity: 'info',
            title: 'No open deals to check',
            description: 'The portal has no open deals.',
            recommendation: 'Nothing to do.'
        };
    }
    const coverage = `Exact counts over all ${fmt(openTotal)} open deals.`;
    if (!overdue) {
        return {
            id: 'deals-overdue', category: 'data-quality', severity: 'passed',
            title: 'No overdue open deals',
            description: `None of the ${fmt(openTotal)} open deals has a close date in the past.`,
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: 'deals-overdue', category: 'data-quality',
        severity: pct(overdue, openTotal) > THRESHOLDS.overdueCriticalPct ? 'critical' : 'warning',
        title: 'Open deals past their close date',
        description: `${fmt(overdue)} of ${fmt(openTotal)} open deals (${fmtPct(overdue, openTotal)}) have a close date in the past, which makes the forecast unreliable.`,
        recommendation: 'Have owners update the close date or close these deals as lost.',
        coverage, link
    };
}

// counts: { contacts, companies, deals } owned by deactivated users.
export function checkDeactivatedOwnerRecords({ deactivatedOwners, counts, link }) {
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    if (!deactivatedOwners || !total) {
        return {
            id: 'owners-deactivated', category: 'security', severity: 'passed',
            title: 'No records assigned to deactivated users',
            description: deactivatedOwners
                ? `${plural(deactivatedOwners, 'deactivated owner')} found, none of them still owns contacts, companies or deals.`
                : 'The portal has no deactivated owners.',
            recommendation: 'No action needed.'
        };
    }
    return {
        id: 'owners-deactivated', category: 'security', severity: 'warning',
        title: 'Records assigned to deactivated users',
        description: `${plural(total, 'record')} still assigned to ${plural(deactivatedOwners, 'deactivated owner')}. Nobody is following up on them.`,
        details: Object.entries(counts).map(([object, n]) => `${object}: ${fmt(n)}`).join('\n'),
        recommendation: 'Reassign these records to active owners.',
        link
    };
}

// pipelines: [{ label, stages: [{ label, count }] }]. count is null when not measured.
export function checkPipelines({ noun, pipelines }) {
    if (!pipelines.length) {
        return [{
            id: `pipelines-${noun}`, category: 'configuration', severity: 'info',
            title: `No ${noun} pipelines`,
            description: `The portal has no ${noun} pipelines.`,
            recommendation: 'Nothing to do.'
        }];
    }
    const findings = [];
    const tooLong = pipelines.filter((p) => p.stages.length > THRESHOLDS.maxPipelineStages);
    findings.push(tooLong.length
        ? {
            id: `pipelines-${noun}-length`, category: 'configuration', severity: 'warning',
            title: `Long ${noun} pipelines`,
            description: `${plural(tooLong.length, 'pipeline has', 'pipelines have')} more than ${THRESHOLDS.maxPipelineStages} stages.`,
            details: tooLong.map((p) => `${p.label}: ${p.stages.length} stages`).join('\n'),
            recommendation: 'Merge stages that do not represent a distinct buyer commitment.'
        }
        : {
            id: `pipelines-${noun}-length`, category: 'configuration', severity: 'passed',
            title: `${capitalize(noun)} pipeline length is reasonable`,
            description: `${plural(pipelines.length, 'pipeline')}, none with more than ${THRESHOLDS.maxPipelineStages} stages.`,
            details: pipelines.map((p) => `${p.label}: ${p.stages.length} stages`).join('\n'),
            recommendation: 'No action needed.'
        });

    const measured = pipelines.filter((p) => p.stages.every((s) => s.count !== null));
    if (measured.length) {
        const empty = measured.filter((p) => p.stages.every((s) => s.count === 0));
        const unusedStages = measured
            .filter((p) => !empty.includes(p))
            .flatMap((p) => p.stages.filter((s) => s.count === 0).map((s) => `${p.label} → ${s.label}`));
        if (empty.length || unusedStages.length) {
            findings.push({
                id: `pipelines-${noun}-unused`, category: 'configuration',
                severity: empty.length ? 'warning' : 'info',
                title: `Unused ${noun} pipelines or stages`,
                description: `${plural(empty.length, 'pipeline')} with no ${noun}s at all and ${plural(unusedStages.length, 'stage')} with no ${noun}s.`,
                details: capLines([
                    ...empty.map((p) => `${p.label} (entire pipeline empty)`),
                    ...unusedStages
                ]),
                recommendation: 'Remove pipelines and stages that are not in use, or confirm they are new.'
            });
        } else {
            findings.push({
                id: `pipelines-${noun}-unused`, category: 'configuration', severity: 'passed',
                title: `Every ${noun} stage is in use`,
                description: `All stages in ${plural(measured.length, 'pipeline')} contain at least one ${noun}.`,
                recommendation: 'No action needed.'
            });
        }
    }
    return findings;
}

// properties: definitions from /crm/v3/properties/{object}.
export function checkPropertyDefinitions({ noun, properties, link }) {
    const custom = properties.filter((p) => !p.hubspotDefined && !p.archived);
    if (!custom.length) {
        return [{
            id: `properties-${noun}-definitions`, category: 'configuration', severity: 'info',
            title: `No custom ${noun} properties`,
            description: `The ${noun} object only uses HubSpot's default properties.`,
            recommendation: 'Nothing to do.'
        }];
    }
    const findings = [];
    const undocumented = custom.filter((p) => !String(p.description ?? '').trim());
    const share = pct(undocumented.length, custom.length);
    findings.push({
        id: `properties-${noun}-descriptions`, category: 'configuration',
        severity: share > 50 ? 'warning' : undocumented.length ? 'info' : 'passed',
        title: undocumented.length
            ? `Custom ${noun} properties without a description`
            : `Custom ${noun} properties are documented`,
        description: undocumented.length
            ? `${fmt(undocumented.length)} of ${plural(custom.length, `custom ${noun} property`, `custom ${noun} properties`)} have no description (${fmtPct(undocumented.length, custom.length)}).`
            : `All ${plural(custom.length, `custom ${noun} property has`, `custom ${noun} properties have`)} a description.`,
        details: undocumented.length ? capLines(undocumented.map((p) => `${p.label} (${p.name})`)) : undefined,
        recommendation: undocumented.length
            ? 'Add a description saying what each property means and what fills it.'
            : 'No action needed.',
        link
    });

    const sameLabel = findDuplicateGroups(
        custom.map((p) => ({ id: p.name, label: p.label })),
        (p) => String(p.label ?? '').trim().toLowerCase()
    );
    if (sameLabel.length) {
        findings.push({
            id: `properties-${noun}-labels`, category: 'configuration', severity: 'warning',
            title: `Custom ${noun} properties sharing a label`,
            description: `${plural(sameLabel.length, 'label is', 'labels are')} used by more than one custom property, so users cannot tell them apart.`,
            details: capLines(sameLabel.map((g) => `"${g.key}": ${g.ids.join(', ')}`)),
            recommendation: 'Consolidate these properties or give them distinct labels.',
            link
        });
    }
    return findings;
}

// usage: [{ name, label, filled }] with filled = records that have a value, or null if unmeasurable.
export function checkPropertyUsage({ noun, total, usage, customTotal, link }) {
    const measured = usage.filter((u) => u.filled !== null);
    const coverage = `Measured ${fmt(measured.length)} of ${fmt(customTotal)} custom ${noun} properties against ${fmt(total)} records${measured.length < customTotal ? ' (oldest first)' : ''}.`;
    if (!total || !measured.length) {
        return {
            id: `properties-${noun}-usage`, category: 'configuration', severity: 'info',
            title: `Custom ${noun} property usage not measurable`,
            description: total ? 'No custom properties could be measured.' : `There are no ${noun} records to measure against.`,
            recommendation: 'Nothing to do.',
            coverage
        };
    }
    const unused = measured.filter((u) => u.filled === 0);
    const low = measured.filter((u) => u.filled > 0 && pct(u.filled, total) < THRESHOLDS.lowFillPct);
    if (!unused.length && !low.length) {
        return {
            id: `properties-${noun}-usage`, category: 'configuration', severity: 'passed',
            title: `Custom ${noun} properties are in use`,
            description: `Every measured custom property is filled on at least ${THRESHOLDS.lowFillPct}% of records.`,
            recommendation: 'No action needed.',
            coverage
        };
    }
    return {
        id: `properties-${noun}-usage`, category: 'configuration',
        severity: unused.length ? 'warning' : 'info',
        title: `Unused custom ${noun} properties`,
        description: `${plural(unused.length, 'custom property is', 'custom properties are')} empty on every record; ${plural(low.length, 'more is', 'more are')} filled on fewer than ${THRESHOLDS.lowFillPct}% of records.`,
        details: capLines([
            ...unused.map((u) => `${u.label} (${u.name}): empty`),
            ...low.map((u) => `${u.label} (${u.name}): ${fmt(u.filled)} filled (${fmtPct(u.filled, total)})`)
        ]),
        recommendation: 'Archive properties nobody fills, after checking they are not used in workflows, lists or reports.',
        coverage, link
    };
}

// flows: listing from /automation/v4/flows.
export function checkWorkflows({ flows, now, link }) {
    if (!flows.length) {
        return [{
            id: 'workflows-overview', category: 'automation', severity: 'info',
            title: 'No workflows',
            description: 'The portal has no workflows.',
            recommendation: 'Nothing to do.'
        }];
    }
    const findings = [];
    const enabled = flows.filter((f) => f.isEnabled);
    const disabled = flows.filter((f) => !f.isEnabled);
    const stale = disabled
        .filter((f) => now - Date.parse(f.updatedAt) > THRESHOLDS.staleWorkflowDays * DAY_MS)
        .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));

    findings.push(stale.length
        ? {
            id: 'workflows-stale', category: 'automation',
            severity: disabled.length > enabled.length ? 'warning' : 'info',
            title: 'Stale inactive workflows',
            description: `${fmt(stale.length)} of ${plural(disabled.length, 'inactive workflow')} have not been edited in over ${THRESHOLDS.staleWorkflowDays} days (${fmt(enabled.length)} active, ${fmt(disabled.length)} inactive in total).`,
            details: capLines(stale.map((f) => `${f.name || '(no name)'}: last edited ${String(f.updatedAt).slice(0, 10)}`)),
            recommendation: 'Delete or archive workflows that will not be turned back on.',
            link
        }
        : {
            id: 'workflows-stale', category: 'automation', severity: 'passed',
            title: 'No stale inactive workflows',
            description: `${fmt(enabled.length)} active and ${fmt(disabled.length)} inactive workflows; none inactive and untouched for over ${THRESHOLDS.staleWorkflowDays} days.`,
            recommendation: 'No action needed.'
        });

    const sameName = findDuplicateGroups(flows, (f) => String(f.name ?? '').trim().toLowerCase());
    const placeholder = flows.filter((f) => {
        const name = String(f.name ?? '').trim();
        return !name || /^unnamed|^new workflow|\bcopy\b|\(clone\)|\bclone of\b|^test\b/i.test(name);
    });
    if (sameName.length || placeholder.length) {
        findings.push({
            id: 'workflows-naming', category: 'automation',
            severity: sameName.length ? 'warning' : 'info',
            title: 'Workflow naming problems',
            description: `${plural(sameName.length, 'name is', 'names are')} shared by several workflows and ${plural(placeholder.length, 'workflow has', 'workflows have')} a placeholder name (unnamed, copy, clone, test).`,
            details: capLines([
                ...sameName.map((g) => `"${g.key}" used by ${g.ids.length} workflows`),
                ...placeholder.map((f) => `${f.name || '(no name)'}${f.isEnabled ? ' (active)' : ''}`)
            ]),
            recommendation: 'Rename workflows so the name states object, trigger and purpose.',
            link
        });
    } else {
        findings.push({
            id: 'workflows-naming', category: 'automation', severity: 'passed',
            title: 'Workflow names are distinct',
            description: `All ${plural(flows.length, 'workflow')} have a unique, non-placeholder name.`,
            recommendation: 'No action needed.'
        });
    }
    return findings;
}

export function checkSuperAdmins({ users, link }) {
    const admins = users.filter((u) => u.superAdmin);
    const names = admins.map((u) => u.email || `user ${u.id}`).join('\n');
    if (admins.length > THRESHOLDS.maxSuperAdmins) {
        return {
            id: 'users-super-admins', category: 'security', severity: 'warning',
            title: 'Many super admins',
            description: `${fmt(admins.length)} of ${plural(users.length, 'user')} are super admins. Each can export all data and change any setting.`,
            details: names,
            recommendation: `Keep super admin to at most ${THRESHOLDS.maxSuperAdmins} people and give the rest a scoped role.`,
            link
        };
    }
    return {
        id: 'users-super-admins', category: 'security', severity: 'passed',
        title: 'Super admin access is limited',
        description: `${fmt(admins.length)} of ${plural(users.length, 'user')} are super admins.`,
        details: names || undefined,
        recommendation: 'No action needed.',
        link
    };
}

// usage: results from /account-info/v3/api-usage/daily/private-apps.
export function checkApiUsage({ usage }) {
    const rows = usage.filter((u) => u.usageLimit > 0);
    if (!rows.length) {
        return {
            id: 'api-usage', category: 'security', severity: 'info',
            title: 'No API usage limit reported',
            description: 'HubSpot returned no daily API limit for private apps.',
            recommendation: 'Nothing to do.'
        };
    }
    const peak = Math.max(...rows.map((u) => pct(u.currentUsage, u.usageLimit)));
    let severity = 'passed';
    if (peak >= THRESHOLDS.apiUsageCriticalPct) severity = 'critical';
    else if (peak >= THRESHOLDS.apiUsageWarnPct) severity = 'warning';
    return {
        id: 'api-usage', category: 'security', severity,
        title: severity === 'passed' ? 'Daily API usage is within limits' : 'Daily API usage is close to the limit',
        description: `Private apps have used ${peak.toFixed(1)}% of today's API call limit.`,
        details: rows.map((u) => `${u.name || 'private apps'}: ${fmt(u.currentUsage)} of ${fmt(u.usageLimit)}`).join('\n'),
        recommendation: severity === 'passed'
            ? 'No action needed.'
            : 'Find the integration making the most calls and batch or cache its requests before calls start failing.'
    };
}

function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
