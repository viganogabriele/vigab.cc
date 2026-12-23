import dns from "node:dns"
import http from "node:http"
import https from "node:https"
import { BlockList, isIP, isIPv4, type LookupFunction } from "node:net"

/** The address is private, reserved, or on a port we never call. */
export class BlockedUrlError extends Error {
  constructor() {
    super("This address is not allowed")
  }
}

const reservedV4 = new BlockList()
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
]) {
  const [address, prefix] = range.split("/")
  reservedV4.addSubnet(address, Number(prefix), "ipv4")
}

// Only global unicast is accepted, so loopback, link-local, private, NAT64 and
// IPv4-mapped addresses are all out. These are the reserved parts of it.
const globalV6 = new BlockList()
globalV6.addSubnet("2000::", 3, "ipv6")
const reservedV6 = new BlockList()
reservedV6.addSubnet("2001::", 23, "ipv6")
reservedV6.addSubnet("2001:db8::", 32, "ipv6")
reservedV6.addSubnet("2002::", 16, "ipv6")
reservedV6.addSubnet("3fff::", 20, "ipv6")

export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !reservedV4.check(address, "ipv4")
  return (
    isIP(address) === 6 &&
    globalV6.check(address, "ipv6") &&
    !reservedV6.check(address, "ipv6")
  )
}

export interface SafeFetchOptions {
  method?: "GET" | "HEAD" | "POST"
  /** Sent with `POST`. */
  body?: string
  headers?: Record<string, string>
  /** For the whole request, redirects and body included. */
  timeoutMs?: number
  /** How much of the body to read; the rest is dropped. */
  maxBytes?: number
  maxRedirects?: number
  /** Hosts that must not be requested, not even through a redirect. */
  blockedHosts?: string[]
  /** Replaces the address and port rules. Only for tests. */
  allow?: (address: string) => boolean
}

export interface SafeResponse {
  status: number
  /** Address after redirects. */
  url: string
  headers: http.IncomingHttpHeaders
  body: Buffer
}

/**
 * Fetch a URL written by a user without letting it reach the private network.
 * The addresses are checked inside the lookup of the connection itself, so a
 * DNS answer cannot change between the check and the request, and every
 * redirect goes through the same checks.
 */
export async function safeFetch(
  url: string,
  options: SafeFetchOptions = {}
): Promise<SafeResponse> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? 10_000)
  let current = new URL(url)
  let { headers } = options
  for (
    let left = options.method === "POST" ? 0 : (options.maxRedirects ?? 5);
    ;
    left--
  ) {
    const response = await requestOnce(current, { ...options, headers }, signal)
    const { location } = response.headers
    if (![301, 302, 303, 307, 308].includes(response.status) || !location)
      return response
    if (left <= 0) throw new Error("Too many redirects")
    const next = new URL(location, current)
    if (next.origin !== current.origin) headers = withoutCredentials(headers)
    current = next
  }
}

/** What another site may see after a redirect. */
function withoutCredentials(headers: Record<string, string> = {}) {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !["authorization", "cookie"].includes(name.toLowerCase())
    )
  )
}

function requestOnce(
  url: URL,
  {
    method = "GET",
    headers,
    body,
    maxBytes = 0,
    blockedHosts,
    allow,
  }: SafeFetchOptions,
  signal: AbortSignal
): Promise<SafeResponse> {
  const allowed = allow ?? isPublicAddress
  const host = url.hostname.replace(/^\[|\]$/g, "")
  // `port` is empty for the default port of the protocol.
  if (
    !["http:", "https:"].includes(url.protocol) ||
    blockedHosts?.includes(host) ||
    (!allow && !["", "80", "443"].includes(url.port)) ||
    (isIP(host) && !allowed(host))
  )
    return Promise.reject(new BlockedUrlError())

  const lookup: LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "", 0)
      if (!addresses.length || addresses.some((a) => !allowed(a.address)))
        return callback(new BlockedUrlError(), "", 0)
      if (options.all) return callback(null, addresses)
      callback(null, addresses[0].address, addresses[0].family)
    })
  }

  return new Promise((resolve, reject) => {
    const { request } = url.protocol === "https:" ? https : http
    const req = request(
      url,
      // No shared agent: a pooled socket would skip the lookup.
      { method, headers, lookup, signal, agent: false },
      (res) => {
        res.on("error", reject)
        const chunks: Buffer[] = []
        let size = 0
        const finish = () => {
          resolve({
            status: res.statusCode ?? 0,
            url: url.href,
            headers: res.headers,
            body: Buffer.concat(chunks).subarray(0, maxBytes),
          })
          res.destroy()
        }
        if (!maxBytes) return finish()
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk)
          size += chunk.length
          if (size >= maxBytes) finish()
        })
        res.on("end", finish)
      }
    )
    req.on("error", reject)
    // Node reports a `101` answer only here, and the timeout no longer applies.
    req.on("upgrade", (_, socket) => {
      socket.destroy()
      reject(new Error("Unexpected protocol upgrade"))
    })
    // Whatever else ends the request; does nothing once it has settled.
    req.on("close", () => reject(new Error("Connection closed")))
    req.end(body)
  })
}
