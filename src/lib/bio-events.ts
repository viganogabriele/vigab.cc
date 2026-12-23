import { env } from "@/env"
import { actor } from "./actor"
import { bioPath } from "./bio-seo"
import { notify } from "./webhook-service"

/** Tell the webhooks that visitors can now open a page. */
export function notifyPublished(slug: string | null) {
  const by = actor.getStore()
  notify("bio.published", () => ({
    text: `The bio page ${bioPath(slug)} is online${by ? `, published by ${by}` : ""}.`,
    url: `https://${env.DOMAIN}${bioPath(slug)}`,
    data: { slug, by: by || null },
  }))
}
