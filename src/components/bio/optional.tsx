"use client"

import { Component, type ReactNode } from "react"
import { isInterrupted } from "@/lib/page-recovery"

type Props = {
  children: ReactNode
  /** What is left of it, when it cannot be drawn. */
  fallback?: ReactNode
}

/**
 * A part the page can do without. If it crashes only this part goes away, and
 * the links stay.
 */
export class Optional extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(error: unknown) {
    // The page itself is incomplete: `PageCrash` loads it again.
    if (isInterrupted(error)) throw error
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
