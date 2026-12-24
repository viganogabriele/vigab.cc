/**
 * Writes text to the clipboard. Browsers hide `navigator.clipboard` from pages
 * that came over plain HTTP, such as a site on a local network: there the old
 * command still works.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  let written = false
  const write = (event: ClipboardEvent) => {
    event.clipboardData?.setData("text/plain", text)
    event.preventDefault()
    written = true
  }
  document.addEventListener("copy", write, { once: true, capture: true })
  document.execCommand("copy")
  document.removeEventListener("copy", write, { capture: true })
  if (!written) throw new Error("The browser refused to copy")
}
