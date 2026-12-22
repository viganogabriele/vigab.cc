import type { BioStyle } from "@/lib/validations"

type Background = BioStyle["background"]

const channels = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))

export const fade = (hex: string, alpha: number) =>
  `rgba(${channels(hex).join(",")},${alpha})`

/** The same color with another hue, or lighter. The renderer knows no OKLCH. */
export function shift(hex: string, degrees: number, lighter = 0) {
  const [r, g, b] = channels(hex).map((value) => value / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const chroma = max - min
  const light = (max + min) / 2
  const hue =
    chroma === 0
      ? 0
      : max === r
        ? ((g - b) / chroma) % 6
        : max === g
          ? (b - r) / chroma + 2
          : (r - g) / chroma + 4
  const saturation = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * light - 1))
  const l = Math.min(1, Math.max(0, light + lighter))
  const h = (hue * 60 + degrees + 720) % 360
  const a = saturation * Math.min(l, 1 - l)
  return `#${[0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12
      const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
      return Math.round(value * 255)
        .toString(16)
        .padStart(2, "0")
    })
    .join("")}`
}

const blob = (at: string, size: string, color: string, alpha: number) =>
  `radial-gradient(${size} at ${at}, ${fade(color, alpha)}, ${fade(color, 0)})`

/** Background layers in the spirit of the page, kept away from the words. */
export function imageBackground(
  background: Background,
  accent: string,
  text: string
): React.CSSProperties {
  const lines = (color: string) =>
    `linear-gradient(${color} 2px, transparent 2px), linear-gradient(90deg, ${color} 2px, transparent 2px)`
  switch (background) {
    case "coil":
    case "cubes":
    case "records":
    case "glow":
      return { backgroundImage: blob("100% 0%", "800px 600px", accent, 0.28) }
    case "aurora":
    case "mesh":
    case "photo":
    case "orbs": {
      const turn = background === "orbs" ? -24 : 65
      return {
        backgroundImage: [
          blob("100% 0%", "760px 560px", accent, 0.6),
          blob("92% 100%", "640px 460px", shift(accent, turn), 0.5),
          blob("0% 100%", "520px 260px", shift(accent, -turn / 2), 0.3),
        ].join(", "),
      }
    }
    case "horizon":
      return {
        backgroundImage: blob(
          "80% 100%",
          "900px 420px",
          shift(accent, -30),
          0.55
        ),
      }
    case "blueprint":
      return {
        backgroundImage: `${blob("50% 0%", "1000px 420px", accent, 0.22)}, ${lines(fade(text, 0.05))}`,
        backgroundSize: "1200px 630px, 64px 64px, 64px 64px",
      }
    case "tunnel":
    case "orbit":
      return { backgroundImage: blob("88% 40%", "700px 560px", accent, 0.3) }
    case "stars":
      return { backgroundImage: blob("100% 0%", "760px 520px", accent, 0.32) }
    case "dots":
      return {
        backgroundImage: `radial-gradient(circle at 14px 14px, ${fade(text, 0.16)} 2px, transparent 2px)`,
        backgroundSize: "28px 28px",
      }
    case "grid":
      return {
        backgroundImage: lines(fade(accent, 0.14)),
        backgroundSize: "60px 60px",
      }
    default:
      return {}
  }
}

const ball = (
  size: number,
  color: string,
  place: React.CSSProperties
): React.CSSProperties => ({
  position: "absolute",
  width: size,
  height: size,
  borderRadius: size,
  backgroundImage: `radial-gradient(circle at 34% 24%, ${shift(color, 0, 0.16)}, ${shift(color, 0, -0.12)})`,
  ...place,
})

const spheres = (accent: string) => [
  ball(420, shift(accent, 80), { top: -170, right: -70 }),
  ball(250, shift(accent, -140), { bottom: -70, right: 330 }),
  ball(190, accent, { bottom: 10, right: -50 }),
]

/** The wheel of the page, seen flat: far plates first, then the near ones. */
const plates = (base: string) =>
  Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6 + 0.2)
    .sort((a, b) => Math.cos(a) - Math.cos(b))
    .map((angle): React.CSSProperties => {
      const near = Math.cos(angle)
      const width = 24 + 92 * Math.abs(near)
      const x = Math.sin(angle) * 225
      return {
        position: "absolute",
        left: 970 + x - width / 2,
        top: 230 + near * 120 - x * 0.27,
        width,
        height: 170 + near * 16,
        borderRadius: 26,
        transform: `rotate(${-15 + Math.sin(angle) * near * 10}deg)`,
        background: shift(base, 0, near > 0 ? 0.09 : -0.08),
      }
    })

/** The solid shapes of the page, around the photo. */
export function ImageScene({
  background,
  accent,
  base,
}: {
  background: Background
  accent: string
  base: string
}) {
  const shapes: React.CSSProperties[] = []
  if (background === "spheres") shapes.push(...spheres(accent))
  if (background === "ring") shapes.push(...plates(base))
  if (background === "corona") {
    shapes.push({
      ...ball(420, base, { left: 750, top: 60 }),
      border: `5px solid ${accent}`,
      boxShadow: `0 0 90px ${accent}`,
    })
  }
  if (background === "waves") {
    for (let i = 0; i < 5; i++)
      shapes.push({
        position: "absolute",
        left: 180 + i * 80,
        top: 400 + i * 38,
        width: 1500,
        height: 660,
        borderRadius: "50%",
        background: fade(shift(accent, i * 8), 0.32),
        transform: "rotate(-16deg)",
      })
  }
  if (background === "equalizer") {
    for (let i = 0; i < 12; i++) {
      const height = 30 * (((i * 7) % 11) + 4)
      shapes.push({
        position: "absolute",
        left: 680 + i * 44,
        top: 630 - height,
        width: 28,
        height,
        borderRadius: 14,
        background: fade(shift(accent, i * 6), 0.55),
      })
    }
  }
  if (background === "tunnel") {
    for (let i = 0; i < 9; i++) {
      const size = 90 + i * i * 11
      shapes.push({
        position: "absolute",
        left: 960 - size / 2,
        top: 290 - size / 2,
        width: size,
        height: size,
        borderRadius: size * 0.22,
        border: `3px solid ${fade(shift(accent, i * 16), 0.6 - i * 0.04)}`,
        transform: `rotate(${i * 8}deg)`,
      })
    }
  }
  if (background === "orbit") {
    shapes.push({
      ...ball(230, accent, { left: 845, top: 175 }),
      boxShadow: `0 0 80px ${fade(accent, 0.7)}`,
    })
    for (let ring = 0; ring < 3; ring++) {
      const width = 380 + ring * 160
      const height = width * 0.3
      shapes.push({
        position: "absolute",
        left: 960 - width / 2,
        top: 290 - height / 2,
        width,
        height,
        borderRadius: "50%",
        border: `2px solid ${fade(accent, 0.55)}`,
        transform: `rotate(${-18 + ring * 5}deg)`,
      })
    }
  }
  if (background === "stars") {
    // Scattered by multiples that never line up, so every drawing is the same.
    for (let i = 1; i <= 90; i++) {
      const size = 2 + (i % 4)
      shapes.push({
        position: "absolute",
        left: (i * 389) % 1200,
        top: (i * 227) % 610,
        width: size,
        height: size,
        borderRadius: size,
        background: fade(
          i % 3 ? accent : shift(accent, 60),
          0.35 + (i % 5) * 0.12
        ),
      })
    }
  }
  if (background === "coil") {
    for (let i = 0; i < 12; i++)
      shapes.push({
        position: "absolute",
        left: 600 + i * 39,
        top: 300 - i * 26,
        width: 250,
        height: 350,
        borderRadius: 70,
        border: `4px solid ${fade(shift(accent, i * 5), 0.65)}`,
        transform: `rotate(${i * 13}deg)`,
      })
  }
  if (background === "records") {
    for (const size of [
      610, 570, 530, 490, 450, 410, 370, 330, 290, 250, 170, 20,
    ])
      shapes.push({
        position: "absolute",
        left: 1040 - size / 2,
        top: 200 - size / 2,
        width: size,
        height: size,
        borderRadius: size,
        background: size === 170 ? accent : size === 20 ? base : "#18161b",
        border: "2px solid #49444a",
      })
  }
  if (background === "cubes") {
    for (const [x, y, size] of [
      [985, 40, 164],
      [770, 430, 94],
    ]) {
      for (const [index, angle] of [0, 120, 240].entries()) {
        const rad = (angle * Math.PI) / 180
        shapes.push({
          position: "absolute",
          left: x - size / 2 + (Math.sin(rad) * size) / 2,
          top: y - (Math.cos(rad) * size) / 2 + size / 2,
          width: size,
          height: size,
          border: "2px solid white",
          backgroundImage: `linear-gradient(135deg, ${shift(accent, 78)}, ${accent})`,
          opacity: 0.45 + index * 0.2,
          transform: `rotate(${angle + 45}deg) skew(15deg,15deg)`,
        })
      }
    }
  }
  return (
    <div
      style={{
        display: "flex",
        position: "absolute",
        top: 0,
        left: 0,
        width: 1200,
        height: 630,
      }}
    >
      {shapes.map((style) => (
        <div key={`${style.width} ${style.left}`} style={style} />
      ))}
    </div>
  )
}
