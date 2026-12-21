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
  // cacheComponents/partialPrefetching حذف شد: با dynamic="force-static" مسیر /api/selftest
  // (لازم برای اکسپورت استاتیک GitHub Pages) ناسازگار بود. بازی کاملاً کلاینت‌ساید است
  // و به prefetch سرور نیاز ندارد.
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
