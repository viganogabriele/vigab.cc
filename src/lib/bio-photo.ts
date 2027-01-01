import { sameLanguage } from "./bio-language"
import type { BioPage } from "./schemas"

type PhotoFields = Pick<
  BioPage,
  | "lang"
  | "translation"
  | "main_photo"
  | "avatar_url"
  | "avatar_cutout_url"
  | "avatar_alt"
>

/**
 * A page as it looks with the photo of the main one, if it asks for it. `main`
 * is null when visitors cannot see the main page. Then there is no photo: the
 * one the page had before would come back without anybody choosing it.
 */
export function withMainPhoto<P extends PhotoFields>(
  page: P,
  main: PhotoFields | null
): P {
  if (!page.main_photo) return page
  /** The two pages can have different languages, in another order. */
  const alt = (lang: string) => {
    if (!main) return ""
    const { translation } = main
    return (
      (translation &&
        !sameLanguage(main.lang, lang) &&
        sameLanguage(translation.lang, lang) &&
        translation.avatar_alt) ||
      main.avatar_alt
    )
  }
  return {
    ...page,
    avatar_url: main?.avatar_url ?? null,
    avatar_cutout_url: main?.avatar_cutout_url ?? null,
    avatar_alt: alt(page.lang),
    translation: page.translation && {
      ...page.translation,
      avatar_alt: alt(page.translation.lang),
    },
  }
}
