/** Entrances and the work of opening the page are over by then. */
const SETTLE_MS = 1500
/** Something was just given up: the next frames are already the new ones. */
const ADAPT_MS = 400
const WINDOW_MS = 1000
/**
 * Fewer frames a second than this look broken. It stays under 30, the pace
 * phones keep on purpose to save battery.
 */
const MIN_FPS = 26
/** So far from it that the first step alone would not be enough. */
const HOPELESS_FPS = 12
/** One slow second can be anything else the device is doing; two are not. */
const SLOW_WINDOWS = 2
const GOOD_WINDOWS = 3

/**
 * How much this device had to give up, from what costs most and shows least: 1
 * is the blur behind the cards, 2 is the moving background, 3 is all motion.
 * Kept in memory while the site is open, so the next page does not start slow
 * again.
 */
let given = 0

/** Gives up on this page what was given up before. */
export function applyPace(page: HTMLElement) {
  if (given > 0) page.dataset.pace = given > 1 ? "lighter" : "light"
  // The same as motion turned off in the editor: everything has a still version.
  if (given > 2) page.dataset.motion = "false"
}

/**
 * Counts the frames of the first seconds, and makes the page lighter if the
 * device cannot keep up. Then it stops: a page that runs well is left alone.
 */
export function watchPace(page: HTMLElement, onStill: () => void) {
  if (
    page.dataset.motion !== "true" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return () => {}
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let slow = 0
  let good = 0
  let settle = SETTLE_MS

  const measure = () => {
    let since = 0
    let frames = 0
    const tick = (now: number) => {
      if (!since) since = now
      else frames++
      const passed = now - since
      if (passed < WINDOW_MS) {
        frame = requestAnimationFrame(tick)
        return
      }
      const fps = (frames * 1000) / passed
      const isSlow = fps < MIN_FPS
      slow = isSlow ? slow + 1 : 0
      if (!isSlow) good++
      if (slow === SLOW_WINDOWS) {
        given += given === 0 && fps < HOPELESS_FPS ? 2 : 1
        applyPace(page)
        if (given > 2) {
          stop()
          onStill()
          return
        }
        settle = ADAPT_MS
        wait()
      } else if (good < GOOD_WINDOWS) measure()
      else stop()
    }
    frame = requestAnimationFrame(tick)
  }
  const pause = () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
  }
  const wait = () => {
    pause()
    // What was measured before a break says nothing about after it.
    slow = good = 0
    // A hidden page draws no frames, which says nothing about the device.
    if (
      document.visibilityState === "visible" &&
      document.readyState === "complete"
    )
      timer = setTimeout(measure, settle)
  }
  const stop = () => {
    pause()
    document.removeEventListener("visibilitychange", wait)
    removeEventListener("load", wait)
  }
  document.addEventListener("visibilitychange", wait)
  if (document.readyState === "complete") wait()
  else addEventListener("load", wait, { once: true })
  return stop
}
