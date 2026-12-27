# MCP server

AI agents can manage links and the bio pages through `https://<DOMAIN>/api/mcp`
(Streamable HTTP).

**It needs an OpenID Connect provider.** The agent opens a sign-in page, and the
person who signs in gives it the same roles they have in the dashboard. The password
of a site without a provider does not work here, and neither do API tokens: this is
on purpose, so that every agent acts as a person with an account. The provider must
be able to issue access tokens for the address of the server (the `resource`
parameter of OAuth) and accept the clients below. It is in use with Pocket ID; other
providers were not tried. Without one, agents and scripts can use the REST API with
an API token.

One-time setup in [Pocket ID](https://pocket-id.org/docs/guides/apis):

1. Under **Configuration → Features**, turn on **APIs** and **Client ID
   metadata documents**.
2. Under **Configuration → OIDC → Allowed metadata document URLs**, add the
   URL of each client you use:

   | Client | Metadata document URL |
   | --- | --- |
   | Claude Code | `https://claude.ai/oauth/claude-code-client-metadata` |
   | claude.ai and Claude apps | `https://claude.ai/oauth/mcp-oauth-client-metadata` |
   | Codex | `https://chatgpt.com/oauth/codex/client.json` |
   | Antigravity | `https://antigravity.google/oauth/client-metadata.json` |
   | VS Code | `https://vscode.dev/oauth/client-metadata.json` |
   | OpenCode | `https://opencode.ai/oauth/opencode/client.json` |

3. Under **APIs**, add an API with resource URI `https://<DOMAIN>/api/mcp` and a
   permission with key `mcp`.
4. Give those clients access to the API **on behalf of people**, with the `mcp`
   permission: either one by one on its **Metadata documents** tab, or with
   **Allow all metadata document clients**, which covers every URL allowed in
   step 2.

Then add the server to your agent and sign in (replace
`links.example.com` with your domain; `links` is a name you choose).

**Claude Code**

```bash
claude mcp add --transport http --scope user links https://links.example.com/api/mcp
claude mcp login links               # over SSH or on a VM: add --no-browser
```

**claude.ai and Claude apps:** add `https://links.example.com/api/mcp` as a custom
connector.

**Codex**

```bash
codex mcp add links --url https://links.example.com/api/mcp
codex mcp login links                # over SSH or on a VM: add --no-browser
```

**Antigravity**

```bash
agy mcp add links https://links.example.com/api/mcp
```

Then open `agy`, type `/mcp`, select `links` and choose **Authenticate**. To
edit the file yourself, add this under `mcpServers` in
`~/.gemini/config/mcp_config.json`:

```json
"links": { "serverUrl": "https://links.example.com/api/mcp" }
```

**OpenCode**

```bash
opencode mcp add --url https://links.example.com/api/mcp --global links
opencode mcp auth links
```

**VS Code:** run **MCP: Add Server** from the Command Palette, choose **HTTP**
and enter `https://links.example.com/api/mcp`.

## Clients without a metadata document

Pocket ID does not register clients by itself, so create one for them:

1. Add a **public** OIDC client with PKCE and the callback URL
   `http://localhost:3334/oauth/callback`, and choose who can sign in to it.
2. On the API, give that client access **on behalf of people**, with `mcp`.
3. Run it through [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) as a
   local (stdio) server, with your client ID:

```bash
npx -y mcp-remote@0.19.0 https://links.example.com/api/mcp 3334 \
  --static-oauth-client-info '{"client_id":"<client-id>"}'
```
