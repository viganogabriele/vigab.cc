import { after } from "next/server"
import { analyticsService } from "@/lib/analytics-service"
import { isVisit } from "@/lib/request-ip"
import { bioIdSchema } from "@/lib/validations"
import { isIgnoredVisitor } from "@/lib/visits"

interface Props {
  params: Promise<{ id: string }>
}

/** Beacon of the public bio page: one click on one block. */
export async function POST(request: Request, { params }: Props) {
  const id = bioIdSchema.safeParse(Number((await params).id))
  const site = request.headers.get("sec-fetch-site")
  if (
    id.success &&
    isVisit(request.headers) &&
    !isIgnoredVisitor(request.headers) &&
    (!site || site === "same-origin")
  )
    after(() => analyticsService.recordBlockClickSafely(id.data))
  return new Response(null, { status: 204 })
}
