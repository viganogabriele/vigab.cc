import type { BioStyle } from "@/lib/validations"
import {
  bioTarget,
  entranceDelays,
  followTrail,
  goesBack,
  moveKind,
} from "./page-moves"

/**
 * One bio page follows another in a single animation. The page being left stays
 * alive until the next one is ready to be drawn: `holdPage()` keeps it back
 * just long enough for the browser to take its picture of the old one.
 *
 * Each page mounts its own components, so what one leaves for the next is here.
 */

/** What a page looks like, as far as a move is concerned. */
export type PageLook = {
  /** Two pages with the same value have the same colors and background. */
  scene: string
  /** Whether the page wants things to move. */
  motion: boolean
  /** How it takes the place of another page. */
  transition: BioStyle["transition"]
}

type Move = {
  /** Address of the page that opens, and path of the one being left. */
  to: string
  from: string
  back: boolean
  byHistory: boolean
  /** False when the browser cannot animate it, or already does it itself. */
  animate: boolean
  /** The browser has its own animation: ours must not add another one. */
  drawnByBrowser: boolean
  /** The link that was pressed, which shows that its page is coming. */
  link: HTMLElement | null
  /** The card that becomes the page, or that the page goes back into. */
  card: HTMLElement | null
  /** Open once the old page has been captured. */
  gate?: Promise<void>
  landed?: () => void
  /** The parts that were in sight, and can travel to their new place. */
  parts?: string[]
  /** When the endless animations of the background started. */
  scenery?: (CSSNumberish | null)[]
}

/** Past these the new page simply appears, instead of keeping people waiting. */
const CAPTURE_MS = 400
const RENDER_MS = 800

/** The photo has its own, so that it is never seen twice. */
const PARTS = ["profile", "photo"]

/** Asked for, but the new page is not there yet. */
let pending: Move | null = null
/** The old page has been captured, or is about to be. */
let current: Move | null = null
/** The page on screen: the address changes before the page does. */
let shown = ""
let shownLook: PageLook | null = null
let latest: ViewTransition | null = null
let trail: string[] = []
/** How far each page was scrolled when it was left. */
const scrolls = new Map<string, number>()

const address = () => location.pathname + location.search

export const bioMain = () =>
  document.querySelector<HTMLElement>("main[data-bio-theme]")

const inSight = (element: Element) => {
  const { top, bottom, width, height } = element.getBoundingClientRect()
  return width > 0 && height > 0 && bottom > 0 && top < innerHeight
}

/** The card in sight that opens the page at `path`. */
function cardOf(path: string) {
  for (const link of bioMain()?.querySelectorAll<HTMLAnchorElement>(
    "a[data-block-id][href]"
  ) ?? []) {
    // From an address nobody has, so that no link counts as "this very page".
    const url = bioTarget(link.href, `${location.origin}/admin`)
    if (url?.pathname === path && inSight(link)) return link
  }
  return null
}

const name = (element: HTMLElement | null | undefined, as: string) =>
  element?.style.setProperty("view-transition-name", as)

/** The circle opens from this card, or closes on it; else on the middle. */
function irisAt(card: HTMLElement | null) {
  const box = card?.getBoundingClientRect()
  document.documentElement.style.setProperty(
    "--bio-card-point",
    box
      ? `${box.left + box.width / 2}px ${box.top + box.height / 2}px`
      : "50% 50%"
  )
}

/** The page opens from this card, or closes into it. */
function aimed(card: HTMLElement) {
  name(card, "bio-card")
  document.documentElement.style.setProperty(
    "--bio-card-radius",
    getComputedStyle(card).borderTopLeftRadius
  )
}

const part = (part: string) =>
  bioMain()?.querySelector<HTMLElement>(`[data-part="${part}"]`)

/** Names the parts that travel, out of `parts`, and tells which are in sight. */
const nameParts = (parts: readonly string[]) =>
  parts.filter((key) => {
    const element = part(key)
    if (!element || !inSight(element)) return false
    name(element, `bio-${key}`)
    return true
  })

const forgetParts = () => {
  for (const key of PARTS) name(part(key), "")
}

/** Whether the profile aligns its words to the start edge or the middle. */
const profileEdge = () => {
  const profile = part("profile")
  return profile && getComputedStyle(profile).textAlign !== "center"
    ? "start"
    : "center"
}

/** Animations of the background that go on forever, in the order of the page. */
const sceneryOf = () =>
  part("backdrop")
    ?.getAnimations({ subtree: true })
    .filter(
      (animation) =>
        animation.effect?.getTiming().iterations === Number.POSITIVE_INFINITY
    ) ?? []

/** A link, Back or Forward was used. The new page is still to come. */
export function beginMove(
  url: URL,
  {
    link = null,
    byHistory = false,
    drawnByBrowser = false,
  }: {
    link?: HTMLElement | null
    byHistory?: boolean
    drawnByBrowser?: boolean
  } = {}
) {
  scrolls.set(shown, window.scrollY)
  delete pending?.link?.dataset.opening
  const back = goesBack(trail, url.pathname)
  const card = back ? null : link && inSight(link) ? link : cardOf(url.pathname)
  pending = {
    to: url.pathname + url.search,
    from: trail.at(-1) ?? "",
    back,
    byHistory,
    animate:
      !drawnByBrowser && !!shownLook && "startViewTransition" in document,
    drawnByBrowser,
    link,
    card,
  }
  // The answer to the press, while the page is on its way.
  if (link) link.dataset.opening = ""
}

/**
 * Back and Forward. Next.js draws their page as soon as it hears of them, and
 * the window calls its listeners in the order they came. So this one is added
 * as soon as the file is read, before the router has started.
 */
if (typeof window !== "undefined")
  window.addEventListener("popstate", (event) => {
    const url = bioTarget(location.href, `${location.origin}/admin`)
    if (!event.state?.__NA || !url) return
    beginMove(url, {
      byHistory: true,
      // Safari already animates the swipe that goes back.
      drawnByBrowser: (event as { hasUAVisualTransition?: boolean })
        .hasUAVisualTransition,
    })
  })

/** The page that opens decides, and Back plays the same thing in reverse. */
const chosen = (move: Move, look: PageLook) =>
  (move.back ? shownLook : look)?.transition ?? "auto"

/**
 * Called by the new page before it is drawn. What it returns must be waited
 * for: until then the old page is on screen, and still works.
 */
export function holdPage(look: PageLook): Promise<void> | null {
  const move = current ?? pending
  if (!move?.animate || chosen(move, look) === "none") return null
  move.gate ??= capture(move, look)
  return move.gate
}

function capture(move: Move, look: PageLook) {
  current = move
  const root = document.documentElement
  const still =
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    !look.motion ||
    !shownLook?.motion ||
    // Turned off by `pace.ts`, because the device is too slow.
    bioMain()?.dataset.motion === "false"
  root.dataset.bioMove = moveKind({
    still,
    chosen: chosen(move, look),
    same: shownLook?.scene === look.scene,
    // Back does not know its card before the new page is there.
    card: !!move.card || move.back,
  })
  root.toggleAttribute("data-bio-back", move.back)
  if (root.dataset.bioMove === "open" && move.card) aimed(move.card)
  if (root.dataset.bioMove === "iris") irisAt(move.card)
  // A move that was interrupted can have left them there.
  forgetParts()
  delete root.dataset.bioProfileOld
  delete root.dataset.bioProfileNew
  if (root.dataset.bioMove === "same") {
    move.parts = nameParts(PARTS)
    if (move.parts.includes("profile"))
      root.dataset.bioProfileOld = profileEdge()
    move.scenery = sceneryOf().map(({ startTime }) => startTime)
  }

  return new Promise<void>((open) => {
    const transition = document.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          clearTimeout(slowCapture)
          const slowRender = setTimeout(() => {
            transition.skipTransition()
            resolve()
          }, RENDER_MS)
          move.landed = () => {
            clearTimeout(slowRender)
            resolve()
          }
          open()
        })
    )
    // A slow device can take long to capture the page being left. Skipping the
    // animation opens the new page right away, unless the browser captures on
    // the main thread, as WebKit does without a GPU.
    const slowCapture = setTimeout(
      () => transition.skipTransition(),
      CAPTURE_MS
    )
    // A move that is skipped rejects `ready`.
    transition.ready.then(aimAtCard, () => {})
    transition.finished
      .catch(() => {})
      .then(() => {
        name(move.card, "")
        // Another move may have begun, and it has its own names by now.
        if (latest !== transition) return
        forgetParts()
        delete root.dataset.bioMove
        delete root.dataset.bioProfileOld
        delete root.dataset.bioProfileNew
        root.removeAttribute("data-bio-back")
        for (const property of ["", "-center", "-radius", "-point"])
          root.style.removeProperty(`--bio-card${property}`)
      })
    latest = transition
  })
}

/**
 * Tells the stylesheet where the card is. The pictures of a move are not placed
 * on the viewport, which on phones leaves out the bars of the browser, so the
 * place is read from the picture of the card itself.
 */
function aimAtCard() {
  const root = document.documentElement
  if (root.dataset.bioMove !== "open") return
  const card = getComputedStyle(root, "::view-transition-group(bio-card)")
  const all = getComputedStyle(root, "::view-transition-group(root)")
  const { e: x, f: y } = new DOMMatrix(card.transform)
  const width = Number.parseFloat(card.width)
  const height = Number.parseFloat(card.height)
  const right = Number.parseFloat(all.width) - x - width
  const bottom = Number.parseFloat(all.height) - y - height
  if ([x, y, width, height, right, bottom].some(Number.isNaN)) return
  root.style.setProperty(
    "--bio-card",
    `inset(${y}px ${right}px ${bottom}px ${x}px round var(--bio-card-radius))`
  )
  root.style.setProperty(
    "--bio-card-center",
    `${x + width / 2}px ${y + height / 2}px`
  )
}

/**
 * The cards in sight come in one after the other, the others are just there:
 * by their own timing, the last ones of a long page would come seconds later.
 */
function bringIn(start: number | null) {
  const entrances = (bioMain()?.getAnimations({ subtree: true }) ?? []).filter(
    ({ effect }) => effect?.getTiming().fill === "backwards"
  )
  const seen = entrances.filter(({ effect }) => {
    const target = effect instanceof KeyframeEffect && effect.target
    return start !== null && target && inSight(target)
  })
  const delays = entranceDelays(seen.length, start ?? 0)
  for (const animation of entrances) {
    const delay = delays[seen.indexOf(animation)]
    if (delay === undefined) animation.finish()
    else animation.effect?.updateTiming({ delay })
  }
}

/** The new page is there, but not drawn yet. */
export function land(look: PageLook) {
  const here = address()
  const move = current ?? pending
  // Another link may have been pressed while this page was on its way.
  if (pending === move || pending?.to === here) pending = null
  current = null
  shownLook = look
  shown = here
  trail = followTrail(trail, location.pathname)
  // The first page, which the browser has opened by itself.
  if (!move) return
  delete move.link?.dataset.opening

  // Before anything is measured. A link opens its page at the top.
  window.scrollTo({
    top: move.byHistory ? (scrolls.get(here) ?? 0) : 0,
    behavior: "instant",
  })
  if (!move.landed) {
    bringIn(move.drawnByBrowser ? null : 0)
    return
  }

  const root = document.documentElement
  if (root.dataset.bioMove === "open") {
    // The old page goes back into the card it came from, if it is in sight.
    if (move.back) {
      move.card = cardOf(move.from)
      if (move.card) aimed(move.card)
      else root.dataset.bioMove = "drift"
    }
  }
  if (root.dataset.bioMove === "iris" && move.back) irisAt(cardOf(move.from))
  if (root.dataset.bioMove === "same") {
    const kept = nameParts(move.parts ?? [])
    if (kept.includes("profile")) root.dataset.bioProfileNew = profileEdge()
    // The background goes on from where it was, instead of starting again.
    const scenery = sceneryOf()
    if (scenery.length === move.scenery?.length)
      for (const [index, animation] of scenery.entries())
        animation.startTime = move.scenery[index] ?? animation.startTime
  }

  const kind = root.dataset.bioMove
  // Back finds the page as it was left.
  if (kind === "same") bringIn(80)
  // A page that arrives in one piece has its cards already in place.
  else bringIn(!move.back && (kind === "open" || kind === "drift") ? 60 : null)
  if (kind === "same" && move.parts?.includes("profile"))
    for (const animation of part("profile")?.getAnimations() ?? [])
      if (animation.effect?.getTiming().fill === "backwards") animation.finish()
  move.landed()
}
