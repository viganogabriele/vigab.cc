import {
  Anton,
  Bricolage_Grotesque,
  DM_Sans,
  Fraunces,
  Instrument_Serif,
  JetBrains_Mono,
  Nunito,
  Red_Hat_Text,
  Space_Grotesk,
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

// The two typefaces of PoliNetwork: titles, then everything else.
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
]
  .map((font) => font.variable)
  .join(" ")
