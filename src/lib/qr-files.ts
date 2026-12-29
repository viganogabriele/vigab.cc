import logo from "@/assets/logo.png"
import { type PdfPage, picturesToPdf } from "./pdf"
import type { QrStyle } from "./qr-config"
import { type QrRender, renderQr } from "./qr-render"

/** Everything here needs a browser: pictures are drawn on a canvas. */

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error("The picture could not be loaded."))
    image.src = src
  })

const logos = new Map<string, Promise<string>>()

/** The logo as a data URL, because files must work without this site. */
export function logoData(name: string): Promise<string> {
  let data = logos.get(name)
  if (!data) {
    data = drawLogo(name)
    data.catch(() => logos.delete(name))
    logos.set(name, data)
  }
  return data
}

async function drawLogo(name: string): Promise<string> {
  const site = name === "site"
  const image = await loadImage(site ? logo.src : name)
  const scale = 320 / Math.max(image.width, image.height)
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  // The file of the site has a wide margin around the mark.
  const zoom = site ? 1.4 : 1
  const [w, h] = [canvas.width * zoom, canvas.height * zoom]
  canvas
    .getContext("2d")
    ?.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas.toDataURL("image/png")
}

export async function composeQr(
  data: string,
  style: QrStyle,
  label?: string
): Promise<QrRender> {
  return renderQr(data, style, {
    logo: style.logo ? await logoData(style.logo) : null,
    label,
  })
}

export const svgSource = (svg: string) =>
  `data:image/svg+xml,${encodeURIComponent(svg)}`

async function paint(
  { svg, width, height }: QrRender,
  target: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  cache?: Map<string, Promise<HTMLImageElement>>
) {
  const h = (w * height) / width
  const rw = Math.round(w)
  const rh = Math.round(h)
  const key = `${rw}x${rh}:${svg}`
  let imagePromise = cache?.get(key)
  if (!imagePromise) {
    // Firefox and Safari take the size of the picture from the file itself.
    const sized = svg.replace(
      / width="[^"]*" height="[^"]*"/,
      ` width="${rw}" height="${rh}"`
    )
    imagePromise = loadImage(svgSource(sized))
    cache?.set(key, imagePromise)
  }
  target.drawImage(await imagePromise, x, y, w, h)
}

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(Error("The picture is too large.")),
      type,
      0.95
    )
  )

function newCanvas(width: number, height: number, white: boolean) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const context = canvas.getContext("2d") as CanvasRenderingContext2D
  if (white) {
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  return { canvas, context }
}

export async function qrPng(render: QrRender, width = 2048): Promise<Blob> {
  const { canvas, context } = newCanvas(
    width,
    (width * render.height) / render.width,
    false
  )
  await paint(render, context, 0, 0, width)
  return toBlob(canvas, "image/png")
}

const pdfBlob = (pages: PdfPage[]) =>
  new Blob([picturesToPdf(pages) as BlobPart], { type: "application/pdf" })
const jpeg = async (canvas: HTMLCanvasElement) =>
  new Uint8Array(await (await toBlob(canvas, "image/jpeg")).arrayBuffer())

/** Pixels in a millimeter at the resolution that printers ask for. */
const DOTS = 300 / 25.4
/** Stay under WebKit/iOS Safari's 16.7 MP canvas area limit. */
const MAX_CANVAS_PIXELS = 16_000_000

/** One code on a page of its size, in millimeters. */
export async function qrPdf(render: QrRender, width: number): Promise<Blob> {
  const height = (width * render.height) / render.width
  let pixelWidth = width * DOTS * 2
  let pixelHeight = height * DOTS * 2
  if (pixelWidth * pixelHeight > MAX_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_CANVAS_PIXELS / (pixelWidth * pixelHeight))
    pixelWidth *= scale
    pixelHeight *= scale
  }
  const { canvas, context } = newCanvas(pixelWidth, pixelHeight, true)
  await paint(render, context, 0, 0, canvas.width)
  return pdfBlob([
    {
      jpeg: await jpeg(canvas),
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      width,
      height,
    },
  ])
}

export interface SheetLabel {
  render: QrRender
  /** Written under the code. */
  text?: string
}

/** A4 pages full of labels to cut out. */
export async function labelSheet(
  labels: SheetLabel[],
  {
    columns,
    rows,
    cutLines,
  }: { columns: number; rows: number; cutLines: boolean }
): Promise<Blob> {
  if (!labels.length) throw Error("Nothing to put on the sheet.")
  const [width, height, margin] = [210, 297, 8]
  const cellWidth = ((width - 2 * margin) / columns) * DOTS
  const cellHeight = ((height - 2 * margin) / rows) * DOTS
  const pages: PdfPage[] = []
  const imageCache = new Map<string, Promise<HTMLImageElement>>()
  for (let from = 0; from < labels.length; from += columns * rows) {
    const { canvas, context } = newCanvas(width * DOTS, height * DOTS, true)
    context.textAlign = "center"
    context.textBaseline = "middle"
    for (const [index, { render, text }] of labels
      .slice(from, from + columns * rows)
      .entries()) {
      const left = margin * DOTS + (index % columns) * cellWidth
      const top = margin * DOTS + Math.floor(index / columns) * cellHeight
      const size = Math.min(cellWidth, cellHeight)
      const pad = size * 0.06
      const foot = text ? size * 0.09 : 0
      const room = cellHeight - 2 * pad - foot
      const w = Math.min(
        cellWidth - 2 * pad,
        (room * render.width) / render.height
      )
      const h = (w * render.height) / render.width
      const y = top + pad + (room - h) / 2
      await paint(render, context, left + (cellWidth - w) / 2, y, w, imageCache)
      if (text) {
        context.fillStyle = "#111318"
        context.font = `600 ${Math.round(foot * 0.62)}px Inter, system-ui, sans-serif`
        context.fillText(
          text,
          left + cellWidth / 2,
          y + h + foot * 0.6,
          cellWidth - 2 * pad
        )
      }
    }
    if (cutLines) {
      context.strokeStyle = "#b8bcc4"
      context.lineWidth = 2
      context.setLineDash([14, 12])
      context.beginPath()
      for (let column = 0; column <= columns; column++) {
        const x = margin * DOTS + column * cellWidth
        context.moveTo(x, margin * DOTS)
        context.lineTo(x, canvas.height - margin * DOTS)
      }
      for (let row = 0; row <= rows; row++) {
        const y = margin * DOTS + row * cellHeight
        context.moveTo(margin * DOTS, y)
        context.lineTo(canvas.width - margin * DOTS, y)
      }
      context.stroke()
    }
    pages.push({
      jpeg: await jpeg(canvas),
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      width,
      height,
    })
  }
  return pdfBlob(pages)
}

export function saveFile(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob)
  Object.assign(document.createElement("a"), { href, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(href), 10_000)
}
