import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { BioPageView } from "@/components/bio/bio-page-view"
import { getRootBioPageCached } from "@/lib/bio-cache"
import { selectVisibleBlocks } from "@/lib/bio-visibility"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const data = await getRootBioPageCached()
  if (!data) return {}

  return {
    title: data.page.display_name,
    description: data.page.bio || null,
  }
}

export default async function HomePage() {
  const data = await getRootBioPageCached()
  if (!data) notFound()

  const blocks = selectVisibleBlocks(data.blocks, new Date())
  return (
    <div className="grid min-h-svh">
      <BioPageView page={data.page} blocks={blocks} />
    </div>
  )
}
