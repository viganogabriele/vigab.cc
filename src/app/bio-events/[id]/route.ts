import { getOpenedBio } from "@/app/(bio)/opened"
import { env } from "@/env"
import { getBioPagesCached } from "@/lib/bio-cache"
import { buildIcs, eventOf } from "@/lib/bio-calendar"
import { bioPath } from "@/lib/bio-seo"
import { selectVisibleBlocks } from "@/lib/bio-visibility"
import { bioIdSchema } from "@/lib/validations"

export const dynamic = "force-dynamic"

interface Props {
  params: Promise<{ id: string }>
}

/** "Add to calendar" of an event on a page that visitors can open. */
export async function GET(_request: Request, { params }: Props) {
  const parsed = bioIdSchema.safeParse(Number((await params).id))
  if (!parsed.success) return new Response("Not found", { status: 404 })
  const id = parsed.data
  const now = new Date()
  const pages = await getBioPagesCached(now)
  const opened = await Promise.all(
    pages.map(async ({ slug }) => ({ slug, data: await getOpenedBio(slug) }))
  )
  for (const { slug, data } of opened) {
    const block =
      data &&
      selectVisibleBlocks(data.blocks, now).find(
        (block) => block.id === id && block.block_type === "event"
      )
    const event = block && eventOf(block)
    if (event)
      return new Response(
        buildIcs(event, {
          id: `bio-event-${id}@${env.DOMAIN}`,
          url: `https://${env.DOMAIN}${bioPath(slug)}`,
        }),
        {
          headers: {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": 'attachment; filename="event.ics"',
            "Cache-Control": "private, no-store",
          },
        }
      )
  }
  return new Response("Not found", { status: 404 })
}
