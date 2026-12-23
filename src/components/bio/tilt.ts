/** Degrees a card leans at its very edge. */
const LEAN = 7

/** How far a card leans when the pointer is at this point of it. */
export function lean(
  point: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number }
) {
  const part = (at: number, start: number, size: number) =>
    size ? Math.min(1, Math.max(0, (at - start) / size)) * 2 - 1 : 0
  const x = part(point.x, box.left, box.width)
  const y = part(point.y, box.top, box.height)
  // Wide cards lean less, or their far edge would travel too much.
  const calm = Math.min(1, 260 / Math.max(box.width, box.height, 1))
  return { x: -y * LEAN * calm, y: x * LEAN * calm }
}

/**
 * Cards, or only the objects on them, lean towards the pointer, and what is
 * drawn behind the page follows it. Works only while the pointer moves, and never on touch screens.
 */
export function startTilt(page: HTMLElement) {
  const fine = matchMedia("(hover: hover) and (pointer: fine)")
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  const scene =
    page.dataset.depth === "tilt"
      ? page.querySelector<HTMLElement>("[data-scene]")
      : null
  let card: HTMLElement | null = null
  let last: PointerEvent | null = null
  let frame = 0
  /** Where the card is while it lies flat: once it leans, its edges move. */
  let flat: DOMRect | null = null

  const release = () => {
    card?.style.removeProperty("--lean-x")
    card?.style.removeProperty("--lean-y")
    card = null
  }
  const draw = () => {
    frame = 0
    if (!last || !(last.target instanceof Element)) return
    const next = last.target.closest<HTMLElement>("[data-size]")
    if (next !== card) {
      release()
      flat = null
    }
    card = next
    const point = { x: last.clientX, y: last.clientY }
    if (card) {
      flat ??= card.getBoundingClientRect()
      const { x, y } = lean(point, flat)
      card.style.setProperty("--lean-x", `${x.toFixed(2)}deg`)
      card.style.setProperty("--lean-y", `${y.toFixed(2)}deg`)
    }
    if (scene) {
      const { x, y } = lean(point, {
        left: 0,
        top: 0,
        width: innerWidth,
        height: innerHeight,
      })
      scene.style.transform = `rotateX(${(x * 4).toFixed(2)}deg) rotateY(${(y * 4).toFixed(2)}deg)`
    }
  }
  const move = (event: PointerEvent) => {
    if (!fine.matches || calm.matches) return
    last = event
    frame ||= requestAnimationFrame(draw)
  }

  const forget = () => {
    flat = null
  }

  const reset = () => {
    flat = null
    cancelAnimationFrame(frame)
    frame = 0
    last = null
    release()
    scene?.style.removeProperty("transform")
  }
  calm.addEventListener("change", reset)
  fine.addEventListener("change", reset)
  page.addEventListener("pointermove", move, { passive: true })
  page.addEventListener("pointerleave", reset)
  addEventListener("scroll", forget, { passive: true })
  addEventListener("resize", forget)
  // Measured while it was still coming in.
  page.addEventListener("animationend", forget)
  return () => {
    calm.removeEventListener("change", reset)
    fine.removeEventListener("change", reset)
    page.removeEventListener("pointermove", move)
    page.removeEventListener("pointerleave", reset)
    removeEventListener("scroll", forget)
    removeEventListener("resize", forget)
    page.removeEventListener("animationend", forget)
    reset()
  }
}
