export const EMBED_PROVIDERS = [
  "YouTube",
  "Spotify",
  "Cal.com",
  "Calendly",
  "Vimeo",
  "Twitch",
  "SoundCloud",
  "Apple Music",
  "Apple Podcasts",
  "Google Maps",
  "OpenStreetMap",
  "CodePen",
  "Figma",
  "Google Slides",
] as const

export type BioEmbed = {
  provider: (typeof EMBED_PROVIDERS)[number]
  /** Address of the iframe, always on the provider's own host. */
  src: string
  shape: "video" | "audio" | "list" | "booking" | "map" | "board"
}

const PLAIN_ID = /^[\w-]{1,80}$/

/** The place of a Google Maps address: its name, else its coordinates. */
function googlePlace(url: URL, path: string[]): string | null {
  const [, kind, name] = path
  const words = (text: string | undefined) => {
    try {
      return decodeURIComponent((text ?? "").replace(/\+/g, " ")).trim()
    } catch {
      return ""
    }
  }
  if (kind === "place" || kind === "search") {
    if (words(name)) return words(name)
  }
  const at = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
  return (
    url.searchParams.get("q") ||
    url.searchParams.get("query") ||
    (at && `${at[1]},${at[2]}`)
  )
}

/** The small map OpenStreetMap makes for other sites, with its marker. */
function openStreetMap(url: URL): string | null {
  const hash = url.hash.match(
    /map=(\d+)(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/
  )
  const marker = [
    url.searchParams.get("mlat"),
    url.searchParams.get("mlon"),
  ].map((value) => (value ? Number(value) : Number.NaN))
  const [lat, lon] = marker.every(Number.isFinite)
    ? marker
    : [Number(hash?.[2]), Number(hash?.[3])]
  if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) return null
  // Half the width of the map in degrees; it halves with every zoom level.
  const half = 360 / 2 ** Math.min(18, Math.max(2, Number(hash?.[1] ?? 16)))
  const box = [lon - half, lat - half / 2, lon + half, lat + half / 2]
    .map((value) => value.toFixed(5))
    .join(",")
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(box)}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lon}`)}`
}

/** The player, map or calendar behind a link, or null without one. */
export function parseEmbed(raw: string | null | undefined): BioEmbed | null {
  let url: URL
  try {
    url = new URL(raw ?? "")
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.port || url.username) return null
  const host = url.hostname.replace(/^(www|m|music)\.(?!apple\.)/, "")
  const path = url.pathname.split("/").filter(Boolean)

  if (host === "youtube.com" || host === "youtu.be") {
    const player = "https://www.youtube-nocookie.com/embed/"
    const video =
      host === "youtu.be"
        ? path[0]
        : path[0] === "watch"
          ? url.searchParams.get("v")
          : ["shorts", "live", "embed"].includes(path[0])
            ? path[1]
            : null
    if (video && /^[\w-]{11}$/.test(video))
      return {
        provider: "YouTube",
        src: `${player}${video}?autoplay=1`,
        shape: "video",
      }
    const list = path[0] === "playlist" ? url.searchParams.get("list") : null
    return list && /^[\w-]{10,64}$/.test(list)
      ? {
          provider: "YouTube",
          src: `${player}videoseries?list=${list}`,
          shape: "video",
        }
      : null
  }

  if (host === "open.spotify.com") {
    // Shared links can start with the language, as in /intl-it/track/…
    const [type, id] = path[0]?.startsWith("intl-") ? path.slice(1) : path
    if (
      !/^(track|episode|album|playlist|artist|show)$/.test(type ?? "") ||
      !/^[a-zA-Z\d]{16,32}$/.test(id ?? "")
    )
      return null
    return {
      provider: "Spotify",
      src: `https://open.spotify.com/embed/${type}/${id}`,
      shape: type === "track" || type === "episode" ? "audio" : "list",
    }
  }

  if (/^([\w-]+\.)?cal\.com$/.test(host) && path.length)
    return {
      provider: "Cal.com",
      // Their /embed address stays blank without their script.
      src: `https://${url.hostname}/${path.join("/")}`,
      shape: "booking",
    }

  if (
    host === "calendly.com" &&
    path.length &&
    path.every((part) => PLAIN_ID.test(part))
  )
    return {
      provider: "Calendly",
      src: `https://calendly.com/${path.join("/")}?hide_gdpr_banner=1`,
      shape: "booking",
    }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const at = path.findIndex((part) => /^\d{5,12}$/.test(part))
    if (at < 0) return null
    // Unlisted videos carry a key after their number.
    const key = url.searchParams.get("h") ?? path[at + 1]
    return {
      provider: "Vimeo",
      src: `https://player.vimeo.com/video/${path[at]}?autoplay=1&dnt=1${key && /^[a-f\d]{6,20}$/.test(key) ? `&h=${key}` : ""}`,
      shape: "video",
    }
  }

  if (host === "twitch.tv" || host === "clips.twitch.tv") {
    // `EmbedCard` adds the `parent` that Twitch asks for.
    const [first, second, third] = path
    const query =
      host === "clips.twitch.tv" || second === "clip"
        ? null
        : first === "videos" && /^\d+$/.test(second ?? "")
          ? `video=${second}`
          : path.length === 1 && /^\w{3,25}$/.test(first)
            ? `channel=${first}`
            : null
    const clip = host === "clips.twitch.tv" ? first : third
    if (query)
      return {
        provider: "Twitch",
        src: `https://player.twitch.tv/?${query}`,
        shape: "video",
      }
    return clip && PLAIN_ID.test(clip)
      ? {
          provider: "Twitch",
          src: `https://clips.twitch.tv/embed?clip=${clip}`,
          shape: "video",
        }
      : null
  }

  if (
    host === "soundcloud.com" &&
    path.length >= 2 &&
    path.length <= 3 &&
    path.every((part) => PLAIN_ID.test(part))
  )
    return {
      provider: "SoundCloud",
      src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com/${path.join("/")}`)}&auto_play=true`,
      shape: path[1] === "sets" ? "list" : "audio",
    }

  if (host === "music.apple.com" || host === "podcasts.apple.com") {
    const music = host === "music.apple.com"
    const [country, kind] = path
    if (
      !/^[a-z]{2}$/.test(country ?? "") ||
      !/^(album|song|playlist|podcast)$/.test(kind ?? "") ||
      path.length < 3
    )
      return null
    const song = url.searchParams.get("i")
    const one = !!song && /^\d+$/.test(song)
    return {
      provider: music ? "Apple Music" : "Apple Podcasts",
      src: `https://embed.${host}/${path.map((part) => encodeURIComponent(decodeText(part))).join("/")}${one ? `?i=${song}` : ""}`,
      shape: one || kind === "song" ? "audio" : "list",
    }
  }

  if (
    /^(maps\.)?google\.[a-z.]{2,6}$/.test(host) &&
    (host.startsWith("maps.") || path[0] === "maps")
  ) {
    const place = googlePlace(
      url,
      path[0] === "maps" ? path : ["maps", ...path]
    )
    return place
      ? {
          provider: "Google Maps",
          src: `https://maps.google.com/maps?q=${encodeURIComponent(place.slice(0, 200))}&output=embed`,
          shape: "map",
        }
      : null
  }

  if (host === "openstreetmap.org") {
    const src = openStreetMap(url)
    return src ? { provider: "OpenStreetMap", src, shape: "map" } : null
  }

  if (host === "codepen.io") {
    const [user, kind, id] = path
    return ["pen", "full", "details", "embed"].includes(kind) &&
      PLAIN_ID.test(user) &&
      /^[a-zA-Z]{4,40}$/.test(id ?? "")
      ? {
          provider: "CodePen",
          src: `https://codepen.io/${user}/embed/${id}?default-tab=result`,
          shape: "board",
        }
      : null
  }

  if (
    host === "figma.com" &&
    /^(design|file|proto|board|slides|deck)$/.test(path[0] ?? "") &&
    /^[a-zA-Z\d]{15,40}$/.test(path[1] ?? "")
  ) {
    const node = url.searchParams.get("node-id")
    return {
      provider: "Figma",
      src: `https://embed.figma.com/${path[0]}/${path[1]}?embed-host=share${node && /^[\d:-]{1,30}$/.test(node) ? `&node-id=${node}` : ""}`,
      shape: "board",
    }
  }

  if (
    host === "docs.google.com" &&
    path[0] === "presentation" &&
    path[1] === "d"
  ) {
    const id = path[2] === "e" ? `e/${path[3]}` : path[2]
    return /^(e\/)?[\w-]{20,100}$/.test(id ?? "")
      ? {
          provider: "Google Slides",
          src: `https://docs.google.com/presentation/d/${id}/embed`,
          shape: "board",
        }
      : null
  }
  return null
}

function decodeText(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
