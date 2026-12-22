import { useEffect, useState } from "react"

/**
 * The current time, refreshed at each of these moments and every 20 seconds in
 * between, so a link that expires while a panel is open is shown as expired.
 */
export function useNow(...moments: (Date | null | undefined)[]) {
  const [now, setNow] = useState(() => new Date())
  const next =
    +now +
    Math.min(
      20_000,
      ...moments
        .map((moment) => (moment ? +moment - +now : 0))
        .filter((ms) => ms > 0)
    )
  useEffect(() => {
    // Just after the moment, which still counts as "before" by a hair.
    const timer = setTimeout(
      () => setNow(new Date()),
      Math.max(20, next - Date.now() + 20)
    )
    return () => clearTimeout(timer)
  }, [next])
  return now
}
