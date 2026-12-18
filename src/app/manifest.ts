import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BizmaticX — Studio & Client OS',
    short_name: 'BizmaticX',
    description: 'Centralized Digital Marketing Agency Operations, Billing & Client Portal',
    start_url: '/login',
    display: 'standalone',
    background_color: '#13112c',
    theme_color: '#312e81',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
