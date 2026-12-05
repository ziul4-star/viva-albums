import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: [
    "**.run.app",
    "*.run.app",
    "**.usercontent.goog",
    "**.google.com",
    "**.googleapis.com",
    "**.web.app",
    "**.firebaseapp.com",
  ],
};

export default nextConfig;

