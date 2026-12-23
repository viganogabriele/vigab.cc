/** Pictures that take longer than this to come fade in; the others just appear. */
const QUICK_MS = 120
const FADE_MS = 220

/**
 * The pictures shown since the site was opened. Going back to a page, some
 * browsers still take a moment to read them again from their cache.
 */
const seen = new Set<string>()
const nameOf = (image: HTMLImageElement) => `${image.src} ${image.sizes}`

/**
 * Shows a skeleton where the pictures of a page are still loading, and fades
 * them in. The stylesheet draws the skeleton from `data-picture`.
 *
 * One listener serves every picture. The server cannot mark them: a page
 * without scripts would hide them, and the photo would come later than it can.
 */
export function awaitPictures(page: HTMLElement) {
  const since = performance.now()
  // Asked for every picture: `pace.ts` can turn motion off meanwhile.
  const still = () =>
    page.dataset.motion !== "true" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches

  for (const image of page.querySelectorAll<HTMLImageElement>("img")) {
    const failed = image.complete && !image.naturalWidth
    // Also the ones already partly on screen: taking them away again would be a
    // flash.
    const here = image.naturalWidth > 0 || seen.has(nameOf(image))
    image.dataset.picture = failed ? "missing" : here ? "here" : "waiting"
    if (image.complete && !failed) seen.add(nameOf(image))
  }

  const show = async (image: HTMLImageElement) => {
    const quick = performance.now() - since < QUICK_MS
    // Loaded is not painted yet: without this the skeleton would leave first.
    await image.decode().catch(() => {})
    const dim = getComputedStyle(image).getPropertyValue("--dim") || "0"
    image.dataset.picture = "arriving"
    if (!still() && !quick)
      await image
        .animate({ opacity: [dim, "1"] }, { duration: FADE_MS })
        .finished.catch(() => {})
    image.dataset.picture = "here"
  }
  // These events do not bubble.
  const onLoad = ({ target }: Event) => {
    if (!(target instanceof HTMLImageElement)) return
    seen.add(nameOf(target))
    if (target.dataset.picture === "waiting") show(target)
  }
  const onError = ({ target }: Event) => {
    if (target instanceof HTMLImageElement) target.dataset.picture = "missing"
  }
  page.addEventListener("load", onLoad, true)
  page.addEventListener("error", onError, true)
  return () => {
    page.removeEventListener("load", onLoad, true)
    page.removeEventListener("error", onError, true)
  }
}
