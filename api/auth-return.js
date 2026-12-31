/**
 * Sign-up and password emails for every school come back here, then go on to the school in "to".
 * Supabase limits its list of allowed addresses to 2,048 characters, too short to name each school.
 * The sign-in details are in the part of the link after "#". Browsers never send that part to a server
 * and carry it across this redirect, so it must only ever go to an approved school address.
 */
export default async function handler(req, res) {
  const to = String(new URL(req.url, 'https://localhost').searchParams.get('to') || '').toLowerCase();
  const approved = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(to) && (await isSchoolAddress(to));
  res.setHeader('Cache-Control', 'no-store');
  if (approved) {
    res.setHeader('Location', `https://${to}/`);
    res.status(302).end();
    return;
  }
  // No redirect here: it would carry the sign-in details to the wrong site.
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(400).send(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '<title>Link not recognised</title><body style="font-family:sans-serif;padding:24px">' +
      '<h1>We could not open your school</h1><p>Open your school website and sign in there, ' +
      'or ask the school office for help.</p></body></html>'
  );
}

async function isSchoolAddress(host) {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/is_school_address`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_hostname: host }),
    });
    return res.ok && (await res.json()) === true;
  } catch {
    return false;
  }
}
