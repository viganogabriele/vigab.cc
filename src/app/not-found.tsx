import type { Metadata } from "next"
import { MissingPage } from "@/components/missing-page"
import { env } from "@/env"
import { MISSING_TITLE } from "@/lib/missing-page"

export const metadata: Metadata = {
  title: MISSING_TITLE.en,
  description: null,
}

export default function NotFound() {
  return <MissingPage domain={env.DOMAIN} />
}
