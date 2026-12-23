/** Cookie of people who asked not to be counted; it says nothing else. */
export const IGNORE_COOKIE = "vgb_ignore"

/** The owners of the site can leave their own visits out of the statistics. */
export function isIgnoredVisitor(h: Headers): boolean {
  return (
    h
      .get("cookie")
      ?.split(";")
      .some((cookie) => cookie.trim() === `${IGNORE_COOKIE}=1`) ?? false
  )
}
