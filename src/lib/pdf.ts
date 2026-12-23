/** Points of a millimeter: PDF measures in 1/72 of an inch. */
const POINTS = 72 / 25.4

export interface PdfPage {
  /** A JPEG that covers the whole page. */
  jpeg: Uint8Array
  pixelWidth: number
  pixelHeight: number
  /** Size on paper, in millimeters. */
  width: number
  height: number
}

/** A PDF with one picture on each page. Enough for codes and labels. */
export function picturesToPdf(pages: readonly PdfPage[]): Uint8Array {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const write = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part
    chunks.push(bytes)
    length += bytes.length
  }
  const object = (id: number, body: () => void) => {
    offsets[id] = length
    write(`${id} 0 obj\n`)
    body()
    write("\nendobj\n")
  }
  const point = (millimeters: number) => (millimeters * POINTS).toFixed(2)

  write("%PDF-1.4\n%\u00e2\u00e3\n")
  object(1, () => write("<< /Type /Catalog /Pages 2 0 R >>"))
  object(2, () =>
    write(
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`
    )
  )
  for (const [index, page] of pages.entries()) {
    const id = 3 + index * 3
    const [width, height] = [point(page.width), point(page.height)]
    const draw = `q ${width} 0 0 ${height} 0 0 cm /I Do Q`
    object(id, () =>
      write(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${id + 1} 0 R /Resources << /XObject << /I ${id + 2} 0 R >> >> >>`
      )
    )
    object(id + 1, () =>
      write(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
    )
    object(id + 2, () => {
      write(
        `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
      )
      write(page.jpeg)
      write("\nendstream")
    })
  }
  const start = length
  const count = 3 + pages.length * 3
  write(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let id = 1; id < count; id++)
    write(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`)
  write(
    `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  )

  const file = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    file.set(chunk, at)
    at += chunk.length
  }
  return file
}
