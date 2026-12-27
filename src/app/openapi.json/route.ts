import { generateOpenApi } from "@ts-rest/open-api"
import { SESSION_COOKIE } from "@/lib/auth"
import { contract } from "@/lib/contract"
import { siteName, siteUrl } from "@/lib/site"

export const dynamic = "force-dynamic"

export async function GET() {
  const openapiDocument = generateOpenApi(contract, {
    info: {
      title: `${siteName()} API`,
      version: "1.0.0",
      description:
        "Short links and bio pages. Every operation needs a token or a session.",
    },
    servers: [{ url: `${siteUrl()}/api` }],
    security: [{ ApiToken: [] }, { SessionCookie: [] }],
    components: {
      securitySchemes: {
        ApiToken: {
          type: "http",
          scheme: "bearer",
          description: "Token created in the dashboard, limited to its scopes",
        },
        SessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: SESSION_COOKIE,
        },
      },
    },
  })

  return new Response(JSON.stringify(openapiDocument), {
    headers: {
      "Content-Type": "application/json",
    },
  })
}
