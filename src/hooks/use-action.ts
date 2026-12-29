"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"

export const failure = (error: unknown) =>
  toast.error(error instanceof Error ? error.message : "It did not work")

/** Runs one thing at a time and says why it failed. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const run = async (task: () => Promise<unknown>, done?: string) => {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    try {
      await task()
      if (done) toast.success(done)
      return true
    } catch (error) {
      failure(error)
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return [busy, run] as const
}
