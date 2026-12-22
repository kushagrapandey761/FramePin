import type { NextConfig } from 'next';

const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
).replace(/\/+$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@framepin/shared'],
  async rewrites() {
    return [
      {
        source: '/api/proxy/:path*',
        destination: `${API_ORIGIN}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
