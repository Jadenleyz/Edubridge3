import { getSchool } from './_school.js';

export default async function handler(req, res) {
  const school = await getSchool(req);
  const name = school?.name || process.env.VITE_SCHOOL_NAME || 'School Portal';
  // The logo address changes the icon address, so a new logo is picked up.
  const v = encodeURIComponent(String(school?.logo_url || '').split('/').pop() || name);
  const icon = (size, purpose) => ({
    src: `/api/icon?size=${size}${purpose === 'maskable' ? '&maskable=1' : ''}&v=${v}`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  });
  res.setHeader('Content-Type', 'application/manifest+json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).send(
    JSON.stringify({
      id: '/',
      name,
      short_name: school?.short_name || process.env.VITE_SCHOOL_SHORT_NAME || name,
      description: `${name}: admissions information and a secure portal for parents and teachers.`,
      theme_color: '#104e5b',
      background_color: '#ffffff',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')],
    })
  );
}
