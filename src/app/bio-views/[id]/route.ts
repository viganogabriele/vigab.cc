import { after } from "next/server"
import { VIEW_MARKS } from "@/components/bio/page-moves"
import { analyticsService } from "@/lib/analytics-service"
import { bioViewFrom } from "@/lib/bio-view"
import { isVisit } from "@/lib/request-ip"
import { bioIdSchema } from "@/lib/validations"
import { isIgnoredVisitor } from "@/lib/visits"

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
  if (
    id.success &&
    isVisit(h) &&
    !isIgnoredVisitor(h) &&
    (!site || site === "same-origin")
  ) {
    const { searchParams } = new URL(request.url)
    const marks = VIEW_MARKS.map((name) => searchParams.get(name))
    const view = { ...bioViewFrom(h, id.data, marks), requirePublished: true }
    after(() => analyticsService.recordBioViewSafely(view))
  }
  return new Response(null, { status: 204 })
}
