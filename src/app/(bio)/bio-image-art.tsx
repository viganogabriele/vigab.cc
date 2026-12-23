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
    case "meteors":
    case "crystals":
      return { backgroundImage: blob("100% 0%", "760px 520px", accent, 0.32) }
    case "lava":
      return { backgroundImage: blob("80% 100%", "760px 520px", accent, 0.35) }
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

/** `part` of one color laid over another. */
export const mix = (hex: string, over: string, part: number) =>
  `#${channels(hex)
    .map((value, i) =>
      Math.round(value * part + channels(over)[i] * (1 - part))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`

const isDark = (hex: string) => {
  const [r, g, b] = channels(hex)
  return r * 0.299 + g * 0.587 + b * 0.114 < 128
}

/** Words end here at the latest, so solid shapes start after it. */
export const WORDS_END = 756

const RING = { x: 990, y: 300, radius: 235, width: 92, height: 124, corner: 22 }
const TILT = (-42 * Math.PI) / 180
const ROLL = (-62 * Math.PI) / 180

/** A point of a plate, turned like the wheel of the page and seen from near. */
function project(angle: number, along: number, across: number) {
  const x = Math.sin(angle) * RING.radius + Math.cos(angle) * along
  const depth = Math.cos(angle) * RING.radius - Math.sin(angle) * along
  const y = across * Math.cos(TILT) - depth * Math.sin(TILT)
  const z = across * Math.sin(TILT) + depth * Math.cos(TILT)
  const near = 1400 / (1400 - z)
  return {
    x: RING.x + (x * Math.cos(ROLL) - y * Math.sin(ROLL)) * near,
    y: RING.y + (x * Math.sin(ROLL) + y * Math.cos(ROLL)) * near,
  }
}

/** The wheel of plates of the page, far ones first, none seen edge-on. */
export const ringPlates = () =>
  Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6)
    .sort((a, b) => Math.cos(a) - Math.cos(b))
    .map((angle) => {
      const { width, height, corner } = RING
      const points = [0, 1, 2, 3].flatMap((side) =>
        Array.from({ length: 7 }, (_, step) => {
          const turn = ((side + step / 6) * Math.PI) / 2
          const right = side === 0 || side === 3 ? 1 : -1
          const down = side < 2 ? 1 : -1
          return project(
            angle,
            right * (width / 2 - corner) + Math.cos(turn) * corner,
            down * (height / 2 - corner) + Math.sin(turn) * corner
          )
        })
      )
      return { points, near: (Math.cos(angle) + 1) / 2 }
    })

function Ring({ accent, base }: { accent: string; base: string }) {
  // Like on the page, dark plates need some of the accent to be seen at all.
  const dark = isDark(base)
  const core = dark ? mix(accent, base, 0.34) : base
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: rendered to a PNG
    <svg width={1200} height={630} viewBox="0 0 1200 630">
      {ringPlates().map(({ points, near }) => (
        <polygon
          key={`${points[0].x} ${points[0].y}`}
          points={points
            .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
            .join(" ")}
          fill={shift(core, 0, (dark ? -0.04 : -0.09) + near * 0.15)}
        />
      ))}
    </svg>
  )
}

/** Where the gems float: the middle of each, and half of its width. */
const GEMS = [
  [1040, 190, 120],
  [850, 500, 70],
  [1130, 500, 48],
] as const

/** Each gem seen from the front: two faces above its waist, two below. */
function Gems({ accent }: { accent: string }) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: rendered to a PNG
    <svg width={1200} height={630} viewBox="0 0 1200 630">
      {GEMS.flatMap(([x, y, half]) => {
        const tall = half * 1.4
        // The edge in front is nearer to one side, and lower than the waist.
        const front = `${x + half * 0.2},${y + half * 0.18}`
        return [
          [-1, -1, 0.2, 0],
          [1, -1, 0.06, 24],
          [-1, 1, -0.06, 30],
          [1, 1, -0.2, -20],
        ].map(([side, way, light, turn]) => (
          <polygon
            key={`${x} ${side} ${way}`}
            points={`${x},${y + way * tall} ${x + side * half},${y} ${front}`}
            fill={shift(accent, turn, light)}
            opacity={0.9}
          />
        ))
      })}
    </svg>
  )
}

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
  if (background === "meteors") {
    for (let i = 0; i < 9; i++) {
      const length = 150 + ((i * 53) % 140)
      shapes.push({
        position: "absolute",
        left: 560 + ((i * 197) % 560),
        top: 20 + ((i * 131) % 520),
        width: length,
        height: 4,
        borderRadius: 4,
        backgroundImage: `linear-gradient(90deg, ${fade(accent, 0.9)}, ${fade(shift(accent, 50), 0)})`,
        transform: "rotate(-36deg)",
      })
    }
  }
  if (background === "lava") {
    for (const [left, top, size, turn] of [
      [820, 350, 360, 0],
      [1010, 60, 210, 24],
      [760, 90, 130, -20],
      [1080, 330, 150, 40],
    ])
      shapes.push(ball(size, shift(accent, turn), { left, top }))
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
      {background === "ring" && <Ring accent={accent} base={base} />}
      {background === "crystals" && <Gems accent={accent} />}
      {shapes.map((style) => (
        <div key={`${style.width} ${style.left}`} style={style} />
      ))}
    </div>
  )
}
