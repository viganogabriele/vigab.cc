import { expect, it } from "vitest"
import { lean } from "./tilt"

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
