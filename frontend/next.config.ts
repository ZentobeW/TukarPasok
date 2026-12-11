import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep the dev badge clear of the settings button at the bottom of the rail.
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
