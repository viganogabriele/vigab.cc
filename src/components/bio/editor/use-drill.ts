import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

const depthOf = (state: unknown): number =>
  (state as { bioDepth?: number } | null)?.bioDepth ?? 0

/** Where going to `key` leads from what is open now. */
export function drillTo(
  path: readonly string[],
  key: string,
  /** The panel that lists things which open one level further. */
  hub: string
): string[] {
  const top = path.at(-1)
  if (top === key) return [...path]
  // Back up to where we came from, instead of going in circles.
  if (path.at(-2) === key) return path.slice(0, -1)
  if (!top || top === hub) return [...path, key]
  return [...path.slice(0, -1), key]
}

export const initialBaseDepth = (
  historyDepth: number,
  restoredLength: number
) => Math.max(0, historyDepth - restoredLength)

/**
 * The panels open on top of the list: a card, or the profile and then one of
 * its icons. Every level is a step of the browser history, so its Back button,
 * or the swipe of a phone, closes a panel instead of leaving the dashboard.
 * Coming back to the list finds it scrolled where it was.
 */
export function useDrill(
  hub: string,
  scroller: RefObject<HTMLElement | null>,
  /** What was open before a reload, which keeps the browser history. */
  before: readonly string[] = []
) {
  const [path, setPath] = useState(() =>
    before.slice(0, depthOf(window.history.state))
  )
  const current = useRef(path)
  // Remember the history depth below the restored path so switching bio pages
  // with an open panel (and reloading afterward) keeps Back in sync.
  const baseDepth = useRef(
    initialBaseDepth(depthOf(window.history.state), path.length)
  )
  const listAt = useRef<{ list: number; page: number } | null>(null)

  const apply = useCallback((next: string[]) => {
    current.current = next
    setPath(next)
  }, [])

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const relative = Math.max(0, depthOf(event.state) - baseDepth.current)
      if (relative < current.current.length)
        apply(current.current.slice(0, relative))
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [apply])

  /** Like the Back button, for the arrow of a panel. */
  const back = useCallback(() => {
    const { length } = current.current
    if (!length) return
    apply(current.current.slice(0, -1))
    if (depthOf(window.history.state) === baseDepth.current + length)
      window.history.back()
  }, [apply])

  const open = useCallback(
    (key: string) => {
      const from = current.current
      const next = drillTo(from, key, hub)
      if (next.length < from.length) return back()
      if (!from.length)
        listAt.current = {
          list: scroller.current?.scrollTop ?? 0,
          page: window.scrollY,
        }
      apply(next)
      if (next.length > from.length)
        window.history.pushState(
          { bioDepth: baseDepth.current + next.length },
          ""
        )
    },
    [apply, back, hub, scroller]
  )

  const selected = path.at(-1) ?? null
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    if (selected) {
      // A panel starts from its top.
      element.scrollTop = 0
      if (element.getBoundingClientRect().top < 0)
        element.scrollIntoView({ block: "start" })
      return
    }
    const at = listAt.current
    if (!at) return
    listAt.current = null
    // After the browser has put back the scroll of its own.
    const frame = requestAnimationFrame(() => {
      element.scrollTop = at.list
      window.scrollTo({ top: at.page })
    })
    return () => cancelAnimationFrame(frame)
  }, [selected, scroller])

  return { path, selected, open, back }
}
