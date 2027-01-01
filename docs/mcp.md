# MCP server

AI agents can manage links and the bio page through `https://<DOMAIN>/api/mcp`
(Streamable HTTP). Sign-in goes through your OIDC provider, and the signed-in
user gets the same roles as in the dashboard.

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

Then add the server to your agent and sign in (replace `vigab.cc` with your
domain).

**Claude Code**

```bash
claude mcp add --transport http --scope user vigab https://vigab.cc/api/mcp
claude mcp login vigab               # over SSH or on a VM: add --no-browser
```

**claude.ai and Claude apps:** add `https://vigab.cc/api/mcp` as a custom
connector.

**Codex**

```bash
codex mcp add vigab --url https://vigab.cc/api/mcp
codex mcp login vigab                # over SSH or on a VM: add --no-browser
```

**Antigravity**

```bash
agy mcp add vigab https://vigab.cc/api/mcp
```

Then open `agy`, type `/mcp`, select `vigab` and choose **Authenticate**. To
edit the file yourself, add this under `mcpServers` in
`~/.gemini/config/mcp_config.json`:

```json
"vigab": { "serverUrl": "https://vigab.cc/api/mcp" }
```

**OpenCode**

```bash
opencode mcp add --url https://vigab.cc/api/mcp --global vigab
opencode mcp auth vigab
```

**VS Code:** run **MCP: Add Server** from the Command Palette, choose **HTTP**
and enter `https://vigab.cc/api/mcp`.

## Uploading images

An agent with a shell does not need to write a picture as base64. It calls
`create_bio_upload` and runs the command it gets, with the path of the file:

```bash
curl -sS --fail-with-body -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/octet-stream' \
  --data-binary '@/path/to/photo.png' 'https://vigab.cc/api/bio-upload'
# {"url":"/bio-assets/u-….webp"}
```

- The token uploads one image, once, within 10 minutes, and opens nothing else.
  It is signed with `SESSION_SECRET`; without a real one the tool answers 503.
- The file can be a PNG, JPEG or WebP of at most 4 MiB and 16.7 megapixels.
- Pictures over 1400 pixels per side or 1 MiB become a smaller WebP, never
  cropped and still transparent. Those with metadata, such as the place of a
  photo, are converted too, to remove it.
- A picture that no page uses is deleted after a day.

Scripts get the same permission from `POST /api/bio/uploads`, with an API token.

## Clients without a metadata document

Pocket ID does not register clients by itself, so create one for them:

1. Add a **public** OIDC client with PKCE and the callback URL
   `http://localhost:3334/oauth/callback`, and choose who can sign in to it.
2. On the API, give that client access **on behalf of people**, with `mcp`.
3. Run it through [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) as a
   local (stdio) server, with your client ID:

```bash
npx -y mcp-remote@0.19.0 https://vigab.cc/api/mcp 3334 \
  --static-oauth-client-info '{"client_id":"<client-id>"}'
```
