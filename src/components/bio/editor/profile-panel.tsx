import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { BioPagePutInput } from "@/lib/bio-contract"
import type { BioPageTranslation } from "@/lib/validations"
import { languageLabel } from "./extras"
import { Field, Group, ImageField, PanelHeader } from "./fields"
import { MainPhotoField, type useMainPhoto } from "./main-photo"
import { Order } from "./order"
import { PublicCutout } from "./public-cutout"

export function ProfilePanel({
  slug,
  page,
  mainPhoto,
  saved,
  update,
  close,
  addIcon,
  ...icons
}: Omit<React.ComponentProps<typeof Order>, "counts" | "id"> & {
  slug: string | null
  /** With the photo of its own, also while it is not shown. */
  page: BioPagePutInput
  mainPhoto: ReturnType<typeof useMainPhoto>
  saved: React.ComponentProps<typeof PublicCutout>["saved"]
  update: (change: Partial<BioPagePutInput>, tag?: string) => void
  close: () => void
  addIcon: () => void
}) {
  const { translation } = page
  const follows = slug !== null && !!page.main_photo
  const ownPhoto = follows ? null : page.avatar_url
  const translate = (words: Partial<BioPageTranslation>, tag?: string) =>
    translation && update({ translation: { ...translation, ...words } }, tag)
  return (
    <div className="space-y-5">
      <PanelHeader title="Profile" close={close} />
      <Group title="About you">
        {slug !== null && (
          <MainPhotoField
            on={follows}
            main={mainPhoto}
            hasOwn={!!page.avatar_url}
            onChange={(main_photo) => update({ main_photo })}
          />
        )}
        {!follows && (
          <ImageField
            label="Photo"
            value={page.avatar_url}
            maxSize={1400}
            round
            onChange={(avatar_url) => update({ avatar_url })}
          />
        )}
        {!follows && (page.avatar_url || page.avatar_cutout_url) && (
          <ImageField
            label="Photo without background"
            value={page.avatar_cutout_url ?? null}
            maxSize={1400}
            transparent
            onChange={(avatar_cutout_url) => update({ avatar_cutout_url })}
          />
        )}
        {slug === null && (
          <PublicCutout cutout={page.avatar_cutout_url ?? null} saved={saved} />
        )}
        {ownPhoto && (
          <Field
            label="Photo description"
            hint="For people who cannot see it. Leave empty if it is only decoration."
          >
            {(id) => (
              <Input
                id={id}
                maxLength={140}
                value={page.avatar_alt}
                onChange={(e) =>
                  update({ avatar_alt: e.target.value }, "avatar_alt")
                }
              />
            )}
          </Field>
        )}
        <Field label="Name" count={[page.display_name.length, 100]}>
          {(id) => (
            <Input
              id={id}
              maxLength={100}
              value={page.display_name}
              onChange={(e) =>
                update({ display_name: e.target.value }, "display_name")
              }
            />
          )}
        </Field>
        <Field label="Bio" count={[page.bio.length, 500]}>
          {(id) => (
            <Textarea
              id={id}
              maxLength={500}
              value={page.bio}
              onChange={(e) => update({ bio: e.target.value }, "bio")}
            />
          )}
        </Field>
        <Field
          label="Badge"
          hint="A short label under your name, like “Open to work”."
        >
          {(id) => (
            <Input
              id={id}
              maxLength={80}
              value={page.badge_text ?? ""}
              onChange={(e) =>
                update({ badge_text: e.target.value || null }, "badge_text")
              }
            />
          )}
        </Field>
      </Group>
      {translation && (
        <Group title={languageLabel(translation.lang)}>
          <Field label="Bio" count={[translation.bio.length, 500]}>
            {(id) => (
              <Textarea
                id={id}
                maxLength={500}
                placeholder={page.bio}
                value={translation.bio}
                onChange={(e) =>
                  translate({ bio: e.target.value }, "translation.bio")
                }
              />
            )}
          </Field>
          {page.badge_text && (
            <Field label="Badge">
              {(id) => (
                <Input
                  id={id}
                  maxLength={80}
                  placeholder={page.badge_text ?? ""}
                  value={translation.badge_text}
                  onChange={(e) =>
                    translate(
                      { badge_text: e.target.value },
                      "translation.badge_text"
                    )
                  }
                />
              )}
            </Field>
          )}
          {ownPhoto && page.avatar_alt && (
            <Field label="Photo description">
              {(id) => (
                <Input
                  id={id}
                  maxLength={140}
                  placeholder={page.avatar_alt}
                  value={translation.avatar_alt}
                  onChange={(e) =>
                    translate(
                      { avatar_alt: e.target.value },
                      "translation.avatar_alt"
                    )
                  }
                />
              )}
            </Field>
          )}
          <p className="text-xs text-muted-foreground">
            Every block has its own fields for this language. What you leave
            empty is shown in {languageLabel(page.lang)}.
          </p>
        </Group>
      )}
      <Group title="Icons under your name">
        {icons.blocks.length > 0 && <Order id="bio-icons" {...icons} />}
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={addIcon}
        >
          <Plus /> Add an icon
        </Button>
      </Group>
    </div>
  )
}
