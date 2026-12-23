import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { NextRequest } from "next/server"
import {
  DELETE as restDelete,
  GET as restGet,
  PATCH as restPatch,
  POST as restPost,
  PUT as restPut,
} from "@/app/api/[...ts-rest]/route"
import { env } from "@/env"
import { actor } from "@/lib/actor"
import { verifiedCaller } from "@/lib/internal-caller"
import { getMcpMetadataUrl, getMcpRoles, isMcpEnabled } from "@/lib/mcp-auth"
import { type ApiCall, createMcpServer } from "@/lib/mcp-server"

const rest = {
  DELETE: restDelete,
  GET: restGet,
  PATCH: restPatch,
  POST: restPost,
  PUT: restPut,
}

/** Tells MCP clients where to sign in (RFC 9728). */
function unauthorized() {
  return Response.json(
    { error: "Authentication required" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer resource_metadata="${getMcpMetadataUrl()}"`,
      },
    }
  )
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!isMcpEnabled()) {
    return Response.json({ error: "MCP is not enabled" }, { status: 404 })
  }
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return unauthorized()
  const roles = await getMcpRoles(token)
  if (!roles) return unauthorized()
  if (roles.length === 0) {
    return Response.json(
      { error: "Insufficient permissions for this operation" },
      { status: 403 }
    )
  }

  const api: ApiCall = (method, path, body) =>
    actor.run("MCP", () =>
      verifiedCaller.run(roles, () =>
        rest[method](
          new NextRequest(new URL(`/api${path}`, request.url), {
            method,
            ...(body === undefined
              ? {}
              : {
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify(body),
                }),
          })
        )
      )
    )

  // Stateless: serverless instances share no MCP session.
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  })
  await createMcpServer(api, env.DOMAIN || "vigab.cc").connect(transport)
  return transport.handleRequest(request)
}

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } })
}

export { methodNotAllowed as DELETE, methodNotAllowed as GET }
