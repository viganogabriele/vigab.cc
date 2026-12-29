/**
 * Quote a cell when it holds a separator, a quote or a line break. Text that a
 * spreadsheet would run as a formula gets a leading apostrophe; numbers do not.
 */
const cell = (value: unknown) => {
  const raw = value instanceof Date ? value.toISOString() : String(value ?? "")
  const text =
    typeof value === "string" && /^'*[=+\-@\t\r\n]/.test(raw) ? `'${raw}` : raw
  return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Undo the apostrophe of `toCsv`, when reading back a file we exported. */
export const unescapeFormula = (text: string) =>
  /^'+[=+\-@\t\r\n]/.test(text) ? text.slice(1) : text

/** RFC 4180 output. The BOM makes Excel read it as UTF-8. */
export function toCsv(
  header: readonly string[],
  rows: readonly (readonly unknown[])[]
): string {
  return `\uFEFF${[header, ...rows].map((row) => `${row.map(cell).join(",")}\r\n`).join("")}`
}

/**
 * Parse CSV text into rows, each with the line it starts on. The separator is
 * a comma, or a semicolon or tab when the first line uses those instead, as in
 * files saved by Excel with Italian settings.
 */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const input = text.replace(/^\uFEFF/, "")
  const first = input.split(/\r\n|\r|\n/, 1)[0].replace(/"[^"]*"/g, "")
  const separator =
    [",", ";", "\t"].find((candidate) => first.includes(candidate)) ?? ","

  const rows: { line: number; cells: string[] }[] = []
  let cells: string[] = []
  let value = ""
  let quoted = false
  let line = 1
  let start = 1
  const endRow = () => {
    cells.push(value)
    if (cells.some((item) => item.trim())) rows.push({ line: start, cells })
    cells = []
    value = ""
    start = line
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (char === "\n" || (char === "\r" && input[i + 1] !== "\n")) line++
    if (quoted) {
      if (char !== '"') value += char
      else if (input[i + 1] === '"') value += input[++i]
      else quoted = false
    } else if (char === '"' && !value) quoted = true
    else if (char === separator) {
      cells.push(value)
      value = ""
    } else if (char === "\n" || (char === "\r" && input[i + 1] !== "\n"))
      endRow()
    else if (char !== "\r") value += char
  }
  if (quoted) throw new Error("The CSV has an unclosed quote.")
  endRow()
  return rows
}
