import { getOIDCConfig } from "@/lib/auth"
import { getMcpResource, MCP_SCOPES } from "@/lib/mcp-auth"
import { siteName } from "@/lib/site"

export const dynamic = "force-dynamic"

export function GET() {
  const config = getOIDCConfig()
  if (!config) return new Response("Not Found", { status: 404 })
  return Response.json(
    {
      resource: getMcpResource(),
      resource_name: siteName(),
      authorization_servers: [config.url.replace(/\/$/, "")],
      bearer_methods_supported: ["header"],
      scopes_supported: MCP_SCOPES,
    },
    { headers: { "Access-Control-Allow-Origin": "*" } }
  )
}
