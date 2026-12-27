import { expect, it } from "vitest"
import { hostOf, isLocalHost, makeAliasUrl, parseSiteUrl } from "./site-url"

it.each([
  [{ domain: "links.example.com" }, "https://links.example.com"],
  [{ domain: "links.example.com:8443" }, "https://links.example.com:8443"],
  [{ domain: "localhost:6111" }, "http://localhost:6111"],
  [{ domain: "127.0.0.1:6111" }, "http://127.0.0.1:6111"],
  [{ domain: "[::1]:6111" }, "http://[::1]:6111"],
  // Not this computer, even if it starts like it.
  [{ domain: "localhost.example.com" }, "https://localhost.example.com"],
  [{ domain: "192.168.1.10:6111" }, "https://192.168.1.10:6111"],
  [{ domain: "http://nas.lan/" }, "http://nas.lan"],
  [{ publicUrl: "http://192.168.1.10:6111" }, "http://192.168.1.10:6111"],
  [{ publicUrl: "https://Links.Example.com/" }, "https://links.example.com"],
  [{ publicUrl: "http://a.lan", domain: "b.example" }, "http://a.lan"],
  [{ publicUrl: "https://example.com/links" }, null],
  [{ publicUrl: "https://example.com/?a=1" }, null],
  [{ publicUrl: "https://example.com/#top" }, null],
  [{ publicUrl: "https://user:pass@example.com" }, null],
  [{ domain: "example.com/links" }, null],
  [{ publicUrl: "a.lan" }, null],
  [{ publicUrl: "ftp://a.lan" }, null],
  [{ domain: "two words" }, null],
  [{ publicUrl: "", domain: "" }, null],
  [{}, null],
])("reads the address of the site from %j", (settings, site) => {
  expect(parseSiteUrl(settings)).toBe(site)
})

it("recognizes IPv4 and IPv6 loopback hosts", () => {
  expect(isLocalHost("localhost")).toBe(true)
  expect(isLocalHost("127.0.0.1")).toBe(true)
  expect(isLocalHost("[::1]")).toBe(true)
  expect(isLocalHost("192.168.1.10")).toBe(false)
})

it("keeps the protocol and the port on every address", () => {
  const site = "http://192.168.1.10:6111"
  expect(hostOf(site)).toBe("192.168.1.10:6111")
  expect(makeAliasUrl(site, "events/2027")).toBe(`${site}/events/2027`)
  expect(makeAliasUrl(site, "go.lan:promo")).toBe("http://go.lan:6111/promo")
  expect(makeAliasUrl("https://a.example", "b.example:promo")).toBe(
    "https://b.example/promo"
  )
})
