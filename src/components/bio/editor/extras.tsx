import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { BioPagePutInput } from "@/lib/bio-contract"
import { sameLanguage } from "@/lib/bio-language"
import { bioPageTranslationSchema } from "@/lib/validations"
import { Choice, Field, More, SwitchField } from "./fields"

const emptyVcard = { email: "", phone: "", organization: "", title: "" }
const vcardFields = [
  ["email", "Email", 140],
  ["phone", "Phone", 40],
  ["organization", "Organization", 100],
  ["title", "Job title", 100],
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

/** What the whole page can offer, each with its state in sight. */
export function Extras({
  page,
  update,
}: {
  page: BioPagePutInput
  update: (change: Partial<BioPagePutInput>, tag?: string) => void
}) {
  const { translation } = page
  return (
    <section aria-labelledby="bio-extras">
      <h3 id="bio-extras" className="pb-2 text-xs text-muted-foreground">
        For the whole page
      </h3>
      <More title="Share button" summary={page.style.share ? "On" : "Off"}>
        <SwitchField
          label="Show it on the page"
          hint="Shows a QR code of the page and copies its address."
          checked={page.style.share}
          onChange={(share) => update({ style: { ...page.style, share } })}
        />
      </More>
      <More title="Save contact button" summary={page.vcard ? "On" : "Off"}>
        <SwitchField
          label="Show it on the page"
          hint="Visitors can download these details. Everything here is public."
          checked={page.vcard !== null}
          onChange={(on) => update({ vcard: on ? emptyVcard : null })}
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
