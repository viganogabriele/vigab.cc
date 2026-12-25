import { getPublicBioCached } from "@/lib/bio-cache"
import { PublicBioPage, publicMetadata, type SearchParams } from "./public-page"
import { isNewSite, WelcomePage } from "./welcome-page"

export const dynamic = "force-dynamic"

type Props = { searchParams: SearchParams }

export function generateMetadata({ searchParams }: Props) {
  return publicMetadata(null, searchParams)
}

export default async function HomePage({ searchParams }: Props) {
  if (!(await getPublicBioCached(null)) && (await isNewSite()))
    return <WelcomePage />
  return <PublicBioPage slug={null} searchParams={searchParams} />
}
