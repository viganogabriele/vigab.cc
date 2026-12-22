import { z } from "zod"

const day = z.object({
  date: z.string().date(),
  contributionCount: z.number().int().nonnegative(),
})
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
  if (
    days.length < 365 ||
    days.length > 367 ||
    days.some(
      (d, i) =>
        i && Date.parse(d.date) - Date.parse(days[i - 1].date) !== 86400000
    )
  )
    throw Error("Incomplete calendar")
  return days
}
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
