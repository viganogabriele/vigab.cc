import bundleAnalyzer from "@next/bundle-analyzer"
import type { NextConfig } from "next"
import { MAX_IMAGE_PIXELS } from "./src/lib/bio-assets"
import { ADMIN_HEADERS, SECURITY_HEADERS } from "./src/lib/security-headers"
import { BIO_IMAGE_HOSTS } from "./src/lib/validations"

const ANALYZE_AND_PROFILE = !!process.env.ANALYZE
const withBundleAnalyzer = bundleAnalyzer({ enabled: ANALYZE_AND_PROFILE })

// pnpm installs the glibc and the musl build of sharp, 19 MB each. Vercel runs
// glibc; the Docker image is Alpine, so elsewhere both are kept.
const SHARP_PLATFORM = process.env.VERCEL ? "linux-*" : "linux*"

const nextConfig: NextConfig = {
  // Vercel handles packaging/tracing natively; keep standalone for Docker/self-hosted builds.
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  // The build does not trace what sharp loads at run time, so on Vercel every
  // function that used it answered 500. The patterns without `/**/*` keep the
  // links pnpm makes, through which sharp finds its binary and libvips.
  outputFileTracingIncludes: {
    "/**": [
      `./node_modules/.pnpm/@img+sharp-${SHARP_PLATFORM}/node_modules/@img/sharp-linux*/**/*`,
      `./node_modules/.pnpm/@img+sharp-libvips-${SHARP_PLATFORM}/node_modules/@img/sharp-libvips-*/**/*`,
      `./node_modules/.pnpm/@img+sharp-${SHARP_PLATFORM}/node_modules/@img/sharp-libvips-*`,
      "./node_modules/.pnpm/sharp@*/node_modules/@img/*",
    ],
  },
  headers: async () => [...SECURITY_HEADERS, ADMIN_HEADERS],
  images: {
    // 90 is for the large photo of a bio page.
    qualities: [75, 90],
    remotePatterns: BIO_IMAGE_HOSTS.map((hostname) => ({
      protocol: "https",
      hostname,
      port: "",
    })),
  },
  transpilePackages: ["@t3-oss/env-nextjs", "@t3-oss/env-core"],
  experimental: {
    reactCompiler: true,
    // Headers match like the pages do: `/Admin` can be a short link.
    caseSensitiveRoutes: true,
    // The page a visitor landed on is kept as long as the ones fetched ahead,
    // so going back to it by a link is as quick (`page-transitions.tsx`).
    staleTimes: { dynamic: 300, static: 300 },
    swcTraceProfiling: ANALYZE_AND_PROFILE,
    imgOptMaxInputPixels: MAX_IMAGE_PIXELS,
  },
}

export default withBundleAnalyzer(nextConfig)
