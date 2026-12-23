import { openShortLink, submitShortLink } from "@/lib/open-link"

interface Props {
  params: Promise<{ shortCode: string }>
}

export async function GET(request: Request, { params }: Props) {
  return openShortLink(request, (await params).shortCode)
}

export const HEAD = GET

/** Submits of the password page and of the page before a redirect. */
export async function POST(request: Request, { params }: Props) {
  return submitShortLink(request, (await params).shortCode)
}
