// Supabase project for accounts + stats. For now this is shared with Gold-Star-Grove's project
// (all pinochle tables/functions are prefixed pinochle_ and fully separate from that app's data). Both values are designed to be public:
// they ship inside every web page, and the data is protected by the rules in supabase/pinochle.sql.
// Supabase dashboard → Project Settings → API (or "Connect"): copy the Project URL and the publishable key.
const q = new URLSearchParams(location.search);
export const SUPABASE_URL = q.get('sbUrl') || 'https://nktcagxllusndvldkdxn.supabase.co';
export const SUPABASE_KEY = q.get('sbKey') || 'sb_publishable_XGa9-FO-Ch7ZgxnfE4bEhQ_QFHvUxH1';
