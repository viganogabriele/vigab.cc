import { useDomain } from "@/components/domain-provider"
import { QrCode } from "@/components/qr-code"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { sameLanguage } from "@/lib/bio-language"
import { QR_DOTS } from "@/lib/qr-config"
import {
  BIO_SHARE_APPS,
  type BioStyle,
  bioPageTranslationSchema,
} from "@/lib/validations"
import { resolveBioLook } from "../bio-presentation"
import { accentOf, pageQrStyle } from "../page-qr"
import { SHARE_APPS } from "../share-apps"
import { BlockGlyph, Choice, Field, More, SwitchField } from "./fields"

const emptyVcard = {
  email: "",
  phone: "",
  organization: "",
  title: "",
  linkedin: "",
  github: "",
  note: "",
}
const vcardFields = [
  ["email", "Email", 140],
  ["phone", "Phone", 40],
  ["organization", "Organization", 100],
  ["title", "Job title", 100],
  ["linkedin", "LinkedIn address", 200],
  ["github", "GitHub address", 200],
  ["note", "Note", 300],
] as const

const languages: Record<string, string> = {
  it: "Italiano",
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
}

export const languageLabel = (lang: string) => languages[lang] ?? lang

/** Value of the "no second language" option; Select does not allow "". */
const NONE = "none"

const qrNames: Record<(typeof QR_DOTS)[number], string> = {
  square: "Square",
  rounded: "Rounded",
  fluid: "Fluid",
  classy: "Classy",
  dots: "Dots",
  diamond: "Diamond",
  bars: "Bars",
  lines: "Lines",
}

/** What the whole page can offer, each with its state in sight. */
export function Extras({
  slug,
  page,
  update,
}: {
  slug: string | null
  page: BioPagePutInput
  update: (change: Partial<BioPagePutInput>, tag?: string) => void
}) {
  const { translation, style } = page
  const domain = useDomain()
  const setStyle = (change: Partial<BioStyle>, tag?: string) =>
    update({ style: { ...style, ...change } }, tag)
  const look = resolveBioLook(page)
  const shares = style.share || (style.share_photo && !!page.avatar_url)
  return (
    <section aria-labelledby="bio-extras">
      <h3 id="bio-extras" className="pb-2 text-xs text-muted-foreground">
        For the whole page
      </h3>
      <More title="Share and QR code" summary={shares ? "On" : "Off"}>
        <SwitchField
          label="Share button"
          hint="Opens your QR code, large enough to be scanned from another phone."
          checked={style.share}
          onChange={(share) => setStyle({ share })}
        />
        <SwitchField
          label="As a QR code icon"
          hint={
            style.share
              ? "Next to your social links, instead of the word."
              : "Works once the share button is on."
          }
          checked={style.share_button === "icon"}
          onChange={(icon) =>
            setStyle({ share_button: icon ? "icon" : "label" })
          }
        />
        <SwitchField
          label="Also by pressing your photo"
          hint={
            page.avatar_url ? undefined : "Works once the page has a photo."
          }
          checked={style.share_photo}
          onChange={(share_photo) => setStyle({ share_photo })}
        />
        <fieldset className="min-w-0 space-y-1.5">
          <legend className="text-sm text-muted-foreground">
            Apps under the QR code
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {BIO_SHARE_APPS.map((app) => (
              <Toggle
                key={app}
                variant="outline"
                className="min-w-0 justify-start"
                pressed={style.share_apps.includes(app)}
                onPressedChange={(on) =>
                  setStyle({
                    share_apps: on
                      ? [...style.share_apps, app]
                      : style.share_apps.filter((other) => other !== app),
                  })
                }
              >
                <BlockGlyph name={SHARE_APPS[app].icon} />
                {SHARE_APPS[app].name}
              </Toggle>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            They appear in the order you turn them on.
          </p>
        </fieldset>
        <Choice
          label="QR code"
          columns={3}
          value={style.qr}
          options={(["auto", ...QR_DOTS] as const).map((value) => ({
            value,
            label: value === "auto" ? "Like the cards" : qrNames[value],
            art: (
              <span className="block size-16">
                <QrCode
                  label=""
                  url={`https://${domain}`}
                  style={pageQrStyle({
                    accent: accentOf(look.vars),
                    corners: look.attributes["data-corners"],
                    dots: value,
                    name: "",
                  })}
                />
              </span>
            ),
          }))}
          onChange={(qr) => setStyle({ qr })}
        />
      </More>
      <More
        title="Search and menu"
        summary={
          [style.search && "Search", style.menu].filter(Boolean).join(", ") ||
          "Off"
        }
      >
        <SwitchField
          label="Search field"
          hint="Useful on pages with many cards. It works without sending anything."
          checked={style.search}
          onChange={(search) => setStyle({ search })}
        />
        <Field
          label="Name in the menu"
          hint="Pages with a name here are joined by a menu at the top. Empty leaves this page out."
        >
          {(id) => (
            <Input
              id={id}
              maxLength={24}
              placeholder="Home"
              value={style.menu}
              onChange={(e) => setStyle({ menu: e.target.value }, "menu")}
            />
          )}
        </Field>
      </More>
      <More title="Save contact button" summary={page.vcard ? "On" : "Off"}>
        <SwitchField
          label="Show it on the page"
          hint="Visitors can download these details, with the photo of your main page. Everything here is public."
          checked={page.vcard !== null}
          onChange={(on) => update({ vcard: on ? emptyVcard : null })}
        />
        <SwitchField
          label="As an icon"
          hint={
            page.vcard
              ? "Next to your social links, instead of the words."
              : "Works once the button is on."
          }
          checked={style.contact_button === "icon"}
          onChange={(icon) =>
            setStyle({ contact_button: icon ? "icon" : "label" })
          }
        />
        {page.vcard &&
          vcardFields.map(([key, label, max]) => (
            <Field key={key} label={label}>
              {(id) => (
                <Input
                  id={id}
                  maxLength={max}
                  value={page.vcard?.[key] ?? ""}
                  onChange={(e) =>
                    update(
                      {
                        vcard: {
                          ...emptyVcard,
                          ...page.vcard,
                          [key]: e.target.value,
                        },
                      },
                      `vcard.${key}`
                    )
                  }
                />
              )}
            </Field>
          ))}
      </More>
      {slug && (
        <More
          title="All my links button"
          summary={style.home_link ? "On" : "Off"}
        >
          <SwitchField
            label="Show it on the page"
            hint="Opens your main bio page, next to Save contact."
            checked={style.home_link}
            onChange={(home_link) => setStyle({ home_link })}
          />
        </More>
      )}
      <More
        title="Languages"
        summary={[page.lang, translation?.lang]
          .filter((lang) => lang !== undefined)
          .map(languageLabel)
          .join(", ")}
      >
        <Field label="Page language">
          {(id) => (
            <Select
              value={page.lang}
              onValueChange={(lang) =>
                update({
                  lang,
                  // The two languages cannot be the same.
                  ...(translation &&
                    sameLanguage(translation.lang, lang) && {
                      translation: { ...translation, lang: page.lang },
                    }),
                })
              }
            >
              <SelectTrigger id={id} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...Object.keys(languages), page.lang])].map(
                  (lang) => (
                    <SelectItem key={lang} value={lang}>
                      {languages[lang] ?? lang}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field
          label="Second language"
          hint="Visitors get the language of their device."
        >
          {(id) => (
            <Select
              value={translation?.lang ?? NONE}
              onValueChange={(lang) =>
                update({
                  translation:
                    lang === NONE
                      ? null
                      : bioPageTranslationSchema.parse({
                          ...translation,
                          lang,
                        }),
                })
              }
            >
              <SelectTrigger id={id} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>None</SelectItem>
                {[
                  ...new Set([
                    ...Object.keys(languages),
                    ...(translation ? [translation.lang] : []),
                  ]),
                ]
                  .filter((lang) => !sameLanguage(lang, page.lang))
                  .map((lang) => (
                    <SelectItem key={lang} value={lang}>
                      {languageLabel(lang)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        {translation && (
          <Choice
            label="Button to change language"
            value={page.style.language}
            options={[
              { value: "auto", label: "Automatic only" },
              { value: "switch", label: "Show the button" },
            ]}
            onChange={(language) =>
              update({ style: { ...page.style, language } })
            }
          />
        )}
      </More>
    </section>
  )
}
