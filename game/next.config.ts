import type { NextConfig } from "next";

// خروجی استاتیک برای GitHub Pages: BUILD_EXPORT=1 npm run build
const isExport = process.env.BUILD_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  ...(isExport
    ? {
        output: "export",
        basePath,
        assetPrefix: `${basePath}/`,
        images: { unoptimized: true },
        trailingSlash: true,
      }
    : {}),
  ...(isExport ? {} : { cacheComponents: true, partialPrefetching: true, devIndicators: false }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
