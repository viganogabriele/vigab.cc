import type { Metadata } from "next"
import { MissingPage } from "@/components/missing-page"
import { MISSING_TITLE } from "@/lib/missing-page"
import { siteHost } from "@/lib/site"

export const metadata: Metadata = {
  title: MISSING_TITLE.en,
  description: null,
}

export default function NotFound() {
  return <MissingPage domain={siteHost()} />
}
