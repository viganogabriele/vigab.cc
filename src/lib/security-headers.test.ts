import { expect, it } from "vitest"
import nextConfig from "../../next.config"
import { passwordPage } from "./link-pages"
import { SECURITY_HEADERS } from "./security-headers"

it("sets the three headers on every response", async () => {
  expect(await nextConfig.headers?.()).toEqual([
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
    {
      source: "/admin/:path*",
      headers: [
        {
          key: "Content-Security-Policy",
          value:
            "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src-attr 'none'",
        },
      ],
    },
  ])
})

// Next drops a handler's header when the config already set one of that name.
// - Referrer-Policy: the link pages would lose their `no-referrer`.
// - Content-Security-Policy: they would lose their `default-src 'none'`. A
//   policy for the other pages must never match `/<shortCode>`.
// - Strict-Transport-Security: up to whoever terminates TLS for the domain.
it("leaves out the headers that need a decision of their own", () => {
  const names = SECURITY_HEADERS.flatMap(({ headers }) =>
    headers.map(({ key }) => key.toLowerCase())
  )
  expect(names).not.toContain("referrer-policy")
  expect(names).not.toContain("content-security-policy")
  expect(names).not.toContain("strict-transport-security")
})

it("replaces no header of the link pages", () => {
  const own = passwordPage().headers
  expect(own.get("Referrer-Policy")).toBe("no-referrer")
  expect(own.get("Content-Security-Policy")).toContain("default-src 'none'")
  for (const { headers } of SECURITY_HEADERS)
    for (const { key } of headers) expect(own.has(key)).toBe(false)
})
