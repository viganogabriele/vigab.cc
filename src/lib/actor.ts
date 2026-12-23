import { AsyncLocalStorage } from "node:async_hooks"
import type { PoolClient } from "pg"
import type { AuthContext } from "./auth"

/** Who is making a change, for the history of links and bio pages. */
export const actor = new AsyncLocalStorage<string>()

/** Name of a signed-in person, as the history shows it. */
export function actorName(auth: AuthContext): string {
  if (!auth.authenticated) return ""
  const { name, email } = auth.userInfo ?? {}
  return (name || email || "").slice(0, 140)
}

/** Start a transaction whose changes are recorded under the current actor. */
export async function beginAsActor(client: PoolClient): Promise<void> {
  await client.query("BEGIN")
  const name = actor.getStore()
  if (name)
    await client.query("SELECT set_config('vigab.actor', $1, TRUE)", [name])
}
