import type { MetadataRoute } from 'next';

const DISALLOW_PATHS = [
  '/geemings-command-x9v2',
  '/geemings-command-x9v2/',
  '/api/',
  '/auth/',
  '/admin',
  '/reset-password',
  '/test-spatial',
  '/whitelist',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: [
          '*',
          'Googlebot',
          'Bingbot',
          'OAI-SearchBot',
          'ChatGPT-User',
          'PerplexityBot',
          'Claude-SearchBot',
        ],
        allow: '/',
        disallow: DISALLOW_PATHS,
      },
    ],
    sitemap: 'https://www.horpal.com/sitemap.xml',
    host: 'https://www.horpal.com',
  };
}
