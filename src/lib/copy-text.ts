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
  // Safari/WebKit refuses to fire `copy` when the selection is collapsed, and
  // Radix Dialog traps focus inside `[role="dialog"]`.
  const previous = document.activeElement
  const host = previous?.closest('[role="dialog"]') ?? document.body
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none"
  host.appendChild(area)
  document.addEventListener("copy", write, { once: true, capture: true })
  try {
    area.focus({ preventScroll: true })
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand("copy")
    if (!written && !ok) throw new Error("The browser refused to copy")
  } finally {
    document.removeEventListener("copy", write, { capture: true })
    area.remove()
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus({ preventScroll: true })
    }
  }
}
