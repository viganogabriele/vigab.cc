import { expect, it, vi } from "vitest"
import { lean, startTilt } from "./tilt"

const box = { left: 100, top: 100, width: 200, height: 200 }

it("lies flat under a pointer at its center", () => {
  const { x, y } = lean({ x: 200, y: 200 }, box)
  expect(Math.abs(x)).toBe(0)
  expect(y).toBe(0)
})

it("leans towards the pointer, the same on both sides", () => {
  expect(lean({ x: 300, y: 100 }, box)).toEqual({ x: 7, y: 7 })
  expect(lean({ x: 100, y: 300 }, box)).toEqual({ x: -7, y: -7 })
})

it("never leans more than at the edge, and less on wide cards", () => {
  expect(lean({ x: 9999, y: 200 }, box).y).toBe(7)
  expect(lean({ x: 9999, y: 200 }, { ...box, width: 1040 }).y).toBe(1.75)
  expect(lean({ x: 5, y: 5 }, { left: 0, top: 0, width: 0, height: 0 }).y).toBe(
    0
  )
})

it("cancels a queued frame on leave and accepts the next move", () => {
  const page = Object.assign(new EventTarget(), { dataset: {} })
  const cancel = vi.fn()
  const schedule = vi.fn(() => 42)
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), { matches: query.includes("hover") })
  )
  vi.stubGlobal("requestAnimationFrame", schedule)
  vi.stubGlobal("cancelAnimationFrame", cancel)
  vi.stubGlobal("addEventListener", vi.fn())
  vi.stubGlobal("removeEventListener", vi.fn())
  try {
    const stop = startTilt(page as HTMLElement)
    page.dispatchEvent(new Event("pointermove"))
    page.dispatchEvent(new Event("pointerleave"))
    expect(cancel).toHaveBeenCalledWith(42)
    page.dispatchEvent(new Event("pointermove"))
    expect(schedule).toHaveBeenCalledTimes(2)
    stop()
  } finally {
    vi.unstubAllGlobals()
  }
})
