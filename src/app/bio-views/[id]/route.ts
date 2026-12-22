import { after } from "next/server"
import { analyticsService } from "@/lib/analytics-service"
import { bioViewFrom } from "@/lib/bio-view"
import { isVisit } from "@/lib/request-ip"
import { bioIdSchema } from "@/lib/validations"

interface Props {
  params: Promise<{ id: string }>
}

/**
 * Beacon of a bio page opened from another one: the browser had it already, so
 * the server that prepared it could not know that somebody would look.
 */
export async function POST(request: Request, { params }: Props) {
  const id = bioIdSchema.safeParse(Number((await params).id))
  const h = request.headers
  const site = h.get("sec-fetch-site")
  if (id.success && isVisit(h) && (!site || site === "same-origin")) {
    const view = bioViewFrom(h, id.data)
    after(() => analyticsService.recordBioViewSafely(view))
  }
  return new Response(null, { status: 204 })
}
