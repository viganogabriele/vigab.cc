// Apart from `contributions.ts`, whose schemas would bring all of Zod to the
// browser of every visitor.

/** Today does not end a streak: its contributions may still come. */
export function streaks(days: readonly { contributionCount: number }[]) {
  let total = 0,
    current = 0,
    longest = 0
  days.forEach(({ contributionCount: n }, i) => {
    total += n
    if (n) current++
    else if (i !== days.length - 1) current = 0
    longest = Math.max(current, longest)
  })
  return { total, current, longest }
}
