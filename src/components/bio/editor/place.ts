import type { BioScreen } from "../bio-presentation"
import type { BlockTab } from "./block-panel"
import type { DesignSection } from "./design-panel"

/** Where someone is in the editor. */
export type Place = {
  slug: string | null
  tab: "content" | "design"
  section: DesignSection
  blockTab: BlockTab
  screen: BioScreen
  device: BioScreen
  /** Keys of the open panels. */
  path: string[]
}

const KEY = "bio-place"

/** Kept for this browser tab only, so that a reload comes back here. */
export function readPlace(): Place | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null")
  } catch {
    return null
  }
}

export function keepPlace(place: Place) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(place))
  } catch {
    // Without storage a reload starts from the main page.
  }
}
