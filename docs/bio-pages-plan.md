# Piano di Implementazione — Linktree / Bento integrato in `vigab.cc`

Piano operativo focalizzato su **`vigab.cc`** (Vercel + PostgreSQL) per sostituire `vigab-links` con un modulo **Bio Pages** (modalità **List** e **Bento Grid**) integrato nativamente nello shortener, mantenendo il codice modulare (`bio-*`) per facilitare qualsiasi riuso futuro.

> **Indipendenza dai branch aperti (#4 e #5):**
> Non è necessario attendere il merge di `perf/optimize-vigab` (#4) né di `feat/pocket-id-oidc` (#5) per iniziare.
> * Tutta la logica Bio vive in file dedicati (`src/lib/bio-*`, `src/app/api/bio/*`, `src/components/bio/*`).
> * Il controllo sessione/permessi è incapsulato in un unico adapter (`src/lib/bio-auth.ts`): parte subito con l'auth attuale di `main`, e quando verrà mergiata la PR Pocket ID (#5) basterà aggiornare quell'unico file (~10 righe) per collegare i ruoli OIDC (`admin`, `urls`, `bio`, `viewer`).

---

## 1. Roadmap di Esecuzione

```mermaid
flowchart LR
  M["vigab.cc main"] --> W1["Wave 1: MVP Bio Pages (DB + List/Bento SSR + Editor /admin + Root /)"]
  W1 --> W2["Wave 2: Chicche V1.5 (Auto-OG, Scheduling, QR/Share, vCard, GitHub Card, Dynamic OG)"]
  M -. "In parallelo / quando pronti" .-> P4["PR #4: perf/optimize-vigab"]
  M -. "Più avanti" .-> P5["PR #5: feat/pocket-id-oidc (plug-in su bio-auth.ts)"]
```

Tutta la nuova logica tocca il resto dell'app solo nei punti minimi di aggancio (`src/lib/db.ts`, `src/components/dashboard.tsx`, `src/app/page.tsx`, `src/app/[shortCode]/page.tsx`, `next.config.ts`).

---

## 2. Modello Dati PostgreSQL (`src/lib/bio-schema.ts`)

DDL 100% idempotente (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), compatibile con `pg-mem` per i test Vitest.

### Tabella `bio_pages`
| Colonna | Tipo | Note |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | ID pagina |
| `slug` | `VARCHAR(25) UNIQUE NOT NULL` | Stesso formato di `short_code` (`[a-zA-Z0-9_-]{2,25}`), bloccato contro route riservate e collisioni con `urls` / `url_aliases` |
| `is_root` | `BOOLEAN NOT NULL DEFAULT FALSE` | Indica la pagina servita direttamente su `vigab.cc/` |
| `is_published` | `BOOLEAN NOT NULL DEFAULT TRUE` | Se `FALSE`, visibile solo in preview dentro `/admin` |
| `layout_mode` | `VARCHAR(12) NOT NULL DEFAULT 'bento'` | `'list'` \| `'bento'` |
| `theme_preset` | `VARCHAR(24) NOT NULL DEFAULT 'minimal-dark'` | `'minimal-dark'` \| `'warm-editorial'` \| `'clean-light'` \| `'frosted-glass'` |
| `accent_color` | `VARCHAR(7)` | Override opzionale `#RRGGBB` dell'accento del tema |
| `display_name` | `VARCHAR(100) NOT NULL` | Nome visualizzato (es. `"Gabriele Viganò"`) |
| `badge_text` | `VARCHAR(80)` | Pill opzionale (es. `"CS @PoliMi · PoliNetwork"`) |
| `bio` | `TEXT NOT NULL DEFAULT ''` | Bio (supporta a capo multi-riga) |
| `avatar_url` | `TEXT` | URL immagine avatar (o asset statico) |
| `social_links` | `JSONB NOT NULL DEFAULT '[]'` | Barra compatta icone social sotto la bio: `[{ platform, url, label }]` |
| `vcard_config` | `JSONB` | Null = nascosto; altrimenti `{ email, org, role, website, phone? }` per bottone *Salva contatto* |
| `show_share_qr` | `BOOLEAN NOT NULL DEFAULT TRUE` | Mostra pulsante Share + QR sulla pagina pubblica |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | Timestamp standard |

### Tabella `bio_blocks`
| Colonna | Tipo | Note |
| :--- | :--- | :--- |
| `id` | `SERIAL PRIMARY KEY` | ID blocco |
| `page_id` | `INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE` | Pagina proprietaria |
| `block_type` | `VARCHAR(16) NOT NULL` | `'link'` \| `'section'` \| `'text'` \| `'image'` \| `'copy'` \| `'github'` |
| `bento_size` | `VARCHAR(4) NOT NULL DEFAULT '2x1'` | `'1x1'` \| `'2x1'` \| `'2x2'` (in modalità `list`, `'2x2'` rende la card *rich* con immagine grande) |
| `position` | `INTEGER NOT NULL DEFAULT 0` | Ordine (`INDEX (page_id, position)`) |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Toggle rapido on/off da dashboard |
| `is_featured` | `BOOLEAN NOT NULL DEFAULT FALSE` | Evidenzia la card con bordo/accento |
| `starts_at` / `ends_at` | `TIMESTAMPTZ` | Scheduling opzionale (visibile solo nella finestra attiva) |
| `url_id` | `INTEGER REFERENCES urls(id) ON DELETE SET NULL` | **Aggancio nativo allo shortener** |
| `direct_url` | `TEXT` | Usato per `mailto:`, `tel:`, o link diretti quando `url_id IS NULL` |
| `title` | `VARCHAR(140) NOT NULL DEFAULT ''` | Titolo card / header sezione |
| `subtitle` | `VARCHAR(280)` | Sottotitolo o descrizione breve |
| `content` | `TEXT` | Testo per card `'text'` o stringa copiabile per card `'copy'` (es. email) |
| `icon_kind` | `VARCHAR(16) NOT NULL DEFAULT 'none'` | `'simple'` (`react-simple-icons`) \| `'lucide'` \| `'image'` \| `'none'` |
| `icon_name` | `VARCHAR(120)` | Nome icona (es. `github`, `Globe`) o URL favicon/icona |
| `image_url` | `TEXT` | Immagine per card `'image'` o thumbnail OG |
| `metadata` | `JSONB NOT NULL DEFAULT '{}'` | Cache JSON di dati pre-fetchati (stelle/linguaggio GitHub, dominio OG) → **zero fetch esterni in render pubblico** |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | Timestamp standard |

### Analytics unificate con lo shortener
* Ogni card `'link'` collegata a `url_id` usa un normale **`<a href="/<short_code>?src=bio">`** HTML (mai `<Link>` di Next.js, così non scatta il prefetch con click fantasma).
* In `src/lib/analytics-service.ts` si aggiunge lo scope **`BIO_SCOPE = -2`**: quando `RedirectPage` riceve `?src=bio`, in `after()` registra il click sia su `LINK_SCOPE (-1)` / `PRIMARY_SCOPE (0)` sia su `BIO_SCOPE (-2)`, senza mai sporcare l'URL finale del redirect.
* *Opzionale (Wave 2):* tabella `bio_page_analytics_buckets (page_id, bucket_date, views_count, unique_estimated_count)` con lo stesso HMAC giornaliero cookie-free per avere anche pageviews e CTR.

---

## 3. Routing (Opzione A) e Caching su Vercel

* **Homepage (`/`):** controllata da env `ROOT_MODE` (default `"bio"` su `vigab.cc`): `src/app/page.tsx` renderizza la pagina con `is_root = TRUE` e si rimuove la vecchia `rewrites()` verso `vigab-links.vercel.app` da `next.config.ts`.
* **Pagine secondarie (`/<slug>` — Opzione A):**
  * Route riservate bloccate in `RESERVED_BIO_SLUGS` (`admin`, `api`, `auth`, `session`, `privacy`, `openapi.json`, `_next`, `favicon.ico`, ecc.).
  * In scrittura (`UrlService` e `BioService`), `short_code`, `alias_code` e `bio_pages.slug` condividono lo stesso controllo di unicità (nessuna collisione possibile).
  * In lettura su `/[shortCode]`: controlla prima `resolveClickTarget(shortCode)` (in cache); se non è uno short link, controlla `getPublishedBioPageBySlug(shortCode)` (in cache); altrimenti `notFound()`.
* **Cache Neon-friendly:** `getRootBioPage` e `getPublishedBioPageBySlug` sono cachate via `unstable_cache` con tag `bio-root` e `bio-page:${slug}`, invalidati con `revalidateTag` a ogni modifica da `/admin` (e `revalidate` temporale automatico solo se esistono blocchi con `starts_at`/`ends_at` futuri). Le visite pubbliche non svegliano Postgres.

---

## 4. Layout Engine (`List` vs `Bento`) & 4 Temi Curati

* **Zero-JS per il layout pubblico:** sia `List` che `Bento` sono puro CSS Grid + CSS variables (`data-bio-theme`). L'unico JS client è una micro-isola (< 4 KB) per *Copia negli appunti* e l'apertura *lazy* del modal *QR Code*.

### Modalità `Bento`
* **Desktop (`>= 1024px`):** profilo sticky a sinistra (`300px`) + griglia CSS a **4 colonne** a destra (`grid-auto-rows: 136px`, `grid-auto-flow: dense`, `gap-4`):
  * `1x1` → `col-span-1 row-span-1` (tile compatti: social, copy card, quick links)
  * `2x1` → `col-span-2 row-span-1` (link card con icona, titolo e sottotitolo)
  * `2x2` → `col-span-2 row-span-2` (hero card: progetto in evidenza, foto, GitHub repo card)
  * `section` → `col-span-full`, altezza automatica.
* **Mobile (`< 640px`):** profilo in alto + griglia a **2 colonne** (`1x1` affiancati a coppie, `2x1` e `2x2` a larghezza piena).

### Modalità `List`
* Colonna centrata (`max-w-[560px]`), header profilo + strip icone social, separatori di sezione e stack di card pulite (variante *rich* se `bento_size = '2x2'` o `is_featured = true`).

### I 4 Preset Tematici
1. **`minimal-dark`** — sfondo scuro, card con bordo sottile `rgba(255,255,255,0.08)`, estetica pulita stile attuale `vigab.cc`.
2. **`warm-editorial`** — palette carta calda ripresa da `vigab-links/style.css` (`#f5f1e8` / `#fffaf0`, accento `#176b5d` e `#c4663b`).
3. **`clean-light`** — stile Bento.me classico (`#f7f7f9`, card bianche `#ffffff`, bordi nitidi, ombre leggere).
4. **`frosted-glass`** — gradiente soffuso guidato dall'`accent_color` + card con `backdrop-filter: blur(18px)`.

---

## 5. Sezione Linktree dentro `/admin` e Permessi

* **Un'unica dashboard `/admin` con due sezioni in alto (`Short Links` \| `Linktree`):**
  * Con ruolo `admin`: switch immediato tra `Short Links` e `Linktree`.
  * Con ruolo `bio` *(pronto per quando verrà collegato Pocket ID / OIDC)*: atterra direttamente sulla sezione `Linktree` senza accesso agli short link generici.
  * Con ruolo `urls`: vede solo `Short Links`.
* **Short link visibili normalmente in `Short Links`:** quando crei una card `'link'` nell'editor Linktree, puoi collegare uno short link esistente (es. `vigab.cc/github`) oppure generarne uno nuovo con tag `bio` che **appare normalmente nella tabella `Short Links`** di `/admin` (filtrabile col filtro tag già esistente).
* **API dedicate `/api/bio/*`:** endpoint separati dal router `ts-rest` di `/api/urls` per mantenere il modulo disaccoppiato e ridurre conflitti con gli altri branch.
* **Editor split-screen (solo nel bundle `/admin`):**
  * *Sinistra:* tab **Profilo & Stile** (dati profilo, social strip, toggle `List`/`Bento`, scelta dei 4 preset + accent color, vCard, QR) e tab **Blocchi** con riordino drag-and-drop, pill rapidi `1×1 · 2×1 · 2×2`, toggle attivo/disattivo e contatore click dalla bio.
  * *Destra:* **Live Preview** istantanea che usa lo stesso componente `<BioPageView />` della pagina pubblica, con switch **Desktop / Mobile**.

---

## 6. Chicche V1.5 (Wave 2)

Tutte server-side o lazy-loaded per non impattare la velocità della pagina pubblica:
1. **Auto-OG Metadata Fetch (`POST /api/bio/og-preview`, protetto da sessione):** incolli un URL nel form blocco → fetch server-side (timeout 4s, blocco IP privati anti-SSRF) che pre-compila titolo, descrizione, thumbnail e favicon.
2. **Link Scheduling (`starts_at` / `ends_at`):** date-time picker nell'editor + badge *"Programmato"* / *"Scaduto"*.
3. **Card Copy-to-Clipboard (`block_type = 'copy'`):** click-to-copy (es. email) con feedback immediato.
4. **Pulsante Share + QR Code pubblico:** riusa `src/components/qr-code.tsx` (`qr-code-styling`) in dynamic import solo al click.
5. **vCard nativa (`GET /api/bio/[slug]/vcard`):** genera `.vcf` vCard 3.0 server-side senza dipendenze extra.
6. **Dynamic OG Image (`src/app/opengraph-image.tsx` + `/[shortCode]/opengraph-image.tsx`):** `ImageResponse` di `next/og` coerente col tema scelto.
7. **GitHub Repo / Profile Bento Card (`block_type = 'github'`):** stelle, linguaggio e descrizione fetchati server-side e cachati.

---

## 7. Ordine di Esecuzione Operativo

1. **Wave 1A (Backend & Test):** `bio-schema.ts`, `bio-types.ts`, `bio-service.ts`, `bio-auth.ts`, `BIO_SCOPE` in `analytics-service.ts`, route `/api/bio/*` + test Vitest con `pg-mem`.
2. **Wave 1B (Pagina pubblica SSR):** `<BioPageView />` (`List` + `Bento` + 4 preset), `/` (`ROOT_MODE=bio`) e `/[shortCode]` con cache + `revalidateTag`.
3. **Wave 1C (Editor `/admin` + cutover):** sezione `Linktree` in `/admin` con Live Preview Desktop/Mobile, migrazione dei link attuali da `vigab-links`, rimozione della `rewrites()` in `next.config.ts` e archiviazione di `vigab-links`.
4. **Wave 2 (Chicche V1.5):** Auto-OG, Copy card, Scheduling UI, Share/QR pubblico, vCard, GitHub card e `opengraph-image`.
5. **Integrazione auth Pocket ID (quando PR #5 verrà mergiata):** aggiornare `src/lib/bio-auth.ts` per leggere il ruolo dalla sessione OIDC.
