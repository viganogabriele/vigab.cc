import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import AdminLayout from "@/app/admin/layout"
import { URLRecord } from "@/lib/schemas"
import { QrCodeDialog } from "./qr-code-dialog"
import { MobileRow } from "./url-record-row"

vi.hoisted(() => {
  process.env.DOMAIN = "example.test"
})
// Dialogs render in a portal, which static markup leaves out.
vi.mock("./ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    Dialog: Part,
    DialogContent: Part,
    DialogDescription: Part,
    DialogFooter: Part,
    DialogHeader: Part,
    DialogTitle: Part,
  }
})
vi.mock("./qr-code", () => ({
  QrCode: ({ url }: { url: string }) => <output>{url}</output>,
}))

const url = URLRecord.parse({
  id: 1,
  is_custom: true,
  original_url: "https://destination.test/",
  short_code: "hello",
  created_at: 0,
  updated_at: 0,
  click_count: 0,
  aliases: ["hey"],
})
const noop = () => {}
const row = (
  <MobileRow
    url={url}
    canWrite
    onDelete={noop}
    onHistory={noop}
    onArchive={noop}
    onProject={noop}
    onEdit={noop}
    onQrCode={noop}
    onToggleStar={noop}
    onAnalytics={noop}
    onTag={noop}
  />
)

it("builds short links with the domain of the server", () => {
  const html = renderToStaticMarkup(<AdminLayout>{row}</AdminLayout>)
  expect(html).toContain('href="https://example.test/hello"')
  expect(html).not.toContain("vigab.cc")
})

it.each([
  [undefined, "hello"],
  ["hey", "hey"],
])("encodes that domain in the QR code of alias %s", (aliasCode, code) => {
  const html = renderToStaticMarkup(
    <AdminLayout>
      <QrCodeDialog open url={url} aliasCode={aliasCode} onOpenChange={noop} />
    </AdminLayout>
  )
  expect(html).toContain(`<output>https://example.test/${code}?src=qr</output>`)
  expect(html).not.toContain("vigab.cc")
})

it("fails instead of guessing a domain", () => {
  expect(() => renderToStaticMarkup(row)).toThrow("DomainProvider")
})
