import { NextRequest } from "next/server"
import type { Pool } from "pg"
import sharp from "sharp"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { Grant } from "@/lib/auth"
import { resetDatabase } from "@/lib/test-postgres"

const { env, holder } = vi.hoisted(() => ({
  env: {
    DOMAIN: "vigab.test",
    SESSION_SECRET: undefined as string | undefined,
  },
  holder: { pool: null as Pool | null },
}))

vi.mock("@/env", () => ({ env }))
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T>(cb: T) => cb,
}))
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getPool: () => ({
    query: (...args: Parameters<Pool["query"]>) =>
      (holder.pool as Pool).query(...args),
    connect: () => (holder.pool as Pool).connect(),
  }),
}))

import { POST as restPost } from "@/app/api/[...ts-rest]/route"
import { MAX_ASSET_BYTES, MAX_UPLOAD_BYTES } from "@/lib/bio-assets"
import { bioService } from "@/lib/bio-service"
import { verifiedCaller } from "@/lib/internal-caller"
import { POST } from "./route"

beforeEach(async () => {
  env.SESSION_SECRET = "test-secret-of-at-least-32-characters"
  holder.pool = await resetDatabase()
})
afterEach(() => vi.useRealTimers())

const ask = (roles: Grant[]) =>
  verifiedCaller.run(roles, () =>
    restPost(
      new NextRequest("https://vigab.test/api/bio/uploads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
    )
  )

const permission = async (): Promise<string> =>
  (await (await ask(["bio"])).json()).headers.Authorization

const send = (
  authorization: string | null,
  body: Buffer | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {}
) =>
  POST(
    new Request("https://vigab.test/api/bio-upload", {
      method: "POST",
      headers: { ...headers, ...(authorization && { authorization }) },
      body: Buffer.isBuffer(body) ? new Uint8Array(body) : body,
      duplex: "half",
    } as RequestInit)
  )

const flat = (width: number, height: number, alpha = 1) =>
  sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 200, g: 30, b: 60, alpha },
    },
  })
const noise = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: "#000",
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })

async function stored(response: Response) {
  const { url, error } = await response.json()
  expect(response.status, error).toBe(201)
  expect(url).toMatch(/^\/bio-assets\/u-[\w-]{21}\.(webp|png|jpg)$/)
  return Buffer.from(
    (await bioService.getAsset(url.split("/").at(-1))) as Uint8Array
  )
}
const count = async () =>
  (await (holder.pool as Pool).query("SELECT 1 FROM bio_assets")).rows.length

it("gives permissions only to who can upload", async () => {
  expect((await ask(["viewer"])).status).toBe(403)
  expect((await ask([])).status).toBe(403)
  for (const grant of ["admin", "bio", "urls", "bio:write"] as const)
    expect((await ask([grant])).status).toBe(201)

  const ticket = await (await ask(["bio"])).json()
  expect(ticket.url).toBe("https://vigab.test/api/bio-upload")
  // Logs keep addresses.
  const token = ticket.headers.Authorization.replace("Bearer ", "")
  expect(ticket.url).not.toContain(token)
  expect(ticket.curl).toContain(token)
  expect(ticket.curl).toContain("--data-binary")
})

it("stays closed without a real secret", async () => {
  const authorization = await permission()
  const png = await flat(2, 2).png().toBuffer()
  for (const secret of [
    undefined,
    "short",
    "replace-with-a-long-random-secret-of-yours",
  ]) {
    env.SESSION_SECRET = secret
    expect((await ask(["admin"])).status).toBe(503)
    expect((await send(authorization, png)).status).toBe(401)
  }
  env.SESSION_SECRET = "another-secret-of-at-least-32-characters"
  expect((await send(authorization, png)).status).toBe(401)
})

it("refuses permissions that are missing, altered or expired", async () => {
  const png = await flat(2, 2).png().toBuffer()
  const authorization = await permission()
  const [expires, id, signature] = authorization.slice(7).split(".")
  for (const wrong of [
    null,
    "Bearer ",
    `Bearer ${expires}.${id}`,
    `Bearer ${Number(expires) + 60}.${id}.${signature}`,
    `Bearer ${expires}.${"a".repeat(21)}.${signature}`,
    `Bearer ${expires}.${id}.${"A".repeat(43)}`,
  ])
    expect((await send(wrong, png)).status).toBe(401)

  vi.useFakeTimers({ now: Number(expires) * 1000, toFake: ["Date"] })
  expect((await send(authorization, png)).status).toBe(401)
  vi.setSystemTime(Number(expires) * 1000 - 1)
  expect((await send(authorization, png)).status).toBe(201)
  expect(await count()).toBe(1)
})

it("stores one image per permission, whatever its type", async () => {
  const png = await flat(2, 2).png().toBuffer()
  const jpg = await flat(2, 2).jpeg().toBuffer()
  const authorization = await permission()
  // A file that is refused does not use it up.
  expect((await send(authorization, Buffer.from("<svg/>"))).status).toBe(400)
  expect(await stored(await send(authorization, png))).toEqual(png)
  expect((await send(authorization, png)).status).toBe(409)
  expect((await send(authorization, jpg)).status).toBe(409)
  expect(await count()).toBe(1)

  // Both can pass the first check at the same time: the last one decides.
  const id = "b".repeat(21)
  const both = await Promise.allSettled([
    bioService.createAsset(png, id),
    bioService.createAsset(jpg, id),
  ])
  expect(both.map(({ status }) => status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ])
  expect(await count()).toBe(2)
})

it("refuses what is not an image", async () => {
  const authorization = await permission()
  for (const body of [
    Buffer.alloc(0),
    Buffer.from("%PDF-1.7"),
    Buffer.from("\x89PNG\r\n\x1a\nrest", "latin1"),
    // Cut halfway, and large enough to be decoded.
    (await noise(2100, 900).jpeg().toBuffer()).subarray(0, 40_000),
  ])
    expect((await send(authorization, body)).status).toBe(400)
  expect(await count()).toBe(0)
})

it("refuses files over the limit, also when they do not say their size", async () => {
  const authorization = await permission()
  const announced = await send(authorization, Buffer.alloc(1), {
    "content-length": String(MAX_UPLOAD_BYTES + 1),
  })
  expect(announced.status).toBe(413)

  let sent = 0
  const cancel = vi.fn()
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 65_536
      controller.enqueue(new Uint8Array(65_536))
    },
    cancel,
  })
  expect((await send(authorization, endless)).status).toBe(413)
  expect(cancel).toHaveBeenCalled()
  expect(sent).toBeLessThan(MAX_UPLOAD_BYTES + 1024 * 1024)

  // Few bytes, too many pixels.
  const huge = await flat(5000, 4000).png().toBuffer()
  expect((await send(authorization, huge)).status).toBe(400)
  expect(await count()).toBe(0)
})

it("shrinks large images whole, with their transparency", async () => {
  const wide = await flat(3000, 1500, 0)
    .composite([
      { input: await flat(1500, 1500).png().toBuffer(), left: 0, top: 0 },
    ])
    .png()
    .toBuffer()
  const image = sharp(await stored(await send(await permission(), wide)))
  expect(await image.metadata()).toMatchObject({
    format: "webp",
    width: 2000,
    height: 1000,
    hasAlpha: true,
  })
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
  const alphaAt = (x: number) => data[(500 * info.width + x) * 4 + 3]
  expect([alphaAt(400), alphaAt(1600)]).toEqual([255, 0])
})

it("turns photos upright and removes their metadata, even small ones", async () => {
  const photo = await flat(300, 200)
    .jpeg()
    .withExif({ IFD0: { Copyright: "Somebody" } })
    .withMetadata({ orientation: 6 })
    .toBuffer()
  const result = await sharp(
    await stored(await send(await permission(), photo))
  ).metadata()
  expect(result).toMatchObject({ width: 200, height: 300 })
  expect(result.exif).toBeUndefined()
  expect(result.orientation).toBeUndefined()
})

it("keeps shrinking detailed images until they fit", async () => {
  const detailed = await noise(2000, 2000).jpeg({ quality: 70 }).toBuffer()
  expect(detailed.length).toBeGreaterThan(MAX_ASSET_BYTES)
  expect(detailed.length).toBeLessThan(MAX_UPLOAD_BYTES)
  const result = await stored(await send(await permission(), detailed))
  expect(result.length).toBeLessThanOrEqual(MAX_ASSET_BYTES)
  const { width, height } = await sharp(result).metadata()
  expect(width).toBe(height)
  expect(width).toBeGreaterThan(600)
})
