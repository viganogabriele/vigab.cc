import { expectedLinkError } from "./url-service"

/** 400 for what the caller can correct. Anything else is logged and hidden. */
export function linkFailure(error: unknown) {
  const expected = expectedLinkError(error)
  if (expected !== null)
    return { status: 400 as const, body: { error: expected } }
  console.error("Failed to change a link:", error)
  return {
    status: 500 as const,
    body: { error: "Something went wrong on the server. Try again later." },
  }
}

export const notFound = (what: string) => ({
  status: 404 as const,
  body: { error: `${what} not found` },
})
