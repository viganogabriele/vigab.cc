"use client"

import { PageCrash } from "@/components/page-crash"

export default function ErrorPage({ error }: { error: Error }) {
  return <PageCrash error={error} />
}
