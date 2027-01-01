export const toolsList = [
  "React",
  "TypeScript",
  "Python",
  "Docker",
  "PostgreSQL",
  "GitHub",
  "Next.js",
  "Rust",
  "Node.js",
  "Go",
] as const
export const repositoryName =
  /^[a-zA-Z0-9-]{1,39}\/(?!\.{1,2}$)[a-zA-Z0-9._-]{1,100}$/
export function lines(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}
export function entries(text: string) {
  return lines(text).map((line) => {
    const i = line.indexOf("=")
    return {
      label: (i < 0 ? line : line.slice(0, i)).trim(),
      value: i < 0 ? "" : line.slice(i + 1).trim(),
    }
  })
}
export function validStats(text: string) {
  const rows = entries(text)
  return (
    rows.length >= 2 &&
    rows.length <= 4 &&
    rows.every(
      ({ label, value }) =>
        label &&
        label.length <= 32 &&
        (/^(\d{1,12}|repos:[a-zA-Z0-9-]{1,39}|clicks)$/.test(value) ||
          (value.startsWith("stars:") && repositoryName.test(value.slice(6))))
    )
  )
}
export const terminalCommands = ["help", "projects", "cv", "contact"] as const
export function validTerminal(text: string) {
  const rows = entries(text)
  return (
    rows.length > 0 &&
    rows.length <= 4 &&
    rows.every(
      ({ label, value }) =>
        (terminalCommands as readonly string[]).includes(label) && !!value
    )
  )
}
export function validTech(text: string) {
  const names = text.split(",").map((v) => v.trim())
  return (
    names.length <= 20 &&
    names.every((name) => toolsList.some((t) => t === name))
  )
}
/** One phrase per line, and not so many that nobody reads them all. */
export function validMarquee(text: string) {
  const phrases = lines(text)
  return phrases.length > 0 && phrases.length <= 20
}
