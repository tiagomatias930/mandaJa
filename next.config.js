/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ['postgres'],
  outputFileTracingIncludes: {
    '/api/[...path]': ['./node_modules/postgres/**/*'],
  },
  async rewrites() {
    const apiBaseUrl = process.env.API_BASE_URL?.replace(/\/+$/, '');
    if (!apiBaseUrl) return [];
    return [
      { source: '/api/:path*', destination: `${apiBaseUrl}/api/:path*` },
      { source: '/admin/:path*', destination: `${apiBaseUrl}/admin/:path*` },
      { source: '/admin', destination: `${apiBaseUrl}/admin/` },
    ];
  },
};

module.exports = nextConfig;
