import qrcode from "qrcode-generator"
import { inkOn } from "./colors"
import type { QrStyle } from "./qr-config"

/** Side of one module, in the units of the drawing. */
const M = 10
/** Light border that scanners need around the code, in modules. */
const QUIET = 4

type Corners = readonly [tl: number, tr: number, br: number, bl: number]

const n = (value: number) => Number(value.toFixed(2)).toString()

/** A rectangle with its own radius for each corner. */
function box(x: number, y: number, w: number, h: number, r: Corners): string {
  const [tl, tr, br, bl] = r
  const arc = (radius: number, dx: number, dy: number) =>
    radius ? `a${n(radius)} ${n(radius)} 0 0 1 ${n(dx)} ${n(dy)}` : ""
  return [
    `M${n(x + tl)} ${n(y)}`,
    `h${n(w - tl - tr)}`,
    arc(tr, tr, tr),
    `v${n(h - tr - br)}`,
    arc(br, -br, br),
    `h${n(-(w - br - bl))}`,
    arc(bl, -bl, -bl),
    `v${n(-(h - bl - tl))}`,
    arc(tl, tl, -tl),
    "z",
  ].join("")
}
const all = (radius: number): Corners => [radius, radius, radius, radius]

const escapeXml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] as string
  )

const utf8Encoder = new TextEncoder()

/** The dark modules of a text, with the correction a logo needs. */
export function qrMatrix(data: string, withLogo: boolean): boolean[][] {
  const qr = qrcode(0, withLogo ? "H" : "M")
  // The library takes one character for each byte. Build in a loop rather than
  // spreading into String.fromCharCode so large inputs never overflow the stack.
  const bytes = utf8Encoder.encode(data)
  let binary = ""
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  qr.addData(binary, "Byte")
  try {
    qr.make()
  } catch {
    throw new Error("Too much text for a QR code. Shorten it to fit.")
  }
  const size = qr.getModuleCount()
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => qr.isDark(row, column))
  )
}

/** Whether the text fits inside a version-40 QR code at this correction level. */
export function canEncodeQr(data: string, withLogo: boolean): boolean {
  if (utf8Encoder.encode(data).length <= 1273) return true
  try {
    qrMatrix(data, withLogo)
    return true
  } catch {
    return false
  }
}

/** Shapes of the modules, as one path. */
function modulesPath(
  size: number,
  dark: (row: number, column: number) => boolean,
  shape: QrStyle["dots"]
): string {
  const parts: string[] = []
  const half = M / 2
  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const x = column * M
      const y = row * M
      const [up, right, down, left] = [
        dark(row - 1, column),
        dark(row, column + 1),
        dark(row + 1, column),
        dark(row, column - 1),
      ]
      if (!dark(row, column)) {
        // Fill the inner corners, so shapes that touch flow into each other.
        if (shape === "fluid") {
          const r = half * 0.9
          const fill = (cx: number, cy: number, sx: number, sy: number) =>
            parts.push(
              `M${n(cx)} ${n(cy)}h${n(sx * r)}a${n(r)} ${n(r)} 0 0 ${sx * sy > 0 ? 0 : 1} ${n(-sx * r)} ${n(sy * r)}z`
            )
          if (up && left && dark(row - 1, column - 1)) fill(x, y, 1, 1)
          if (up && right && dark(row - 1, column + 1)) fill(x + M, y, -1, 1)
          if (down && right && dark(row + 1, column + 1))
            fill(x + M, y + M, -1, -1)
          if (down && left && dark(row + 1, column - 1)) fill(x, y + M, 1, -1)
        }
        continue
      }
      switch (shape) {
        case "dots":
          parts.push(
            `M${n(x + 0.4)} ${n(y + half)}a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0 -9.2 0z`
          )
          break
        case "diamond":
          parts.push(`M${n(x + half)} ${n(y - 1)}l6 6l-6 6l-6 -6z`)
          break
        case "bars":
        case "lines": {
          const vertical = shape === "bars"
          // One shape for each run, drawn where it starts.
          if (vertical ? up : left) break
          let length = 1
          while (
            vertical ? dark(row + length, column) : dark(row, column + length)
          )
            length++
          const long = length * M - 1.4
          parts.push(
            vertical
              ? box(x + 1, y + 0.7, M - 2, long, all(4))
              : box(x + 0.7, y + 1, long, M - 2, all(4))
          )
          break
        }
        case "square": {
          if (left) break
          let length = 1
          while (dark(row, column + length)) length++
          // A hair taller, or viewers show thin lines between the rows.
          parts.push(
            `M${n(x)} ${n(y)}h${length * M}v${n(M + 0.15)}h${-length * M}z`
          )
          break
        }
        default: {
          const r = half
          const corners: Corners =
            shape === "classy"
              ? [up || left ? 0 : r, 0, down || right ? 0 : r, 0]
              : [
                  up || left ? 0 : r,
                  up || right ? 0 : r,
                  down || right ? 0 : r,
                  down || left ? 0 : r,
                ]
          parts.push(
            box(x, y, M + (right ? 0.15 : 0), M + (down ? 0.15 : 0), corners)
          )
        }
      }
    }
  return parts.join("")
}

/** Radii of a corner square of side `s`; `inner` names the corner to the center. */
function eyeCorners(shape: QrStyle["eyes"], s: number, inner: number): Corners {
  const radius = {
    square: 0,
    rounded: 0.3,
    circle: 0.5,
    leaf: 0.42,
    cushion: 0.18,
  }[shape]
  return [0, 1, 2, 3].map((corner) =>
    shape === "leaf" && corner === inner ? 0 : s * radius
  ) as unknown as Corners
}

/**
 * Inside a circle, sharp corners get so near the ring that scanners miss the
 * whole eye.
 */
export const pupilOf = ({ eyes, pupil }: QrStyle) =>
  eyes === "circle" && pupil === "square" ? "rounded" : pupil

function eyes(size: number, style: QrStyle): string {
  const spots = [
    [0, 0, 2],
    [size - 7, 0, 3],
    [0, size - 7, 1],
  ] as const
  return spots
    .map(([column, row, inner]) => {
      const x = column * M
      const y = row * M
      const outer = 7 * M
      const hole = 5 * M
      const ring = `<path fill-rule="evenodd" d="${box(x, y, outer, outer, eyeCorners(style.eyes, outer, inner))}${box(x + M, y + M, hole, hole, eyeCorners(style.eyes, hole, inner))}"/>`
      const [cx, cy] = [x + 3.5 * M, y + 3.5 * M]
      const side = 3 * M
      const center = pupilOf(style)
      const pupil =
        center === "diamond"
          ? `<path d="M${n(cx)} ${n(cy - 21)}l21 21l-21 21l-21 -21z"/>`
          : `<path d="${box(cx - side / 2, cy - side / 2, side, side, all({ square: 0, rounded: 8, circle: 15 }[center]))}"/>`
      return ring + pupil
    })
    .join("")
}

export interface QrRender {
  svg: string
  width: number
  height: number
}

/**
 * Draw a QR code as SVG. `logo` is the address of the picture in the middle:
 * a data URL when the file must work on its own. Drawings inside one document
 * need a different `scope` each: a copy that is hidden would otherwise take the
 * gradient away from the others.
 */
export function renderQr(
  data: string,
  style: QrStyle,
  {
    logo,
    label,
    scope = "",
  }: { logo?: string | null; label?: string; scope?: string } = {}
): QrRender {
  const matrix = qrMatrix(data, !!logo)
  const size = matrix.length
  const inEye = (row: number, column: number) =>
    (row < 7 && (column < 7 || column >= size - 7)) ||
    (row >= size - 7 && column < 7)

  // An odd side keeps the logo in the exact middle.
  const cleared = logo ? Math.floor((size * 0.24) / 2) * 2 + 1 : 0
  const start = (size - cleared) / 2
  const underLogo = (row: number, column: number) => {
    if (!cleared) return false
    if (style.logo_shape === "circle")
      return (
        Math.hypot(row - (size - 1) / 2, column - (size - 1) / 2) <
        cleared / 2 + 0.3
      )
    return (
      row >= start &&
      row < start + cleared &&
      column >= start &&
      column < start + cleared
    )
  }
  const dark = (row: number, column: number) =>
    !!matrix[row]?.[column] && !inEye(row, column) && !underLogo(row, column)

  const side = size * M
  const full = side + 2 * QUIET * M
  // Different codes on one page must not share the ids of their gradients.
  let hash = 7
  for (const char of `${data}${JSON.stringify(style)}${scope}`)
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const id = `qr${hash.toString(36)}`

  const paint = style.color_2 ? `url(#${id})` : style.color
  const stops = `<stop stop-color="${style.color}"/><stop offset="1" stop-color="${style.color_2}"/>`
  const gradient = !style.color_2
    ? ""
    : style.gradient === "radial"
      ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${side / 2}" cy="${side / 2}" r="${n(side * 0.68)}">${stops}</radialGradient>`
      : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${style.gradient === "down" ? 0 : side}" y2="${side}">${stops}</linearGradient>`

  const logoSide = (cleared - 1) * M
  const logoAt = (side - logoSide) / 2
  const picture = logo
    ? `<clipPath id="${id}l"><path d="${box(logoAt, logoAt, logoSide, logoSide, all(style.logo_shape === "circle" ? logoSide / 2 : logoSide * 0.16))}"/></clipPath><image href="${escapeXml(logo)}" x="${n(logoAt)}" y="${n(logoAt)}" width="${n(logoSide)}" height="${n(logoSide)}" preserveAspectRatio="xMidYMid ${style.logo_shape === "circle" ? "slice" : "meet"}" clip-path="url(#${id}l)"/>`
    : ""
  const code = `<g transform="translate(${QUIET * M} ${QUIET * M})"><g fill="${paint}"><path d="${modulesPath(size, dark, style.dots)}"/></g><g fill="${style.eye_color ?? paint}">${eyes(size, style)}</g>${picture}</g>`

  const framed = frame(code, full, style)
  return {
    width: framed.width,
    height: framed.height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(framed.width)} ${n(framed.height)}" width="${n(framed.width)}" height="${n(framed.height)}"${label ? ` role="img" aria-label="${escapeXml(label)}"` : ""}>${gradient ? `<defs>${gradient}</defs>` : ""}${framed.body}</svg>`,
  }
}

/** The plate behind the code, and the drawing around it. */
function frame(code: string, full: number, style: QrStyle) {
  const color = style.frame_color ?? style.color
  const caption = style.caption.trim()
  const plate = (x: number, y: number, radius: number, fallback?: string) => {
    const fill = style.background ?? fallback
    return fill
      ? `<path fill="${fill}" d="${box(x, y, full, full, all(radius))}"/>`
      : ""
  }
  const at = (x: number, y: number) =>
    `<g transform="translate(${n(x)} ${n(y)})">${code}</g>`
  /** Text as large as fits into `width`, centered on a point. */
  const text = (
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string
  ) => {
    const fit = Math.min(height, width / (0.62 * Math.max(caption.length, 1)))
    return `<text x="${n(x)}" y="${n(y)}" font-family="Inter, ui-sans-serif, system-ui, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="${n(fit)}" font-weight="700" text-anchor="middle" dominant-baseline="central" fill="${fill}">${escapeXml(caption)}</text>`
  }
  const u = full / 100
  const mid = full / 2

  switch (style.frame) {
    case "label": {
      const pad = 5 * u
      const foot = caption ? 20 * u : pad
      const width = full + 2 * pad
      const height = pad + full + foot
      return {
        width,
        height,
        body: `<path fill="${color}" d="${box(0, 0, width, height, all(9 * u))}"/>${plate(pad, pad, 5 * u, "#ffffff")}${at(pad, pad)}${caption ? text(width / 2, pad + full + foot / 2, full, 10 * u, inkOn(color)) : ""}`,
      }
    }
    case "pill": {
      const height = 17 * u
      return {
        width: full,
        height: caption ? full + 6 * u + height : full,
        body: `${plate(0, 0, 7 * u)}${at(0, 0)}${caption ? `<path fill="${color}" d="${box(0, full + 6 * u, full, height, all(height / 2))}"/>${text(mid, full + 6 * u + height / 2, full * 0.84, 9 * u, inkOn(color))}` : ""}`,
      }
    }
    case "bubble": {
      const height = 18 * u
      const top = caption ? height + 9 * u : 0
      return {
        width: full,
        height: top + full,
        body: `${caption ? `<path fill="${color}" d="${box(0, 0, full, height, all(6 * u))}M${n(mid - 6 * u)} ${n(height - 0.5)}h${n(12 * u)}l${n(-6 * u)} ${n(6.5 * u)}z"/>${text(mid, height / 2, full * 0.86, 9.5 * u, inkOn(color))}` : ""}${plate(0, top, 6 * u)}${at(0, top)}`,
      }
    }
    case "ticket": {
      const pad = 6 * u
      const foot = caption ? 24 * u : pad
      const width = full + 2 * pad
      const height = pad + full + foot
      const cut = pad + full + 2 * u
      const r = 4 * u
      const paper = style.background ?? "#ffffff"
      const edge = 1.2 * u
      const c = 6 * u
      const e = edge / 2
      return {
        width,
        height,
        body: `<path fill="${paper}" stroke="${color}" stroke-width="${n(edge)}" d="M${n(c)} ${n(e)}H${n(width - c)}A${n(c - e)} ${n(c - e)} 0 0 1 ${n(width - e)} ${n(c)}V${n(cut - r)}a${n(r)} ${n(r)} 0 0 0 0 ${n(2 * r)}V${n(height - c)}A${n(c - e)} ${n(c - e)} 0 0 1 ${n(width - c)} ${n(height - e)}H${n(c)}A${n(c - e)} ${n(c - e)} 0 0 1 ${n(e)} ${n(height - c)}V${n(cut + r)}a${n(r)} ${n(r)} 0 0 0 0 ${n(-2 * r)}V${n(c)}A${n(c - e)} ${n(c - e)} 0 0 1 ${n(c)} ${n(e)}z"/>${at(pad, pad)}${caption ? `<path stroke="${color}" stroke-width="${n(u * 0.8)}" stroke-dasharray="${n(2.4 * u)} ${n(2 * u)}" d="M${n(r + 2.5 * u)} ${n(cut)}H${n(width - r - 2.5 * u)}"/>${text(width / 2, cut + (height - cut) / 2, full * 0.9, 10 * u, color)}` : ""}`,
      }
    }
    case "phone": {
      const side = 6 * u
      const top = 16 * u
      const foot = caption ? 25 * u : 13 * u
      const width = full + 2 * side
      const height = top + full + foot
      return {
        width,
        height,
        body: `<path fill="${color}" d="${box(0, 0, width, height, all(14 * u))}"/><path fill="${style.background ?? "#ffffff"}" d="${box(3.4 * u, 3.4 * u, width - 6.8 * u, height - 6.8 * u, all(10.8 * u))}"/><path fill="${color}" d="${box(width / 2 - 12 * u, 6.6 * u, 24 * u, 6 * u, all(3 * u))}"/>${at(side, top)}${caption ? text(width / 2, top + full + 5.4 * u, full * 0.86, 9 * u, color) : ""}<path fill="${color}" d="${box(width / 2 - 13 * u, height - 8 * u, 26 * u, 1.7 * u, all(0.85 * u))}"/>`,
      }
    }
    case "corners": {
      const pad = 5 * u
      const arm = 20 * u
      const width = full + 2 * pad
      const edge = 2.6 * u
      const r = 8 * u
      const e = edge / 2
      const far = width - e
      const foot = caption ? 17 * u : 0
      return {
        width,
        height: width + foot,
        body: `${style.background ? `<path fill="${style.background}" d="${box(0, 0, width, width + foot, all(r))}"/>` : ""}${at(pad, pad)}<path fill="none" stroke="${color}" stroke-width="${n(edge)}" stroke-linecap="round" d="M${n(e)} ${n(arm)}V${n(r)}A${n(r - e)} ${n(r - e)} 0 0 1 ${n(r)} ${n(e)}H${n(arm)}M${n(width - arm)} ${n(e)}H${n(width - r)}A${n(r - e)} ${n(r - e)} 0 0 1 ${n(far)} ${n(r)}V${n(arm)}M${n(far)} ${n(width - arm)}V${n(width - r)}A${n(r - e)} ${n(r - e)} 0 0 1 ${n(width - r)} ${n(far)}H${n(width - arm)}M${n(arm)} ${n(far)}H${n(r)}A${n(r - e)} ${n(r - e)} 0 0 1 ${n(e)} ${n(width - r)}V${n(width - arm)}"/>${caption ? text(width / 2, width + foot * 0.4, full * 0.9, 10 * u, color) : ""}`,
      }
    }
    default:
      return {
        width: full,
        height: full,
        body: plate(0, 0, 0) + at(0, 0),
      }
  }
}
