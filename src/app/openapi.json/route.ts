import { generateOpenApi } from "@ts-rest/open-api"
import { env } from "@/env"
import { contract } from "@/lib/contract"

export const dynamic = "force-dynamic"

let cached: { domain: string; json: string } | null = null

function openApiJson(domain: string): string {
  if (cached?.domain === domain) return cached.json
  const json = JSON.stringify(
    generateOpenApi(contract, {
      info: {
        title: `${domain} API`,
        version: "1.0.0",
        description: `${domain} Short URLs - Authenticated Service API`,
      },
      servers: [{ url: `https://${domain}/api` }],
      security: [{ ApiToken: [] }, { SessionCookie: [] }],
      components: {
        securitySchemes: {
          ApiToken: {
            type: "http",
            scheme: "bearer",
            description:
              "Token created in the dashboard, limited to its scopes",
          },
          SessionCookie: {
            type: "apiKey",
            in: "cookie",
            name: "vigab_cc_session",
          },
        },
      },
    })
  )
  cached = { domain, json }
  return json
}

export async function GET() {
  return new Response(openApiJson(env.DOMAIN || "vigab.cc"), {
    headers: {
      "Content-Type": "application/json",
    },
  })
}
