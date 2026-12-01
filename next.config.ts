import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Self-contained server for the Docker / Cloud Run image (see Dockerfile)
  output: "standalone",
};

export default nextConfig;
