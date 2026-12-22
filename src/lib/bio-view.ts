import { visitSource } from "./click-dimensions"
import { getCountryFromHeaders } from "./geo"
import { extractIp } from "./request-ip"

/** What is counted of one view. `marks` are the names in the address. */
export function bioViewFrom(
  h: Headers,
  pageId: number,
  marks: readonly unknown[] = []
) {
  return {
    pageId,
    ip: extractIp(h),
    userAgent: h.get("user-agent") ?? "",
    source: visitSource(marks, h.get("referer")),
    country: getCountryFromHeaders(h),
  }
}
