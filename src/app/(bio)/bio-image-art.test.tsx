import { ImageResponse } from "next/og"
import { expect, it } from "vitest"
import { bioStyleSchema } from "@/lib/validations"
import {
  fade,
  ImageScene,
  imageBackground,
  mix,
  ringPlates,
  shift,
  WORDS_END,
} from "./bio-image-art"

it("turns a color around the wheel and back", () => {
  expect(shift("#ff0000", 120)).toBe("#00ff00")
  expect(shift("#ff0000", -120)).toBe("#0000ff")
  expect(shift("#1a66d6", 360)).toBe("#1a66d6")
})

it("keeps greys grey and stays within white and black", () => {
  expect(shift("#808080", 90)).toBe("#808080")
  expect(shift("#ffffff", 0, 0.5)).toBe("#ffffff")
  expect(shift("#101010", 0, -0.5)).toBe("#000000")
})

it("writes colors the image renderer understands", () => {
  expect(fade("#ff8000", 0.5)).toBe("rgba(255,128,0,0.5)")
})

it("lays one color over another", () => {
  expect(mix("#ffffff", "#000000", 0.4)).toBe("#666666")
  expect(mix("#7aa2ff", "#0b0f1f", 0)).toBe("#0b0f1f")
})

it("keeps the ring away from the words", () => {
  const points = ringPlates().flatMap((plate) => plate.points)
  expect(Math.min(...points.map(({ x }) => x))).toBeGreaterThan(WORDS_END)
})

it("shows no plate of the ring edge-on", () => {
  for (const { points } of ringPlates()) {
    const doubled = points.reduce((sum, { x, y }, i) => {
      const next = points[(i + 1) % points.length]
      return sum + x * next.y - next.x * y
    }, 0)
    expect(Math.abs(doubled) / 2).toBeGreaterThan(1500)
  }
})

const backgrounds = bioStyleSchema.shape.background.removeDefault().options
it.each(backgrounds)("draws the %s background", async (background) => {
  const image = new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        ...imageBackground(background, "#1a66d6", "#101010"),
      }}
    >
      <ImageScene background={background} accent="#1a66d6" base="#eff4f9" />
    </div>,
    { width: 1200, height: 630 }
  )
  expect((await image.arrayBuffer()).byteLength).toBeGreaterThan(1000)
})
