#!/usr/bin/env node
// Command line for the links of your own site. No dependencies: Node 20 or newer.
//
//   export VIGAB_URL=https://links.example.com
//   export VIGAB_TOKEN=vgb_…            (dashboard → API tokens)
//   node vigab.mjs https://example.com/a/long/page promo --tag work
//
// Run it without arguments for the whole list of commands.
import { parseArgs } from "node:util"

const HELP = `Usage:
  vigab <url> [code] [--tag name]… [--project name] [--expires 7d] [--clicks 10]
  vigab list [words]             newest links, or those that match
  vigab stats <code>             clicks of a link
  vigab edit <code> <url>        change where it leads
  vigab archive <code>           keep it working, out of the list
  vigab delete <code>            delete it; the dashboard can bring it back
  vigab qr <code> [place]        address to print, counted for that place

A "-" instead of the URL reads it from the standard input.
VIGAB_URL is the address of the site, VIGAB_TOKEN an API token.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tag: { type: "string", multiple: true },
    project: { type: "string" },
    expires: { type: "string" },
    clicks: { type: "string" },
    json: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
})

function fail(message) {
  console.error(message)
  process.exit(1)
}

const site = process.env.VIGAB_URL?.replace(/\/+$/, "")
const token = process.env.VIGAB_TOKEN
const [command, ...rest] = positionals
if (values.help || !command) {
  console.log(HELP)
  process.exit(command || values.help ? 0 : 1)
}
if (!site || !token) fail("Set VIGAB_URL and VIGAB_TOKEN first.")

async function api(method, path, body) {
  const response = await fetch(`${site}/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  }).catch((error) => fail(`${site} did not answer: ${error.message}`))
  const data = await response.json().catch(() => null)
  if (!response.ok)
    fail(
      data?.error ??
        data?.bodyErrors?.issues?.[0]?.message ??
        `The site answered ${response.status}`
    )
  return data
}

const at = encodeURIComponent
/** "go.example.com:promo" belongs to another domain of the same site. */
const shortUrl = (code) =>
  code.includes(":") ? `https://${code.replace(":", "/")}` : `${site}/${code}`
const show = (data, text) =>
  console.log(values.json ? JSON.stringify(data, null, 2) : text)

/** "90m", "12h", "7d", "2w" as a date. */
function expiry(text) {
  const [, amount, unit] = /^([1-9]\d*)([mhdw])$/.exec(text) ?? []
  if (!amount) fail('Write --expires like "12h", "7d" or "2w".')
  const minutes = { m: 1, h: 60, d: 1440, w: 10080 }[unit]
  const date = new Date(Date.now() + Number(amount) * minutes * 60_000)
  if (Number.isNaN(date.getTime())) fail("Write a shorter --expires duration.")
  return date.toISOString()
}

function clicksLimit(text) {
  if (!/^[1-9]\d*$/.test(text))
    fail("--clicks must be a positive whole number.")
  return Number(text)
}

async function stdin() {
  let text = ""
  for await (const chunk of process.stdin) text += chunk
  return text.trim()
}

const need = (value, what) => value ?? fail(`Missing: ${what}`)

const commands = {
  async list() {
    const query = new URLSearchParams({ page: "1", limit: "20" })
    if (rest.length) query.set("search", rest.join(" "))
    const { urls } = await api("GET", `/urls?${query}`)
    show(
      urls,
      urls
        .map(
          (link) =>
            `${String(link.click_count).padStart(6)}  ${shortUrl(link.short_code)}  →  ${link.original_url}`
        )
        .join("\n") || "Nothing found."
    )
  },
  async stats() {
    const code = need(rest[0], "the code")
    if (values.json) {
      const data = await api("GET", `/urls/${at(code)}/analytics`)
      show(data, "")
      return
    }
    const link = await api("GET", `/urls/${at(code)}`)
    show(link, `${shortUrl(link.short_code)}  ${link.click_count} clicks`)
  },
  async edit() {
    const url = need(rest[1], "the new address")
    const link = await api("PUT", `/urls/${at(need(rest[0], "the code"))}`, {
      url,
    })
    show(link, `${shortUrl(link.short_code)}  →  ${link.original_url}`)
  },
  async archive() {
    const link = await api("PATCH", `/urls/${at(need(rest[0], "the code"))}`, {
      archived: true,
    })
    show(link, `${shortUrl(link.short_code)} archived`)
  },
  async delete() {
    await api("DELETE", `/urls/${at(need(rest[0], "the code"))}`)
    show({ deleted: rest[0] }, `${rest[0]} deleted`)
  },
  async qr() {
    const code = need(rest[0], "the code")
    if (!rest[1]) return show({ code }, `${shortUrl(code)}?src=qr`)
    const place = await api("POST", `/urls/${at(code)}/qr-codes`, {
      label: rest.slice(1).join(" "),
    })
    show(place, `${shortUrl(code)}?src=qr&q=${place.key}`)
  },
}

async function shorten() {
  const typed = command === "-" ? await stdin() : command
  if (!typed) fail("Missing: the URL")
  const url = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`
  const link = await api("POST", "/urls", {
    url,
    ...(rest[0] && { shortCode: rest[0] }),
    ...(values.tag && { tags: values.tag }),
    ...(values.project && { project: values.project }),
    ...(values.expires !== undefined && {
      expires_at: expiry(values.expires),
    }),
    ...(values.clicks !== undefined && {
      max_clicks: clicksLimit(values.clicks),
    }),
  })
  show(link, shortUrl(link.short_code))
}

if (Object.hasOwn(commands, command)) await commands[command]()
else if (command === "-" || /[.:/]/.test(command)) await shorten()
else fail(`"${command}" is neither a command nor an address.\n\n${HELP}`)
