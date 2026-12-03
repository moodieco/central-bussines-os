import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
  experimental: {
    // Tree-shake lucide-react (42 MB in node_modules) to only bundle used icons
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
