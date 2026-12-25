<p align="center">
  <a href="https://vigab.cc">
    <img src="docs/media/hero.webp" alt="The vigab.cc dashboard, a bio page on desktop and another one on a phone" width="100%">
  </a>
</p>

<h1 align="center">vigab.cc</h1>

<p align="center">
  <b>The self-hosted URL shortener that is also your link-in-bio.</b><br>
  Every card on your page is a short link you control: change it once, and it changes everywhere.
</p>

<p align="center">
  <a href="https://github.com/viganogabriele/vigab.cc/actions/workflows/test.yml"><img src="https://github.com/viganogabriele/vigab.cc/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="https://github.com/viganogabriele/vigab.cc/actions/workflows/build.yml"><img src="https://github.com/viganogabriele/vigab.cc/actions/workflows/build.yml/badge.svg?branch=main" alt="Container image"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0"></a>
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> |
  <a href="https://vigab.cc"><b>See it live</b></a> |
  <a href="#a-page-people-remember"><b>Themes</b></a> |
  <a href="#links-that-do-more-than-redirect"><b>Links</b></a> |
  <a href="#built-for-agents-and-scripts"><b>Agents</b></a> |
  <a href="#how-it-compares"><b>Comparison</b></a> |
  <a href="docs/self-hosting.md"><b>Self-hosting</b></a>
</p>

## Quick start

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose 2.24
or newer.

```bash
mkdir links && cd links
curl -fsSLO https://raw.githubusercontent.com/viganogabriele/vigab.cc/main/compose.yaml
docker compose up -d
docker compose logs app
```

After a few seconds the log shows a **setup code**. Open
[localhost:6111/admin](http://localhost:6111/admin), type it, choose a username and a password, and make your first link. There is
nothing else to configure: the database, its tables and all the secrets are made at
the first start, and stay when you restart or upgrade.

**On your own domain**, with a certificate that renews itself, write two lines in a
file named `.env` next to `compose.yaml`, then run `docker compose up -d` again:

```env
DOMAIN=links.example.com
COMPOSE_PROFILES=https
```

The [self-hosting guide](docs/self-hosting.md) has the other ways: a local network
without HTTPS, a proxy you already have, plain Docker, Node.js without Docker,
Coolify and similar, and Vercel. Your name, logo and privacy details are in the
[settings](docs/configuration.md), and you can sign in with a password or with
[your own identity provider](docs/sign-in.md).

## Why it is different

Most people run two services: one shortens links, the other hosts the page in
their profile. Neither knows about the other, so you update every address twice
and never see the whole picture.

In vigab.cc they are the same thing. A card on your bio page points to a short
link, not to a pasted URL:

- **Change a destination once.** The card, every alias and every printed QR code
  follow.
- **Let a link expire.** Its card leaves the page by itself, unless you gave the link
  a fallback.
- **Look at one number.** Clicks from the page, from QR codes and from each alias
  are counted apart, and add up in one place.
- **Ask your agent.** Claude, Codex or VS Code can do all of this through the
  built-in MCP server, with your own permissions.

All of it is one Next.js app and one PostgreSQL database. No Redis, no analytics
vendor, no per-click pricing.

<table align="center">
  <tr>
    <td align="center" width="200"><h3>34</h3>themes</td>
    <td align="center" width="200"><h3>16</h3>3D objects in plain CSS</td>
    <td align="center" width="200"><h3>56</h3>tools for your agent</td>
    <td align="center" width="200"><h3>0</h3>tracking cookies</td>
  </tr>
</table>

## A page people remember

34 themes that differ in structure, not only in color. Each one is a starting
point: mix 24 backgrounds, 20 card styles, 11 fonts and 4 header layouts, or give a
single card its own look, on every screen or only on phones or tablets.

<p align="center">
  <img src="docs/media/themes-reel.webp" alt="The same bio page in twelve themes, one after the other" width="100%">
</p>

<details>
<summary><b>See all 34 themes side by side</b></summary>
<br>
<img src="docs/media/themes.webp" alt="The same bio page in all 34 themes" width="100%">
</details>

The phone, the cube and the record are not images or WebGL. They are three of sixteen 3D
objects drawn in CSS, with the cover of your link on them.

### Cards you can play with

A 3D carousel to spin, a globe that shows where you are, a before and after to drag
and silver foil to scratch.

<p align="center">
  <img src="docs/media/play.webp" alt="A bio page: the carousel and the globe are spun, the slider is dragged and the foil is scratched" width="100%">
</p>

- **Blocks for real content:** links, social icons, text, galleries, questions, price
  lists, events with a calendar file, countdowns, QR codes to scan, work experience,
  GitHub contributions, a terminal, the latest entries of a feed, and players,
  calendars and maps that contact the provider only after a click.
- **More than one page:** a main one at `/` and others such as `/cv`, each in one or
  two languages, with a menu, a search, scheduled cards, and cards that only some
  visitors see (`?via=stage`).
- **Pages that move:** the pressed card opens into the next page, or pick a cube, a
  flip, a circle, a slide and three more. Reduced motion is respected, and a device
  that cannot keep up gets a lighter page by itself.
- **Made to be shared:** press the photo to show the QR code of the page, in its
  colors. There is also a drawn preview image and an optional contact card.

### Edit it while you look at it

Click anything on the preview to change it, drag cards to move them and pull a corner
to resize them, for phones, tablets and desktops. Undo covers every step, and nothing
is public until you save. Share a private draft, publish at a date, preview an older
version before going back to it, and keep your pages in project folders.

<p align="center">
  <img src="docs/media/editor.webp" alt="The bio editor: themes on the left, a live preview of the page on the right" width="100%">
</p>

## Links that do more than redirect

<p align="center">
  <img src="docs/media/controls.webp" alt="Three dialogs: the options of a link, its statistics, and its QR code" width="100%">
</p>

| | |
| --- | --- |
| **Aliases** | As many names as you want for one link, each with its own count. Promote one to primary at any time. |
| **Availability** | Online for an hour, until tonight or between two dates. Type `tomorrow 18:00` or `+3d`. |
| **Limits and passwords** | One-time links, click limits, passwords, and a fallback destination for when the link is closed. |
| **Destination rules** | Send visitors elsewhere by country, device, language, day and hour, or split them between versions. |
| **Paths and domains** | Codes such as `/events/2027`, and more domains for the same links. |
| **Projects and history** | Group links, change many at once, and undo any change or deletion for a year. |
| **Social cards** | Your own title, description and image in chats and on social networks. |
| **QR codes** | 8 ready looks or your own, with frames, gradients and a logo, as PNG, SVG, PDF or sheets of labels. One code for each place, counted apart. Also for Wi-Fi, contacts and messages. |
| **Preview** | Add `+` to any short URL to see where it goes before opening it. |
| **Broken links** | A daily check marks destinations that stopped answering, and can send visitors to a spare address. |
| **Messages and webhooks** | Slack, Discord, Telegram, ntfy or signed JSON when a link breaks, ends or grows. |
| **Reports and conversions** | Compare periods and projects, share a read-only report, and count what happens after the click. |
| **Insights** | Every link together, next to the period before: clicks, visitors, QR scans, bio visits and the most clicked. |
| **Import and export** | Links as CSV, also from Bitly, Short.io, Dub, Rebrandly and YOURLS. Statistics as CSV, or as one JSON file ready for an AI. |
| **From anywhere** | A browser extension, a command line, Raycast and phone shortcuts: see [`tools`](tools/README.md). |

### Statistics without surveillance

You see clicks, estimated unique visitors, countries, referring sites and devices.
Visitors get no cookies and no fingerprinting. IP addresses and User-Agents are never
written to the database: a keyed hash that changes every day recognizes repeat
visits, and is deleted within 48 hours
([details](docs/self-hosting.md#security)).

## Built for agents and scripts

The MCP server has 56 tools that cover links, statistics and bio pages. It signs in
through your own identity provider, so an agent gets exactly the role of the person
using it. This is the one part that a password is not enough for: it needs a
provider such as [Pocket ID](https://pocket-id.org).

```bash
claude mcp add --transport http --scope user links https://<your-domain>/api/mcp
```

Then ask in plain words:

> *Shorten this PDF as `/menu`, keep it online until Sunday, and put it first on my
> bio page.*

[Setup for Claude, Codex, VS Code, Antigravity and OpenCode](docs/mcp.md)

For everything else there is a typed REST API, with interactive docs at `/api`, an
OpenAPI document at `/openapi.json`, and tokens limited to the scopes you choose:

```bash
curl https://<your-domain>/api/urls \
  -H "Authorization: Bearer $SHORTENER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/menu.pdf", "shortCode": "menu", "max_clicks": 100}'
```

## How it compares

| | vigab.cc | [Dub](https://github.com/dubinc/dub) | [Shlink](https://github.com/getshlink/shlink) | [Kutt](https://github.com/thedevs-network/kutt) | [Sink](https://github.com/miantiao-me/Sink) | [LinkStack](https://github.com/LinkStackOrg/LinkStack) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Short links | ✅ | ✅ | ✅ | ✅ | ✅ | – |
| Bio pages | ✅ | – | – | – | – | ✅ |
| Expiry dates | ✅ | ✅ | ✅ | ✅ | ✅ | – |
| Click limits | ✅ | – | ✅ | – | – | – |
| Passwords | ✅ | ✅ | – | ✅ | ✅ | – |
| Country and device rules | ✅ | ✅ | ✅ | – | ✅ | – |
| Custom social cards | ✅ | ✅ | – | – | ✅ | – |
| MCP server | ✅ | ✅ | – | – | ✅ | – |
| Runs on | Node.js, PostgreSQL | Vercel, PlanetScale, Upstash, Tinybird¹ | PHP, SQL database | Node.js, SQL database | Cloudflare | PHP |

Built-in features, checked in the public source code and documentation of each
project in December 2026. ¹ As in Dub's own self-hosting guide. Something wrong or
out of date? Please open an issue.

**When to pick something else.** vigab.cc is made for one owner or a small team.
Choose Dub for large teams and marketing integrations, Shlink or Kutt for many
domains with separate owners, and Sink to run entirely on Cloudflare.

## Under the hood

```mermaid
flowchart LR
  V([Visitor]) --> R["/code"] --> C[(Data Cache)] --> D([Destination])
  R -. after the response .-> A[Analytics]
  V --> B["Bio page"] -- cards are short links --> R
  U([You]) --> W[Dashboard] --> API
  G([Your agent]) --> M[MCP server] --> API[Typed REST API]
  A --> P[(PostgreSQL)]
  API --> P
  C -. on a miss .-> P
```

| Area | Choice |
| --- | --- |
| App | Next.js 15, React 19, TypeScript, Tailwind CSS, shadcn/ui |
| API | ts-rest and Zod: one contract for validation, handlers and OpenAPI |
| Data | PostgreSQL with plain SQL: no ORM, one idempotent schema |
| Sign-in | A password, or OpenID Connect with PKCE and roles; encrypted session cookies |
| Tests | Vitest against a real PostgreSQL engine (PGlite) |

Statistics are written after the redirect has been sent, so they never slow a visitor
down. Without a configured sign-in, the dashboard and the API stay closed
while your public links keep working.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md)
explains how to run the app on your computer and what to check before a pull
request, and [`CLAUDE.md`](CLAUDE.md) describes the architecture, for people as much
as for coding agents. Found a security problem? Please follow
[SECURITY.md](SECURITY.md) instead of opening an issue.

If vigab.cc replaces a subscription for you, a star helps others find it.

## Credits

vigab.cc started from the URL shortener by [Tommaso Morganti](https://github.com/toto04)
and the version made for [PoliNetwork](https://github.com/PoliNetworkOrg/polinet.cc).
It is maintained and expanded by [Gabriele Viganò](https://github.com/viganogabriele),
with Claude and Codex as tools: product direction, reviews and responsibility stay
with the maintainer.

## License

[AGPL-3.0](LICENSE). You can use, change and host it, also for money. If you change it
and let other people use it over a network, offer them the source code of your
version: `SOURCE_URL` is the link they see for it. What came from earlier projects,
and the fonts, icons and data by others, is listed with its own terms in
[NOTICE](NOTICE).
