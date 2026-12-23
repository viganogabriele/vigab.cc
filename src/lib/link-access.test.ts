import { beforeEach, describe, expect, it } from "vitest"
import { linkState, resolveLinkWindow, windowState } from "./link-access"
import {
  accessChanges,
  accessDraft,
  accessProblem,
  undoChanges,
} from "./link-access-draft"
import { PASSWORD_ATTEMPTS } from "./password-gate"
import type { UrlRecord } from "./schemas"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

const now = new Date("2026-05-10T12:00:00Z")
const later = (minutes: number) => new Date(+now + minutes * 60_000)
const open = { active_from: null, expires_at: null }

describe("online window", () => {
  it("counts a duration from now, or from a later activation", () => {
    expect(resolveLinkWindow({ expires_in_minutes: 240 }, open, now)).toEqual({
      active_from: null,
      expires_at: later(240),
    })
    expect(
      resolveLinkWindow(
        { expires_in_minutes: 60, active_from: later(30) },
        open,
        now
      )
    ).toEqual({ active_from: later(30), expires_at: later(90) })
  })

  it("turns off immediately, even before the activation date", () => {
    const off = resolveLinkWindow(
      { expires_in_minutes: 0 },
      { active_from: later(60), expires_at: later(120) },
      now
    )
    expect(off).toEqual({ active_from: null, expires_at: now })
    expect(windowState(off.active_from, off.expires_at, now)).toBe("expired")
  })

  it("extends, removes and validates against the stored dates", () => {
    const current = { active_from: later(10), expires_at: later(60) }
    expect(
      resolveLinkWindow({ expires_at: later(90) }, current, now).expires_at
    ).toEqual(later(90))
    expect(
      resolveLinkWindow({ expires_at: null }, current, now).expires_at
    ).toBeNull()
    expect(() =>
      resolveLinkWindow({ expires_at: later(5) }, current, now)
    ).toThrow(/after/)
  })

  it("only sends the settings that changed in the form", () => {
    const saved = accessDraft()
    expect(accessChanges(saved, saved)).toEqual({})
    expect(
      accessChanges(
        {
          ...saved,
          availability: { from: null, until: later(60) },
          maxClicks: "1",
        },
        saved
      )
    ).toEqual({ expires_at: later(60).toISOString(), max_clicks: 1 })
    // Turning off leaves the time to the server, whatever the dates say.
    expect(
      accessChanges(
        { ...saved, off: true, availability: { from: null, until: now } },
        saved
      )
    ).toEqual({ expires_in_minutes: 0 })
    const limited = { ...saved, maxClicks: "5", fallbackUrl: "https://a.b" }
    expect(accessChanges(saved, limited)).toEqual({
      max_clicks: null,
      fallback_url: null,
    })
  })
})

describe("settings that cannot be saved", () => {
  const draft = accessDraft()
  it("explains the problem before sending anything", () => {
    expect(accessProblem(draft)).toBeNull()
    expect(
      accessProblem({
        ...draft,
        availability: { from: later(60), until: later(30) },
      })
    ).toMatch(/after the start/)
    expect(accessProblem({ ...draft, maxClicks: "0" })).toMatch(/click limit/)
    expect(accessProblem({ ...draft, maxClicks: "1.5" })).toMatch(/whole/)
    expect(accessProblem({ ...draft, fallbackUrl: "nope" })).toMatch(/fallback/)
    expect(accessProblem({ ...draft, password: "1234567" })).toMatch(/8 char/)
    expect(accessProblem({ ...draft, password: "12345678" })).toBeNull()
  })
})

describe("undoing a change", () => {
  const link = (patch: Partial<UrlRecord> = {}) =>
    ({
      active_from: null,
      expires_at: null,
      fallback_url: null,
      max_clicks: null,
      limited_clicks: 0,
      has_password: false,
      targets: [],
      ...patch,
    }) as unknown as UrlRecord
  const undo = (
    before: UrlRecord,
    patch: Partial<ReturnType<typeof accessDraft>>
  ) => undoChanges({ ...accessDraft(before), ...patch }, before)

  it("puts back dates, fallback and limit", () => {
    const until = later(60)
    const before = link({ expires_at: until, max_clicks: 5, limited_clicks: 2 })
    expect(
      undo(before, {
        availability: { from: null, until: null },
        fallbackUrl: "https://example.com",
        maxClicks: "9",
      })
    ).toEqual({
      expires_at: until.toISOString(),
      fallback_url: null,
      max_clicks: 5,
    })
  })

  it("puts back both dates of a link that was turned off", () => {
    expect(undo(link({ active_from: now }), { off: true })).toEqual({
      active_from: now.toISOString(),
      expires_at: null,
    })
  })

  it("removes a password that was just added", () => {
    expect(undo(link(), { password: "long enough" })).toEqual({
      password: null,
    })
  })

  it("is not offered when the stored password is gone", () => {
    const before = link({ has_password: true })
    expect(undo(before, { password: "long enough" })).toBeNull()
    expect(undo(before, { removePassword: true })).toBeNull()
  })

  it("is not offered when it would forget the clicks already used", () => {
    const usedUp = link({ max_clicks: 1, limited_clicks: 1 })
    expect(undo(usedUp, { maxClicks: "" })).toBeNull()
    const unused = link({ max_clicks: 1 })
    expect(undo(unused, { maxClicks: "" })).toEqual({ max_clicks: 1 })
  })
})

describe("access settings (PostgreSQL)", () => {
  let service: UrlService
  let pool: Awaited<ReturnType<typeof resetDatabase>>
  beforeEach(async () => {
    pool = await resetDatabase()
    service = new UrlService({ pool })
  })
  const create = (code: string, access = {}, aliases?: string[]) =>
    service.createShortUrl(
      "https://example.org",
      code,
      aliases,
      undefined,
      false,
      access
    )

  it("resolves the rules for the primary code and its aliases", async () => {
    const link = await create(
      "main",
      { max_clicks: 1, password: "secret", fallback_url: "https://b.org" },
      ["other"]
    )
    expect(link).toMatchObject({ max_clicks: 1, has_password: true })
    expect(link).not.toHaveProperty("password_hash")
    for (const code of ["main", "other"])
      expect((await service.resolveClickTarget(code))?.access).toEqual({
        activeFrom: null,
        expiresAt: null,
        fallbackUrl: "https://b.org",
        limited: true,
        protected: true,
      })
    await create("plain")
    expect(await service.resolveClickTarget("plain")).not.toHaveProperty(
      "access"
    )
  })

  it("never gives out more clicks than the limit", async () => {
    const { id } = await create("once", { max_clicks: 3 })
    const taken = await Promise.all(
      Array.from({ length: 10 }, () => service.consumeLimitedClick(id))
    )
    expect(taken.filter(Boolean)).toHaveLength(3)

    const raised = await service.patchUrl("once", { max_clicks: 4 })
    expect(raised).toMatchObject({ limited_clicks: 3, max_clicks: 4 })
    expect(await service.consumeLimitedClick(id)).toBe(true)
    expect(await service.consumeLimitedClick(id)).toBe(false)

    await service.patchUrl("once", { max_clicks: null })
    expect(await service.consumeLimitedClick(id)).toBe(true)
    const reset = await service.patchUrl("once", { max_clicks: 1 })
    expect(reset && linkState(reset)).toBe("online")
    expect(reset?.limited_clicks).toBe(0)
  })

  it("keeps the other settings on a partial update", async () => {
    await create("keep", { expires_in_minutes: 60, password: "secret" })
    const starred = await service.patchUrl("keep", { is_starred: true })
    expect(starred).toMatchObject({ is_starred: true, has_password: true })
    expect(starred?.expires_at).toBeInstanceOf(Date)
    const off = await service.patchUrl("keep", { expires_in_minutes: 0 })
    expect(off && linkState(off)).toBe("expired")
    const back = await service.patchUrl("keep", {
      expires_at: null,
      password: null,
    })
    expect(back).toMatchObject({ expires_at: null, has_password: false })
    expect(await service.patchUrl("missing", { max_clicks: 1 })).toBeNull()
  })

  it("checks the password and limits the attempts per visitor", async () => {
    const { id } = await create("locked", { password: "secret" })
    // Almost out of attempts: a success must not use up the last one.
    await pool.query(
      `INSERT INTO url_password_attempts
       SELECT $1, visitor, date_bin('15 minutes', now(), 'epoch'), $2
       FROM unnest(ARRAY['good', 'bad']) visitor`,
      [id, PASSWORD_ATTEMPTS.perVisitor - 1]
    )
    expect(await service.checkPassword(id, "secret", "good")).toBe("ok")
    expect(await service.checkPassword(id, "nope", "bad")).toBe("wrong")
    expect(await service.checkPassword(id, "secret", "bad")).toBe("limited")
    expect(await service.checkPassword(id, "secret", "good")).toBe("ok")
  })

  it("limits the attempts on one link across visitors", async () => {
    const { id } = await create("spread", { password: "secret" })
    await pool.query(
      `INSERT INTO url_password_attempts VALUES
         ($1, 'all', date_bin('15 minutes', now(), 'epoch'), $2)`,
      [id, PASSWORD_ATTEMPTS.perLink]
    )
    expect(await service.checkPassword(id, "secret", "new")).toBe("limited")
  })

  it("does not merge a restricted link into another one", async () => {
    await create("locked", { password: "secret" })
    await expect(create("public", {}, ["locked"])).rejects.toThrow(/own expiry/)
    expect(
      (await service.resolveClickTarget("locked"))?.access?.protected
    ).toBe(true)
  })
})
