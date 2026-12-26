// CSV export of an audit result.

import { CATEGORIES } from './audit.js';

const COLUMNS = ['Category', 'Severity', 'Title', 'Description', 'Details', 'Recommendation', 'Coverage', 'Link'];

// Quotes every cell and neutralizes values a spreadsheet would run as a formula.
export function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

export function auditToCsv(audit) {
    const categoryLabel = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));
    const rows = [
        COLUMNS,
        ...audit.findings.map((f) => [
            categoryLabel[f.category] || f.category,
            f.severity,
            f.title,
            f.description,
            f.details,
            f.recommendation,
            f.coverage,
            f.link
        ])
    ];
    return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function auditFilename(audit) {
    const portal = audit.account?.portalId ? `-${audit.account.portalId}` : '';
    return `hubspot-audit${portal}-${audit.finishedAt.slice(0, 10)}.csv`;
}
