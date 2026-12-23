/**
 * A code as it is stored: "promo", "events/2027", or "go.example.com:promo"
 * when it belongs to one of the other domains only.
 */
export function splitCode(code: string): { host: string | null; path: string } {
  const at = code.indexOf(":")
  return at < 0
    ? { host: null, path: code }
    : { host: code.slice(0, at), path: code.slice(at + 1) }
}
