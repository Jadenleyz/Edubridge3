/** Looks up the public identity of the school that owns this web address. */
export async function getSchool(req) {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/get_school_bootstrap_status`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: process.env.VITE_SCHOOL_SLUG || null, p_hostname: host }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    return row?.school || null;
  } catch {
    return null;
  }
}
