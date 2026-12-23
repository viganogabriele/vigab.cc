import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { expect, it, vi } from "vitest"
import { createMcpServer } from "./mcp-server"

it("describes every tool and calls the API behind it", async () => {
  const api = vi.fn(async () => Response.json({ ok: true }))
  const [near, far] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "test", version: "1" })
  await Promise.all([
    createMcpServer(api, "vigab.test").connect(far),
    client.connect(near),
  ])

  const { tools } = await client.listTools()
  const names = tools.map(({ name }) => name)
  expect(names).toContain("keep_bio_draft")
  expect(names).toContain("undo_change")

  await client.callTool({
    name: "get_overview",
    arguments: { project: "A & B" },
  })
  expect(api).toHaveBeenLastCalledWith(
    "GET",
    "/overview?days=30&project=A+%26+B"
  )
  await client.callTool({
    name: "update_bio_settings",
    arguments: { page: "cv", visibility: "unlisted" },
  })
  expect(api).toHaveBeenLastCalledWith("PATCH", "/bio/settings?page=cv", {
    visibility: "unlisted",
  })
  const refused = await client.callTool({
    name: "set_link_options",
    arguments: { shortCode: "go", variants: [{ name: "A" }] },
  })
  expect(refused.isError).toBe(true)
  expect(api).toHaveBeenCalledTimes(2)
})
