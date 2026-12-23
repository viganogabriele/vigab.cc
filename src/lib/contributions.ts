import { z } from "zod"

/** A GitHub username. */
export const githubLogin = /^[a-zA-Z0-9-]{1,39}$/

const day = z.object({
  date: z.string().date(),
  contributionCount: z.number().int().nonnegative(),
})
/** The days of an answer of GitHub; throws when some are missing. */
export function calendar(input: unknown) {
  const days = z
    .object({
      data: z.object({
        user: z.object({
          contributionsCollection: z.object({
            contributionCalendar: z.object({
              weeks: z
                .array(
                  z.object({ contributionDays: z.array(day).min(1).max(7) })
                )
                .max(54),
            }),
          }),
        }),
      }),
    })
    .parse(input)
    .data.user.contributionsCollection.contributionCalendar.weeks.flatMap(
      (w) => w.contributionDays
    )
  // GitHub starts on the Sunday before the same day of last year, so the
  // length changes with the weekday: from 366 up to 53 or 54 whole weeks.
  if (
    days.length < 365 ||
    days.some(
      (d, i) =>
        i && Date.parse(d.date) - Date.parse(days[i - 1].date) !== 86400000
    )
  )
    throw Error("Incomplete calendar")
  return days
}
/** Today does not end a streak: its contributions may still come. */
export function streaks(days: ReturnType<typeof calendar>) {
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
