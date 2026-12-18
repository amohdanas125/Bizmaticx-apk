import type { NextConfig } from 'next';

function getB2ConnectSource(): string {
  const endpoint = process.env.B2_ENDPOINT?.trim();
  if (!endpoint) return 'https://*.backblazeb2.com';
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol === 'https:') {
      return `https://*.backblazeb2.com ${parsed.origin}`;
    }
  } catch {
    // Ignore malformed optional endpoint at build time
  }
  return 'https://*.backblazeb2.com';
}

const isDev = process.env.NODE_ENV !== 'production';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://checkout.razorpay.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' ${getB2ConnectSource()} https://api.razorpay.com https://lumberjack.razorpay.com`,
      "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
