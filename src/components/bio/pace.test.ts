import { afterEach, beforeEach, expect, it, vi } from "vitest"

let frameMs = 16
let visible = "visible"
let page: HTMLElement
let doc: EventTarget

const newPage = () =>
  ({ dataset: { motion: "true" } as DOMStringMap }) as HTMLElement
const load = () => import("./pace")

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  frameMs = 16
  visible = "visible"
  page = newPage()
  doc = Object.defineProperties(new EventTarget(), {
    readyState: { value: "complete" },
    visibilityState: { get: () => visible },
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("removeEventListener", vi.fn())
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) =>
    setTimeout(() => run(performance.now()), frameMs)
  )
  vi.stubGlobal("cancelAnimationFrame", clearTimeout)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("leaves a page that runs well alone, and stops measuring", async () => {
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  vi.advanceTimersByTime(10_000)
  expect(page.dataset).toEqual({ motion: "true" })
  expect(vi.getTimerCount()).toBe(0)
})

it("accepts the 30 frames a second of a phone that saves battery", async () => {
  frameMs = 33
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  vi.advanceTimersByTime(10_000)
  expect(page.dataset.pace).toBeUndefined()
})

it("keeps the motion of the cards when a lighter page is enough", async () => {
  frameMs = 60
  const { watchPace } = await load()
  const onStill = vi.fn()
  watchPace(page, onStill)
  vi.advanceTimersByTime(4000)
  expect(page.dataset).toEqual({ motion: "true", pace: "light" })
  frameMs = 16
  vi.advanceTimersByTime(10_000)
  expect(page.dataset.motion).toBe("true")
  expect(onStill).not.toHaveBeenCalled()
})

it("stops all motion if it is still slow, also on the next page", async () => {
  frameMs = 60
  const { applyPace, watchPace } = await load()
  const onStill = vi.fn()
  watchPace(page, onStill)
  vi.advanceTimersByTime(6500)
  // The background waits for its turn: the blur is what costs most.
  expect(page.dataset).toEqual({ motion: "true", pace: "lighter" })
  vi.advanceTimersByTime(4000)
  expect(page.dataset).toEqual({ motion: "false", pace: "lighter" })
  expect(onStill).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  const next = newPage()
  applyPace(next)
  expect(next.dataset).toEqual({ motion: "false", pace: "lighter" })
})

it("takes two steps at once on a device that barely moves", async () => {
  frameMs = 150
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  vi.advanceTimersByTime(4500)
  expect(page.dataset).toEqual({ motion: "true", pace: "lighter" })
})

it("does not take one slow second for a slow device", async () => {
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  frameMs = 60
  vi.advanceTimersByTime(2600)
  frameMs = 16
  vi.advanceTimersByTime(10_000)
  expect(page.dataset.pace).toBeUndefined()
})

it("does not measure while the page is hidden", async () => {
  frameMs = 60
  visible = "hidden"
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  vi.advanceTimersByTime(10_000)
  expect(page.dataset.pace).toBeUndefined()
  visible = "visible"
  doc.dispatchEvent(new Event("visibilitychange"))
  vi.advanceTimersByTime(4000)
  expect(page.dataset.pace).toBe("light")
})

it("does not add up slow seconds from before and after a break", async () => {
  frameMs = 60
  const { watchPace } = await load()
  watchPace(page, vi.fn())
  vi.advanceTimersByTime(2600)
  visible = "hidden"
  doc.dispatchEvent(new Event("visibilitychange"))
  visible = "visible"
  doc.dispatchEvent(new Event("visibilitychange"))
  vi.advanceTimersByTime(2600)
  expect(page.dataset.pace).toBeUndefined()
})
