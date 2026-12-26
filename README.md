# HubSpot Portal Audit

A Chrome side-panel extension by [GTM AI](https://gtmai.nl/) that audits a HubSpot portal and exports the findings as CSV. It is read-only: it never creates, changes or deletes anything in HubSpot.

## What it checks

Every finding comes from an API measurement. A check that cannot run (missing scope, API error) is reported as **Not checked**, never as a pass.

| Category | Check | How it is measured |
|---|---|---|
| Data quality | Contacts missing email, name, lifecycle stage or owner | Exact counts for the whole portal (CRM Search `total`) |
| | Duplicate contact emails, contacts sharing a full name, malformed emails | Reads every contact, up to the scan limit |
| | Companies missing domain, name or owner | Exact counts |
| | Duplicate company domains | Reads every company, up to the scan limit |
| | Open deals past their close date; open deals missing amount, close date or owner | Exact counts |
| Configuration | Deal pipelines with more than 10 stages; empty pipelines and stages | Pipelines API plus one count per stage |
| | Custom properties without a description or sharing a label (contacts, companies, deals) | Properties API |
| | Custom properties that are empty or filled on under 1% of records | One count per custom property, oldest 100 per object |
| Automation | Inactive workflows untouched for 180+ days; duplicate and placeholder workflow names | `/automation/v4/flows` |
| Users & security | Records still owned by deactivated users | Archived owners plus exact counts |
| | Number of super admins | `/settings/v3/users` |
| | Daily API usage against the limit | `/account-info/v3/api-usage/daily/private-apps` |

Each finding states its coverage. When the scan limit is reached, the finding says how many records were read and that the count is a lower bound. Severity thresholds are in `THRESHOLDS` in `lib/checks.js`.

## Install

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select this folder. Chrome 116 or newer.
2. In HubSpot, create a private app (Settings → Integrations → Private Apps) with these read scopes:
   - `crm.objects.contacts.read`, `crm.objects.companies.read`, `crm.objects.deals.read`
   - `crm.objects.owners.read`
   - `crm.schemas.contacts.read`, `crm.schemas.companies.read`, `crm.schemas.deals.read`
   - `automation`
   - `settings.users.read`
3. Click the extension icon to open the side panel, paste the access token under **Settings** and click **Save and test**.
4. Open **Audit** and click **Run audit**.

If a scope is missing, HubSpot's error names the scope it wants and the extension shows that text in the "Not checked" finding.

## Token handling

- The token is stored in `chrome.storage.local`, so it stays in this browser profile and is not synced to your Google account. A token saved by version 1 in synced storage is moved and the synced copy deleted on first start.
- The only host the extension can reach is `api.hubapi.com`. It has no content script and no access to HubSpot pages.
- Audit results are kept in memory only and disappear when the panel closes.

## Rate limits and large portals

Requests are spaced to stay under HubSpot's private-app and Search API limits, and a 429 or 502/503/504 is retried with the `Retry-After` delay or exponential backoff. Under **Settings** you can set the duplicate scan limit (10,000, 50,000 or 250,000 records per object) and switch off property usage measurement, which is the slowest step.

## Development

```
npm test          # unit tests, no dependencies (Node 20+)
npm run test:e2e  # loads the extension in Chromium; needs Playwright installed
```

| Path | Purpose |
|---|---|
| `lib/hubspot-client.js` | Auth, throttling, retries, cursor pagination |
| `lib/checks.js` | Pure rules: data in, findings out |
| `lib/audit.js` | Fetches the data and runs the checks |
| `lib/report.js` | CSV export |
| `sidebar.html`, `sidebar.js`, `styles.css` | Side panel UI |
| `tests/fake-hubspot.js` | In-memory HubSpot API with a fixture whose correct audit numbers are known |

The tests run the whole audit against the fake portal and compare each finding with numbers derived by hand from the fixture.
