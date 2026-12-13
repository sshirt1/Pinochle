// The game's own Supabase project (accounts + stats). Both values are designed to be public:
// they ship inside every web page, and the data is protected by the rules in supabase/pinochle.sql.
// Supabase dashboard → Project Settings → API (or "Connect"): copy the Project URL and the publishable key.
const q = new URLSearchParams(location.search);
export const SUPABASE_URL = q.get('sbUrl') || 'PASTE_PROJECT_URL_HERE';
export const SUPABASE_KEY = q.get('sbKey') || 'PASTE_PUBLISHABLE_KEY_HERE';
