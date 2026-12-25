/**
 * Headers of every response, set by `next.config.ts`. On a self-hosted build
 * they replace headers of the same name set by a route handler, so list here
 * only what no handler sets with a different value.
 */
export const SECURITY_HEADERS = [
  {
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
    ],
  },
]

// Only the dashboard itself: what is below `/admin/`, or spelled `/Admin`, is
// answered by the short-link pages, whose stricter policy this would replace.
// The case counts because of `caseSensitiveRoutes` in `next.config.ts`.
export const ADMIN_HEADERS = {
  source: "/admin",
  headers: [
    {
      key: "Content-Security-Policy",
      value:
        "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src-attr 'none'",
    },
  ],
}
