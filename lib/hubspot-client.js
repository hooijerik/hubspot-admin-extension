// Thin HubSpot API client: auth, throttling, 429/5xx retries, cursor pagination.
// No DOM or chrome.* dependencies, so it runs in the extension and under node --test.

const BASE_URL = 'https://api.hubapi.com';
const RETRYABLE = new Set([429, 502, 503, 504]);

export class HubSpotApiError extends Error {
    constructor(message, { status, category, endpoint } = {}) {
        super(message);
        this.name = 'HubSpotApiError';
        this.status = status;
        this.category = category;
        this.endpoint = endpoint;
    }
}

export class HubSpotClient {
    constructor({
        token,
        fetchImpl = (...args) => fetch(...args),
        sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        now = () => Date.now(),
        baseUrl = BASE_URL,
        maxRetries = 5,
        // Private apps allow at least 100 requests per 10s; the CRM Search API
        // has its own, lower per-second limit. Stay under both.
        minIntervalMs = 120,
        searchMinIntervalMs = 280
    } = {}) {
        if (!token) throw new Error('HubSpot access token is not configured');
        this.token = token;
        this.fetchImpl = fetchImpl;
        this.sleep = sleep;
        this.now = now;
        this.baseUrl = baseUrl;
        this.maxRetries = maxRetries;
        this.intervals = { api: minIntervalMs, search: searchMinIntervalMs };
        this.nextAllowed = { api: 0, search: 0 };
        this.requestCount = 0;
    }

    async throttle(kind) {
        const now = this.now();
        const at = Math.max(now, this.nextAllowed[kind]);
        this.nextAllowed[kind] = at + this.intervals[kind];
        if (at > now) await this.sleep(at - now);
    }

    async request(path, { method = 'GET', body } = {}) {
        const kind = path.endsWith('/search') ? 'search' : 'api';
        const endpoint = path.split('?')[0];

        for (let attempt = 0; ; attempt++) {
            await this.throttle(kind);
            this.requestCount++;

            let response;
            try {
                response = await this.fetchImpl(this.baseUrl + path, {
                    method,
                    headers: {
                        Authorization: `Bearer ${this.token}`,
                        'Content-Type': 'application/json'
                    },
                    ...(body !== undefined && { body: JSON.stringify(body) })
                });
            } catch (error) {
                throw new HubSpotApiError(`Network error calling ${endpoint}: ${error.message}`, { endpoint });
            }

            if (response.ok) return response.json();

            if (RETRYABLE.has(response.status) && attempt < this.maxRetries) {
                const retryAfter = Number(response.headers?.get?.('Retry-After'));
                const waitMs = retryAfter > 0
                    ? retryAfter * 1000
                    : Math.min(1000 * 2 ** attempt, 10000);
                await this.sleep(waitMs);
                continue;
            }

            throw await toApiError(response, endpoint);
        }
    }

    // Yields records from a cursor-paginated list endpoint.
    async *paginate(path, { params = {}, pageSize = 100 } = {}) {
        let after;
        do {
            const query = new URLSearchParams({ ...params, limit: String(pageSize) });
            if (after) query.set('after', after);
            const page = await this.request(`${path}?${query}`);
            yield* page.results || [];
            after = page.paging?.next?.after;
        } while (after);
    }

    // Collects up to maxRecords records; `truncated` says whether more existed.
    async getAll(path, { params, pageSize, maxRecords = Infinity } = {}) {
        const results = [];
        for await (const record of this.paginate(path, { params, pageSize })) {
            if (results.length >= maxRecords) return { results, truncated: true };
            results.push(record);
        }
        return { results, truncated: false };
    }

    // Exact number of records matching all filters, from the Search API's `total`.
    async searchTotal(objectType, filters = []) {
        const body = { limit: 1, properties: ['hs_object_id'] };
        if (filters.length) body.filterGroups = [{ filters }];
        const data = await this.request(`/crm/v3/objects/${objectType}/search`, { method: 'POST', body });
        return data.total ?? 0;
    }
}

async function toApiError(response, endpoint) {
    let payload = null;
    try {
        payload = await response.json();
    } catch {
        // Non-JSON error body: fall back to the status line.
    }
    const category = payload?.category;
    const scopes = payload?.errors?.[0]?.context?.requiredGranularScopes
        || payload?.errors?.[0]?.context?.requiredScopes;

    let message;
    if (response.status === 401) {
        message = 'The access token is invalid or expired.';
    } else if (response.status === 403) {
        message = scopes?.length
            ? `The token is missing a required scope (one of: ${scopes.join(', ')}).`
            : 'The token does not have permission for this data (missing scope).';
    } else if (response.status === 429) {
        message = 'HubSpot rate limit still exceeded after retries.';
    } else {
        message = `HubSpot API error ${response.status}${payload?.message ? `: ${payload.message}` : ''}`;
    }
    return new HubSpotApiError(message, { status: response.status, category, endpoint });
}
