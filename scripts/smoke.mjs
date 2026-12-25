/**
 * Checks a whole installation from the outside, as someone who just followed
 * the README: the first setup, a link, its redirect, a restart, a lost
 * password. It runs in a folder with only `compose.yaml` and an empty project:
 *
 *   VERSION=<tag of the image> node <repository>/scripts/smoke.mjs
 *
 * It leaves everything running; `docker compose down -v` removes it.
 */
import { execFileSync } from "node:child_process"

const base = process.env.BASE_URL ?? "http://localhost:6111"
const username = "ada"
let password = "a long enough password"
let cookie = ""

const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  })

function check(what, ok, details = "") {
  if (!ok) throw new Error(`${what}: ${details}`)
  console.log(`ok  ${what}`)
}

const get = (path, headers = {}) =>
  fetch(base + path, { redirect: "manual", headers })

/**
 * Send a form of /admin as its script does. The name of the action is only in
 * the scripts of the page, after the name of the function.
 */
async function submit(action, fields) {
  const page = await (await get("/admin")).text()
  let id
  const files = new Set(page.match(/static\/chunks\/[\w.~-]+\.js/g))
  for (const file of files) {
    const script = await (await get(`/_next/${file}`)).text()
    id ??= script.match(new RegExp(`"([0-9a-f]{42})"[^"]*"${action}"`))?.[1]
  }
  if (!id) throw new Error(`/admin does not offer ${action}`)
  const body = new FormData()
  for (const [name, value] of Object.entries(fields))
    body.append(`_1_${name}`, value)
  body.append("0", '[{"error":null},"$K1"]')
  const response = await fetch(`${base}/admin`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, Accept: "text/x-component", "Next-Action": id },
    body,
  })
  const session = response.headers
    .getSetCookie()
    .find((line) => line.startsWith("links_session="))
  return { status: response.status, text: await response.text(), session }
}

async function healthy() {
  for (let i = 0; i < 90; i++) {
    const response = await get("/api/health").catch(() => null)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`The site did not start:\n${compose("logs", "--tail=50")}`)
}

const setupCodes = () =>
  compose("logs", "--no-log-prefix", "app").match(
    /\b(?:[2-9A-Z]{4}-){3}[2-9A-Z]{4}\b/g
  )

async function waitForClicks(minimum) {
  let count = 0
  for (let i = 0; i < 25; i++) {
    const response = await get("/api/urls/menu", { Cookie: cookie })
    if (response.status === 200) {
      ;({ click_count: count } = await response.json())
      if (count >= minimum) return count
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return count
}

compose("up", "-d", "--wait", "--wait-timeout", "120")
await healthy()
check(
  "a new site says that it works",
  (await (await get("/")).text()).includes("installed and running")
)

const [code] = setupCodes() ?? []
check("the log has the setup code", code)
const account = { username, password, repeat: password }
const guess = await submit("createAccount", {
  ...account,
  code: "ABCD-EFGH-JKMN-PQRS",
})
check(
  "a wrong code makes no account",
  !guess.session && guess.text.includes("not the setup code"),
  guess.status
)
const setup = await submit("createAccount", { ...account, code })
check(
  "the code makes the account",
  setup.status === 303 && setup.session,
  setup.status
)
check(
  "the cookie fits the address",
  /;\s*secure/i.test(setup.session) === base.startsWith("https:"),
  setup.session.replace(/=[^;]*/, "=…")
)
cookie = setup.session.split(";")[0]

const link = { url: "https://example.com/menu", shortCode: "menu" }
const create = (headers) =>
  fetch(`${base}/api/urls`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base, ...headers },
    body: JSON.stringify(link),
  })
check("the API is closed without a session", (await create({})).status === 401)
const created = await create({ Cookie: cookie })
check("the session makes a link", created.status === 201, created.status)
const opens = async () => {
  const response = await get("/menu", { "User-Agent": "Mozilla/5.0 smoke" })
  return (
    response.status === 307 && response.headers.get("location") === link.url
  )
}
check("the link opens", await opens())
const beforeRestart = await waitForClicks(1)
check(
  "the click was recorded before restart",
  beforeRestart >= 1,
  beforeRestart
)

compose("down")
compose("up", "-d", "--wait", "--wait-timeout", "120")
await healthy()
check("the link still opens after a restart", await opens())
const kept = await get("/api/urls/menu", { Cookie: cookie })
check("the session is still valid", kept.status === 200, kept.status)
const afterRestart = await waitForClicks(2)
check("the clicks were counted", afterRestart >= 2, afterRestart)
check("there is no setup code any more", !setupCodes())

const wrong = await submit("signIn", { username, password: `${password}!` })
check(
  "a wrong password stays out",
  !wrong.session && wrong.text.includes("Wrong username")
)
const again = await submit("signIn", { username, password })
check(
  "the password signs in",
  again.status === 303 && again.session,
  again.status
)

const reset = compose(
  "exec",
  "-T",
  "app",
  "node",
  "scripts/admin.ts",
  "reset-password"
)
password = reset.match(/Password: (\S+)/)?.[1]
check("the command line resets the password", password)
check(
  "which ends the old session",
  (await get("/api/urls/menu", { Cookie: cookie })).status === 401
)
const afterReset = await submit("signIn", { username, password })
check(
  "and the new one signs in",
  afterReset.status === 303 && afterReset.session,
  afterReset.status
)
const newCookie = afterReset.session.split(";")[0]
check(
  "and the new session opens the API",
  (await get("/api/urls/menu", { Cookie: newCookie })).status === 200
)
