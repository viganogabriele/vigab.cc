import { generateOpenApi } from "@ts-rest/open-api"
import { env } from "@/env"
import { contract } from "@/lib/contract"

const openapiDocument = generateOpenApi(contract, {
  info: {
    title: `${env.DOMAIN} API`,
    version: "1.0.0",
    description: `${env.DOMAIN} Short URLs - Authenticated Service API`,
  },
  servers: [{ url: `https://${env.DOMAIN}/api` }],
  security: [{ SessionCookie: [] }],
  components: {
    securitySchemes: {
      SessionCookie: {
        type: "apiKey",
        in: "cookie",
        name: "vigab_cc_session",
      },
    },
  },
})

export async function GET() {
  return new Response(JSON.stringify(openapiDocument), {
    headers: {
      "Content-Type": "application/json",
    },
  })
}
