import {
  Anton,
  Bricolage_Grotesque,
  DM_Sans,
  Fraunces,
  Instrument_Serif,
  JetBrains_Mono,
  Nunito,
  Poppins,
  Red_Hat_Text,
  Space_Grotesk,
  Space_Mono,
  Unbounded,
} from "next/font/google"

// Self-hosted at build time. Without preload, a visitor only downloads the
// font the page is set to.
const grotesk = Space_Grotesk({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-grotesk",
})
const rounded = Nunito({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-rounded",
})
const serif = Fraunces({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-serif",
})
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-display",
})
const mono = JetBrains_Mono({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-mono",
})

const wide = Unbounded({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-wide",
})
const condensed = Anton({
  weight: "400",
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-condensed",
})
const elegant = Instrument_Serif({
  weight: "400",
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-elegant",
})

// The typefaces of the Network theme: titles, everything else, names of cards.
const networkTitle = DM_Sans({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-network",
})
const networkText = Red_Hat_Text({
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-network-text",
})
const networkCard = Poppins({
  weight: "400",
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-network-card",
})

// The small labels next to Space Grotesk, which was drawn from it.
const technical = Space_Mono({
  weight: "400",
  subsets: ["latin"],
  preload: false,
  variable: "--bio-font-technical",
})

export const bioFontVariables = [
  grotesk,
  rounded,
  serif,
  display,
  mono,
  wide,
  condensed,
  elegant,
  networkTitle,
  networkText,
  networkCard,
  technical,
]
  .map((font) => font.variable)
  .join(" ")
