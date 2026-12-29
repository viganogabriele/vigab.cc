import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { BioScreen } from "../bio-presentation"
import {
  type Block,
  movedWith,
  place,
  resize,
  type Spot,
  sizeOn,
  withExtra,
} from "./model"

/*
 * Moving and resizing the cards on the preview, like the icons of a phone.
 *
 * The page stays the real one. Where a card could go is measured once, when it
 * is picked up, by putting an empty copy of it in every place: the browser
 * lays the grid out, so this knows nothing of columns and rows. The card then
 * goes to the place closest to it, which depends only on where the pointer is,
 * so the cards never swap back and forth.
 */

type Point = { x: number; y: number }
type Size = Block["bento_size"]
/** `spot` is null where the card already is. */
type Slot = Point & { spot: Spot | null }

type Drag = {
  id: string
  key: string
  keys: string[]
  slots: Slot[]
  slot: Slot
  /** From the pointer to the middle of the card. */
  grip: Point
  pointer: Point
}

type Pull = {
  key: string
  start: Point
  /** The size of the card when it was taken by the corner, in pixels. */
  box: { width: number; height: number }
  sizes: { size: Size; width: number; height: number }[]
}

/** What the page shows while something is being moved or resized. */
type Shown =
  | { type: "move"; key: string; keys: string[]; spot: Spot | null }
  | { type: "size"; key: string; size: Size }

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)"
/** A mouse that moves this much is dragging, not clicking. */
const THRESHOLD = 5
/** Fingers scroll the page, unless they rest on a card first. */
const HOLD = 260
/** How close to the edge the page starts to scroll. */
const EDGE = 44

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** The copy of a block that this screen shows; the others have no size. */
export const visibleNode = (frame: Element | null, id: string) =>
  [
    ...(frame?.querySelectorAll<HTMLElement>(`[data-block-id="${id}"]`) ?? []),
  ].find((node) => node.getBoundingClientRect().height)

/** What moves on the page: a whole group for a heading, else the card. */
const movedNode = (node: HTMLElement, type: Block["block_type"]) =>
  (type === "section"
    ? node.closest<HTMLElement>("[data-section]")
    : type === "social"
      ? node.closest("li")
      : node) ?? node

/** Cards that came in again because they changed group are already there. */
function finishEntrance(node: Element) {
  for (const animation of node.getAnimations())
    if (
      animation instanceof CSSAnimation &&
      animation.timeline === document.timeline &&
      animation.effect?.getComputedTiming().endTime !== Infinity
    )
      animation.finish()
}

export function useArrange({
  frameRef,
  blocks,
  scale,
  screen,
  idOf,
  sizesOf,
  change,
}: {
  frameRef: RefObject<HTMLDivElement | null>
  blocks: Block[]
  scale: number
  screen: BioScreen
  idOf: (key: string) => string
  /** The sizes a card can have on this screen. */
  sizesOf: (block: Block) => readonly Size[]
  /** Missing for who can only read. */
  change?: (update: (blocks: Block[]) => Block[]) => void
}) {
  const [shown, setShown] = useState<Shown | null>(null)
  const drag = useRef<Drag | null>(null)
  const pull = useRef<Pull | null>(null)
  const press = useRef<{ at: Point; id: string; timer?: number } | null>(null)
  /** Where everything was drawn before the last change. */
  const before = useRef<Map<string, Point> | null>(null)
  const running = useRef(new Map<string, Animation>())
  /** The click that ends a drag opens nothing. */
  const dragged = useRef(false)
  const [outline, setOutline] = useState<{
    width: number
    height: number
  } | null>(null)

  const byId = (id: string) => blocks.find((b) => idOf(b.key) === id)

  const apply = (all: Block[], what: Shown): Block[] => {
    if (what.type === "size")
      return all.map((b) =>
        b.key === what.key ? resize(b, screen, what.size) : b
      )
    if (!what.spot) return all
    const moved = place(all, what.keys, what.spot)
    // On phones "first" and "last" would win over the place just chosen.
    return screen === "phone"
      ? moved.map((b) =>
          b.key === what.key && b.extra?.phone_order
            ? { ...b, extra: withExtra(b, { phone_order: undefined }) }
            : b
        )
      : moved
  }

  /** The middle of something, from the top of the page inside the frame. */
  const middle = (node: Element): Point => {
    const box = node.getBoundingClientRect()
    const frame = frameRef.current
    const outer = frame?.getBoundingClientRect()
    return {
      x: box.left + box.width / 2 - (outer?.left ?? 0),
      y: box.top + box.height / 2 - (outer?.top ?? 0) + (frame?.scrollTop ?? 0),
    }
  }
  const pointerAt = (p: Point): Point => {
    const frame = frameRef.current
    const outer = frame?.getBoundingClientRect()
    return {
      x: p.x - (outer?.left ?? 0),
      y: p.y - (outer?.top ?? 0) + (frame?.scrollTop ?? 0),
    }
  }

  /** Every block that is on this screen, by id. */
  const nodes = () => {
    const found = new Map<string, HTMLElement>()
    for (const { key } of blocks) {
      const node = visibleNode(frameRef.current, idOf(key))
      if (node) found.set(idOf(key), node)
    }
    return found
  }

  const show = (next: Shown | null) => {
    before.current = new Map(
      [...nodes()].map(([id, node]) => [id, middle(node)])
    )
    setShown(next)
  }

  /** Every place where this can go, measured on the page itself. */
  const findSlots = (block: Block, node: HTMLElement): Slot[] => {
    const frame = frameRef.current
    if (!frame) return []
    const here: Slot = { ...middle(node), spot: null }
    const slots = [here]
    const visible = new Map(
      [...nodes()].map(([id, found]) => [
        id,
        movedNode(found, byId(id)?.block_type ?? "link"),
      ])
    )
    const kindOf = (b: Block) =>
      b.block_type === "section" || b.block_type === "social"
        ? b.block_type
        : "card"
    const kind = kindOf(block)
    const others = blocks.filter(
      (b) =>
        b.key !== block.key && kindOf(b) === kind && visible.has(idOf(b.key))
    )

    // An empty copy, which takes the same room and does not move by itself.
    const box = node.getBoundingClientRect()
    const copy = node.cloneNode(false) as HTMLElement
    for (const name of ["data-block-id", "data-phone-order", "data-effect"])
      copy.removeAttribute(name)
    copy.style.cssText += `;animation:none;transition:none;visibility:hidden;block-size:${box.height / scale}px`
    if (kind === "social") copy.style.inlineSize = `${box.width / scale}px`
    const position = node.style.position
    node.style.position = "absolute"
    const measure = (spot: Spot, insert: () => void) => {
      insert()
      slots.push({ ...middle(copy), spot })
      copy.remove()
    }

    const order = [...(node.parentElement?.children ?? [])]
    const at = order.indexOf(node)
    const shownIn = (parent: Element | null) =>
      others.filter((b) => visible.get(idOf(b.key))?.parentElement === parent)
    const parents = new Set(
      others.map((b) => visible.get(idOf(b.key))?.parentElement ?? null)
    )
    for (const parent of parents) {
      const siblings = shownIn(parent)
      for (const [index, b] of siblings.entries()) {
        const sibling = visible.get(idOf(b.key))
        const previous = siblings[index - 1]
        if (!sibling) continue
        // Between its own neighbours it stays where it is.
        const own =
          parent === node.parentElement &&
          order.indexOf(sibling) > at &&
          (!previous ||
            order.indexOf(visible.get(idOf(previous.key)) as Element) < at)
        if (!own)
          measure({ side: "before", of: b.key }, () => sibling.before(copy))
      }
      const last = siblings.at(-1)
      const end = last && visible.get(idOf(last.key))
      if (!last || !end) continue
      if (parent === node.parentElement && order.indexOf(end) < at) continue
      // After a group means after all that is in it, also what is hidden.
      const of = movedWith(blocks, last.key).at(-1) ?? last.key
      measure({ side: "after", of }, () => end.after(copy))
    }

    if (kind === "card") {
      const headings = blocks.filter(
        (b) => b.block_type === "section" && visible.has(idOf(b.key))
      )
      const cardsIn = (group?: HTMLElement) =>
        blocks.some(
          (b) =>
            kindOf(b) === "card" &&
            group?.contains(visible.get(idOf(b.key)) ?? null)
        )
      for (const [index, heading] of headings.entries()) {
        const group = visible.get(idOf(heading.key))
        const title = visibleNode(frame, idOf(heading.key))
        if (!group || !title) continue
        const top = middle(title)
        const half = title.getBoundingClientRect().height / 2
        // No grid is there yet, so these are close to where it will be.
        if (!cardsIn(group))
          slots.push({
            x: here.x,
            y: top.y + half + box.height / 2,
            spot: { side: "after", of: heading.key },
          })
        if (!index && !group.previousElementSibling?.matches("[data-section]"))
          slots.push({
            x: here.x,
            y: top.y - half - box.height / 2,
            spot: { side: "before", of: heading.key },
          })
      }
    }
    node.style.position = position
    return slots
  }

  /** The node being moved, which React may have drawn again somewhere else. */
  const held = () => {
    const now = drag.current
    const block = now && blocks.find((b) => b.key === now.key)
    const node = now && visibleNode(frameRef.current, now.id)
    return node && block ? movedNode(node, block.block_type) : null
  }

  /** Puts the card under the pointer, wherever the page would draw it. */
  const follow = () => {
    const now = drag.current
    const node = held()
    if (!now || !node) return
    // Without its own shift, to know where the page puts it.
    node.style.removeProperty("translate")
    const rest = middle(node)
    const at = pointerAt(now.pointer)
    const x = (at.x + now.grip.x - rest.x) / scale
    const y = (at.y + now.grip.y - rest.y) / scale
    // Important, because a card that floats by itself is animated.
    node.style.setProperty("translate", `${x}px ${y}px`, "important")
  }

  const update = () => {
    const now = drag.current
    if (!now) return
    follow()
    const at = pointerAt(now.pointer)
    const center = { x: at.x + now.grip.x, y: at.y + now.grip.y }
    const closest = now.slots.reduce((best, slot) =>
      distance(slot, center) < distance(best, center) ? slot : best
    )
    // A hand that shakes between two places does not move the page.
    if (
      closest === now.slot ||
      distance(now.slot, center) - distance(closest, center) < 6
    )
      return
    now.slot = closest
    show({ type: "move", key: now.key, keys: now.keys, spot: closest.spot })
  }

  const pick = (id: string, taken: Point, pointer: Point) => {
    const block = byId(id)
    const inner = visibleNode(frameRef.current, id)
    // The bar at the bottom of the page has no place among the others.
    if (!block || !inner?.closest("[data-part]")) return
    const node = movedNode(inner, block.block_type)
    for (const animation of running.current.values()) animation.finish()
    const slots = findSlots(block, node)
    if (!slots.length) return
    const at = pointerAt(taken)
    drag.current = {
      id,
      key: block.key,
      keys: movedWith(blocks, block.key),
      slots,
      slot: slots[0],
      grip: { x: slots[0].x - at.x, y: slots[0].y - at.y },
      pointer,
    }
    dragged.current = true
    show({ type: "move", key: block.key, keys: [], spot: null })
  }

  const drop = (keep: boolean) => {
    const now = drag.current
    const node = held()
    if (!now) return
    // Everything lands from where the hand left it.
    show(null)
    node?.style.removeProperty("translate")
    drag.current = null
    if (!keep || !now.slot.spot) return
    const what: Shown = {
      type: "move",
      key: now.key,
      keys: now.keys,
      spot: now.slot.spot,
    }
    change?.((all) => apply(all, what))
  }

  const pickCorner = (
    event: ReactPointerEvent<HTMLElement>,
    block: Block
  ): void => {
    const node = visibleNode(frameRef.current, idOf(block.key))
    if (!node || !change || event.button) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const box = node.getBoundingClientRect()
    const { size } = node.dataset
    const align = node.style.alignSelf
    // A card next to a taller one is stretched to its height.
    node.style.alignSelf = "start"
    const sizes = sizesOf(block).map((value) => {
      node.dataset.size = value
      const { width, height } = node.getBoundingClientRect()
      return { size: value, width, height }
    })
    node.dataset.size = size
    node.style.alignSelf = align
    pull.current = {
      key: block.key,
      start: { x: event.clientX, y: event.clientY },
      box: { width: box.width, height: box.height },
      sizes,
    }
    dragged.current = true
    setOutline({ width: box.width, height: box.height })
    show({ type: "size", key: block.key, size: sizeOn(block, screen) })
  }

  const moveCorner = (event: ReactPointerEvent) => {
    const now = pull.current
    event.stopPropagation()
    if (!now) return
    const limit = (value: number, of: "width" | "height") => {
      const all = now.sizes.map((size) => size[of])
      return Math.min(
        Math.max(...all) + 12,
        Math.max(Math.min(...all) - 12, value)
      )
    }
    const width = limit(now.box.width + event.clientX - now.start.x, "width")
    const height = limit(now.box.height + event.clientY - now.start.y, "height")
    setOutline({ width, height })
    const far = (size: { width: number; height: number }) =>
      Math.hypot(size.width - width, size.height - height)
    const { size } = now.sizes.reduce((best, one) =>
      far(one) < far(best) ? one : best
    )
    if (shown?.type === "size" && shown.size !== size)
      show({ type: "size", key: now.key, size })
  }

  const dropCorner = (keep: boolean) => {
    const now = pull.current
    if (!now) return
    pull.current = null
    setOutline(null)
    const block = blocks.find((b) => b.key === now.key)
    if (
      keep &&
      shown?.type === "size" &&
      block &&
      shown.size !== sizeOn(block, screen)
    )
      change?.((all) => apply(all, shown))
    show(null)
  }

  // The others give way: each goes from where it was drawn to its new place.
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    if (!from) return
    const moving = held()
    for (const [id, node] of nodes()) {
      finishEntrance(node)
      if (moving?.contains(node)) continue
      running.current.get(id)?.cancel()
      const old = from.get(id)
      if (!old || calm()) continue
      const to = middle(node)
      const x = (old.x - to.x) / scale
      const y = (old.y - to.y) / scale
      if (Math.hypot(x, y) < 1) continue
      const animation = node.animate(
        [{ translate: `${x}px ${y}px` }, { translate: "0 0" }],
        { duration: 280, easing: EASE }
      )
      running.current.set(id, animation)
    }
    follow()
  })

  const cancel = () => {
    clearTimeout(press.current?.timer)
    press.current = null
    drop(false)
    dropCorner(false)
  }
  const latest = useRef({ update, cancel, pick })
  useEffect(() => {
    latest.current = { update, cancel, pick }
  })

  const busy = shown !== null
  useEffect(() => {
    if (!busy) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      latest.current.cancel()
    }
    let frame = requestAnimationFrame(function scroll() {
      const view = frameRef.current
      const now = drag.current
      if (view && now) {
        const box = view.getBoundingClientRect()
        const above = box.top + EDGE - now.pointer.y
        const below = now.pointer.y - (box.bottom - EDGE)
        const speed = Math.min(EDGE, Math.max(above, below, 0)) / 4
        const top = view.scrollTop
        view.scrollTop += above > below ? -speed : speed
        if (view.scrollTop !== top) latest.current.update()
      }
      frame = requestAnimationFrame(scroll)
    })
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [busy, frameRef])

  // React listens to touches passively, and those cannot stop the scrolling.
  useEffect(() => {
    const frame = frameRef.current
    const hold = (event: TouchEvent) => {
      if (drag.current) event.preventDefault()
    }
    frame?.addEventListener("touchmove", hold, { passive: false })
    return () => frame?.removeEventListener("touchmove", hold)
  }, [frameRef])
  useEffect(() => () => clearTimeout(press.current?.timer), [])

  return {
    /** The blocks to draw, with what is being changed. */
    blocks: shown ? apply(blocks, shown) : blocks,
    moving: shown?.type === "move" ? shown.key : null,
    resizing: shown?.type === "size" ? shown : null,
    /** The corner follows the pointer, while the card goes from size to size. */
    outline,
    /** Whether the click that just came was the end of a drag. */
    wasDragged: () => dragged.current,
    frame: {
      onPointerDown: (
        event: ReactPointerEvent<HTMLElement>,
        id: string | null
      ) => {
        dragged.current = false
        if (!change || !id || event.button || !event.isPrimary) return
        const at = { x: event.clientX, y: event.clientY }
        const { currentTarget, pointerId } = event
        press.current = {
          at,
          id,
          timer:
            event.pointerType === "mouse"
              ? undefined
              : window.setTimeout(() => {
                  press.current = null
                  try {
                    currentTarget.setPointerCapture(pointerId)
                  } catch {
                    return
                  }
                  latest.current.pick(id, at, at)
                }, HOLD),
        }
      },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const at = { x: event.clientX, y: event.clientY }
        if (drag.current) {
          drag.current.pointer = at
          update()
          return
        }
        const start = press.current
        if (!start || distance(start.at, at) < THRESHOLD) return
        press.current = null
        clearTimeout(start.timer)
        if (event.pointerType !== "mouse") return
        event.currentTarget.setPointerCapture(event.pointerId)
        pick(start.id, start.at, at)
      },
      onPointerUp: () => {
        clearTimeout(press.current?.timer)
        press.current = null
        drop(true)
      },
      onPointerCancel: cancel,
    },
    corner: {
      onPointerDown: pickCorner,
      onPointerMove: moveCorner,
      onPointerUp: () => dropCorner(true),
      onPointerCancel: () => dropCorner(false),
    },
  }
}
