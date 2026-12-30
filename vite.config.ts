import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawSchoolName = env.VITE_SCHOOL_NAME?.trim() || 'School Portal';
  const rawShortName =
    env.VITE_SCHOOL_SHORT_NAME?.trim() ||
    (rawSchoolName.length <= 12 ? rawSchoolName : rawSchoolName.replace(/\s+/g, '').slice(0, 12));
  const schoolName = escapeHtml(rawSchoolName);
  const schoolShortName = escapeHtml(rawShortName);
  const themeColor = HEX.test(env.VITE_BRAND_PRIMARY?.trim() || '')
    ? env.VITE_BRAND_PRIMARY.trim()
    : '#0F2547';

  const runtimeCaching: Array<{
    urlPattern: RegExp;
    handler: 'NetworkOnly';
  }> = [
    {
      urlPattern: /^https:\/\/[^/]*\.supabase\.co\/.*/i,
      handler: 'NetworkOnly',
    },
    {
      urlPattern: /^https:\/\/[^/]*\.supabase\.in\/.*/i,
      handler: 'NetworkOnly',
    },
    {
      urlPattern: /^https:\/\/[^/]*\.flutterwave\.com\/.*/i,
      handler: 'NetworkOnly',
    },
    {
      urlPattern: /^https:\/\/[^/]*\.ravepay\.co\/.*/i,
      handler: 'NetworkOnly',
    },
    {
      urlPattern: /^https:\/\/[^/]*\.sentry\.io\/.*/i,
      handler: 'NetworkOnly',
    },
    {
      urlPattern: /^https?:\/\/[^/]+\/api(?:\/|$).*/i,
      handler: 'NetworkOnly',
    },
  ];

  const supabaseUrl = env.VITE_SUPABASE_URL?.trim();
  if (supabaseUrl) {
    try {
      const origin = new URL(supabaseUrl).origin;
      runtimeCaching.unshift({
        urlPattern: new RegExp(`^${escapeRegExp(origin)}/.*`, 'i'),
        handler: 'NetworkOnly',
      });
    } catch {
      // Ignore malformed env placeholder URLs during config loading.
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'school-name-html-fallback',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            return html
              .replaceAll('%VITE_SCHOOL_NAME%', schoolName)
              .replaceAll('%VITE_SCHOOL_SHORT_NAME%', schoolShortName);
          },
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'favicon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'offline.html',
          'robots.txt',
          'sitemap.xml',
        ],
        // Served per school by api/manifest.js so the installed icon is the school logo.
        manifest: false,
        workbox: {
          importScripts: ['/push-sw.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/offline\.html$/, /^\/robots\.txt$/, /^\/sitemap\.xml$/, /^\/\.well-known\//],
          runtimeCaching,
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@sentry/react',
        '@supabase/supabase-js',
        'lucide-react',
        'recharts',
        'jspdf',
        'jspdf-autotable',
      ],
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'recharts',
                test: /node_modules[\\/](recharts|d3-.*|victory-vendor|react-smooth|recharts-scale)[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
