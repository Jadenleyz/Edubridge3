import { getSchool } from './_school.js';

const escapeHtml = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Page shown to WhatsApp, Facebook and other apps that preview shared links (see "redirects" in vercel.json).
 * They don't run JavaScript, so the school's name has to be in the page itself.
 */
export default async function handler(req, res) {
  const school = await getSchool(req);
  const name = school?.name || process.env.VITE_SCHOOL_NAME || 'School Portal';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const site = `https://${host}`;

  // Rebuild the address that was shared, so opening the preview goes to that page.
  const query = new URL(req.url, site).searchParams;
  const path = String(query.get('path') || '').replace(/^\/+/, '');
  query.delete('path');
  const shared = `${site}/${path}${query.size ? `?${query}` : ''}`;

  const title = escapeHtml(name);
  const description = escapeHtml(
    school?.motto?.trim() || 'Admissions, results, attendance and fees for parents and teachers.'
  );
  // The logo address changes the image address, so a new logo is picked up.
  const v = encodeURIComponent(String(school?.logo_url || '').split('/').pop() || name);
  const image = escapeHtml(`${site}/api/icon?size=512&v=${v}`);
  const link = escapeHtml(shared);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title}</title>
    <meta name="robots" content="noindex" />
    <meta name="description" content="${description}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${link}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:site_name" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${image}" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${image}" />
  </head>
  <body><a href="${link}">${title}</a></body>
</html>
`);
}
