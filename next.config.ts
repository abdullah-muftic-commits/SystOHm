import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

/**
 * Next.js rejects form submissions (server actions) whose Origin differs from the host the server sees.
 * Behind a forwarding proxy such as GitHub Codespaces, list the public address here:
 *   SERVER_ACTIONS_ALLOWED_ORIGINS=my-host.example.org,*.example.org   (comma-separated, in .env)
 * In a codespace, its own forwarded address for port 3000 and localhost:3000 are added automatically.
 */
const allowedOrigins = [
  ...(process.env.SERVER_ACTIONS_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  // In a codespace the app is opened either at its forwarded address or, through VS Code's port
  // forwarding, at localhost:3000 on the person's own computer: both are the same person's browser.
  ...(process.env.CODESPACE_NAME
    ? [`${process.env.CODESPACE_NAME}-3000.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}`, 'localhost:3000']
    : []),
];

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@node-rs/argon2', 'postgres', 'nodemailer', 'mammoth', 'archiver', 'docx', 'unpdf'],
  experimental: { serverActions: { bodySizeLimit: '4mb', ...(allowedOrigins.length ? { allowedOrigins } : {}) } },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};
export default config;
