import { env } from "@/env"

export const dynamic = "force-dynamic"

/**
 * Lets phones install the dashboard. Installed on Android, it is among the apps
 * a page can be shared to, which opens the form for a new link.
 */
export function GET() {
  return Response.json(
    {
      name: `${env.DOMAIN} links`,
      short_name: env.DOMAIN,
      start_url: "/admin",
      scope: "/",
      display: "standalone",
      background_color: "#0b0c10",
      theme_color: "#0b0c10",
      icons: [192, 512].map((size) => ({
        src: `/icon-${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "any",
      })),
      share_target: {
        action: "/admin",
        method: "GET",
        params: { title: "title", text: "text", url: "new" },
      },
      shortcuts: [{ name: "New short link", url: "/admin?new=" }],
    },
    { headers: { "Content-Type": "application/manifest+json" } }
  )
}
