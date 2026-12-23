import { openShortLink, submitShortLink } from "@/lib/open-link"

interface Props {
  params: Promise<{ shortCode: string; path: string[] }>
}

/** Codes with a path, such as `/events/2027`. */
async function codeOf({ params }: Props) {
  const { shortCode, path } = await params
  return [shortCode, ...path].join("/")
}

export async function GET(request: Request, props: Props) {
  return openShortLink(request, await codeOf(props))
}

export const HEAD = GET

export async function POST(request: Request, props: Props) {
  return submitShortLink(request, await codeOf(props))
}
