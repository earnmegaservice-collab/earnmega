import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/geemings-command-x9v2',
          '/geemings-command-x9v2/',
          '/api/',
          '/auth/',
          '/reset-password',
          '/test-spatial',
          '/whitelist',
        ],
      },
    ],
    sitemap: 'https://horpal.com/sitemap.xml',
  };
}
