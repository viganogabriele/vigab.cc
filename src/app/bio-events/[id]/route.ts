import { getOpenedBio } from "@/app/(bio)/opened"
import { getBioPagesCached } from "@/lib/bio-cache"
import { buildIcs, eventOf } from "@/lib/bio-calendar"
import { bioPath } from "@/lib/bio-seo"
import { selectVisibleBlocks } from "@/lib/bio-visibility"
import { siteHost, siteUrl } from "@/lib/site"

export const dynamic = "force-dynamic"

interface Props {
  params: Promise<{ id: string }>
}

/** "Add to calendar" of an event on a page that visitors can open. */
export async function GET(_request: Request, { params }: Props) {
  const id = Number((await params).id)
  for (const { slug } of await getBioPagesCached()) {
    const data = await getOpenedBio(slug)
    const block =
      data &&
      selectVisibleBlocks(data.blocks, new Date()).find(
        (block) => block.id === id && block.block_type === "event"
      )
    const event = block && eventOf(block)
    if (event)
      return new Response(
        buildIcs(event, {
          id: `bio-event-${id}@${siteHost()}`,
          url: `${siteUrl()}${bioPath(slug)}`,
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
