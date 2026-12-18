import bundleAnalyzer from "@next/bundle-analyzer"
import type { NextConfig } from "next"
import { BIO_IMAGE_HOSTS } from "./src/lib/validations"

const ANALYZE_AND_PROFILE = !!process.env.ANALYZE
const withBundleAnalyzer = bundleAnalyzer({ enabled: ANALYZE_AND_PROFILE })

const nextConfig: NextConfig = {
  // Vercel handles packaging/tracing natively; keep standalone for Docker/self-hosted builds.
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  images: {
    remotePatterns: BIO_IMAGE_HOSTS.map((hostname) => ({
      protocol: "https",
      hostname,
      port: "",
    })),
  },
  transpilePackages: ["@t3-oss/env-nextjs", "@t3-oss/env-core"],
  experimental: { reactCompiler: true, swcTraceProfiling: ANALYZE_AND_PROFILE },

  // Added for routing to vigab-links
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          destination: "https://vigab-links.vercel.app",
        },
      ],
    }
  },
}

export default withBundleAnalyzer(nextConfig)
