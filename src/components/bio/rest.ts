/** By then every card has come in, and only what goes on forever is left. */
const ENTERED_MS = 2500

/**
 * What moves on the cards out of sight stops, and goes on from there a little
 * before they come back. Browsers keep working on animations nobody sees.
 */
export function restCards(page: HTMLElement) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        target.toggleAttribute("data-away", !isIntersecting)
    },
    { rootMargin: "25% 0px" }
  )
  const timer = setTimeout(() => {
    for (const card of page.querySelectorAll("[data-size]"))
      observer.observe(card)
  }, ENTERED_MS)
  return () => {
    clearTimeout(timer)
    observer.disconnect()
  }
}
