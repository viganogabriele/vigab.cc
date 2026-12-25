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
// Headers match the raw pathname, while the filesystem router decodes it.
// Match the literal dashboard segment and its percent-encoded ASCII letters.
// Keep the match case-sensitive so it does not cover short codes like /Admin.
export const ADMIN_HEADERS = {
  source: "/:dashboard((?:a|%61)(?:d|%64)(?:m|%6[dD])(?:i|%69)(?:n|%6[eE]))",
  headers: [
    {
      key: "Content-Security-Policy",
      value:
        "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src-attr 'none'",
    },
  ],
}
