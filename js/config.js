// Where the accounts & stats API lives (a Cloudflare Worker — see api/).
// For testing you can override it with ?api=http://127.0.0.1:8787
const q = new URLSearchParams(location.search);
export const API_BASE = (q.get('api') || 'REPLACE_WITH_WORKER_URL').replace(/\/+$/, '');
