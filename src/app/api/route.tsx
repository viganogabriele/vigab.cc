import { SCALAR_THEME } from "./scalar-theme"

/**
 * The docs script runs on the origin of the dashboard, so the browser must only
 * accept the exact build we chose. To update it, change both constants together:
 *
 *   npm pack @scalar/api-reference@<version>
 *   tar -xzOf scalar-api-reference-<version>.tgz package/dist/browser/standalone.js \
 *     | openssl dgst -sha384 -binary | base64
 *
 * Then open /api once: with a wrong hash the browser blocks the script and the
 * page stays empty.
 */
const SCALAR_VERSION = "1.89.0"
const SCALAR_INTEGRITY =
  "sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB"

const SCALAR_URL = `https://cdn.jsdelivr.net/npm/@scalar/api-reference@${SCALAR_VERSION}/dist/browser/standalone.js`

const configuration = {
  _integration: "nextjs",
  url: "/openapi.json",
  telemetry: false,
}

// "<" is escaped so that no value can close the inline script.
const inlineConfiguration = JSON.stringify(configuration).replace(
  /</g,
  "\\u003c"
)

const html = `<!doctype html>
<html>
  <head>
    <title>Scalar API Reference</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style type="text/css">${SCALAR_THEME}</style>
  </head>
  <body>
    <div id="app"></div>
    <script src="${SCALAR_URL}" integrity="${SCALAR_INTEGRITY}" crossorigin="anonymous"></script>
    <script type="text/javascript">
      if (!window.Scalar) document.getElementById('app').innerHTML =
        '<p style="font: 16px system-ui; padding: 2rem">The viewer of this page is downloaded from the internet, and it could not be reached. ' +
        'The whole description of the API is in <a href="/openapi.json">/openapi.json</a>, for any OpenAPI viewer.</p>'
    </script>
    <script type="text/javascript">
      window.Scalar?.createApiReference('#app', ${inlineConfiguration})
    </script>
  </body>
</html>`

export function GET() {
  return new Response(html, { headers: { "Content-Type": "text/html" } })
}
