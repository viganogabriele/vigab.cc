import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { AnalyticsService } from "@/lib/analytics-service"
import { resetDatabase } from "@/lib/test-postgres"
import { UrlService } from "@/lib/url-service"
import { Addresses } from "./analytics-dialog"
import { DomainProvider } from "./domain-provider"

it("keeps aliases called link and primary apart from the fixed scopes", async () => {
  const pool = await resetDatabase()
  const links = new UrlService({ pool })
  await links.createShortUrl("https://example.org/", "main", [
    "link",
    "primary",
  ])
  await links.incrementClickCount("main")
  await links.incrementClickCount("link")
  await links.incrementClickCount("link")

  const analytics = new AnalyticsService({ pool, secret: "s".repeat(32) })
  const scopes = (await analytics.getAnalytics("main"))?.scopes ?? []
  expect(
    scopes.map(({ label, lifetimeClicks }) => [label, lifetimeClicks])
  ).toEqual([
    ["All addresses", 3],
    ["/main", 1],
    ["/link", 2],
    ["/primary", 0],
  ])
  expect(new Set(scopes.map((scope) => scope.aliasId)).size).toBe(4)

  for (const selected of scopes) {
    const html = renderToStaticMarkup(
      <DomainProvider site="https://vigab.cc">
        <Addresses
          scopes={scopes}
          selected={selected.aliasId}
          select={() => {}}
        />
      </DomainProvider>
    )
    const rows = html.split("<li").slice(1)
    const pressed = rows.filter((row) => row.includes('aria-pressed="true"'))
    expect(pressed).toHaveLength(1)
    expect(pressed[0]).toContain(`>${selected.label}<`)
    const primary = rows.filter((row) => row.includes(">Primary<"))
    expect(primary).toHaveLength(1)
    expect(primary[0]).toContain(">/main<")
  }
})
