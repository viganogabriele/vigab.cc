# Piano di implementazione — Bio Page (List + Bento) in `vigab.cc`

Obiettivo: sostituire il sito esterno `vigab-links` (oggi servito su `/` tramite
una `rewrite` in `next.config.ts`) con una **Bio Page** gestita da `/admin`,
integrata con lo shortener per link, analytics e QR.

Questo piano parte dal codice **dopo il merge di #4 e #5** e ne riusa le API.
Non introduce un secondo sistema di autenticazione, di cache o di migrazione.

---

## 0. Punto di partenza: cosa cambia con #4 e #5

| Fatto | Origine | Conseguenza per la Bio Page |
| :--- | :--- | :--- |
| `/[shortCode]` è un **Route Handler** (`route.ts`) che risponde 307/404, non una pagina React | #4 | Le bio page **non possono** essere renderizzate su `/<slug>`. L'MVP vive solo su `/`. |
| Lookup dei redirect in Data Cache (`resolveClickTargetCached`, tag `url-code:<code>`) e invalidazione con `revalidateUrlCodes()` | #4 | Stesso schema per la bio: `unstable_cache` + `revalidateTag`. |
| Schema unico e idempotente in `src/lib/db-schema.ts` (`DATABASE_BOOTSTRAP_SQL`), eseguito da `pnpm db:migrate`. Su Vercel lo esegue `vercel-build` **dopo** `next build` e solo in produzione. A runtime su Vercel non gira DDL. | #4 | Il DDL bio va in un `BIO_SCHEMA_SQL` incluso nel bootstrap. Nessuna query al DB durante `next build`. I DB di preview vanno migrati a mano. |
| Test su Postgres reale in memoria (PGlite, `src/lib/test-postgres.ts`), non più `pg-mem` | #4 | Si possono usare `CHECK`, indici parziali, vincoli `DEFERRABLE`. |
| `isSafeHttpUrl()` e `destinationSchema` in `validations.ts` | #4 | Base per la validazione degli `href` della bio. |
| Ruoli `admin` / `urls` / `bio` / `viewer` e permessi `bio:read` / `bio:write`, con helper `canReadBio()` / `canWriteBio()` | #5 | Niente `bio-auth.ts`: si usano direttamente `authorizeApi(canWriteBio)` e `getAuthContext()`. |
| Ogni handler ts-rest e ogni server action controlla i permessi | #5 | Anche le nuove API bio, senza eccezioni. |
| `RESERVED_SHORT_CODES` + `newShortCodeValidator` | #5 | Va esteso con le nuove route statiche (vedi §3.4). |
| `/admin` mostra la dashboard solo con `canReadUrls` | #5 | Il gate va allargato a `canReadUrls \|\| canReadBio`. |

### 0.1 Prerequisito: merge di #4 e #5

Verifica su #4 (`a595f73`) e #5 (`b10f821`): il branch di #5 contiene #4 tramite
un merge che mantiene entrambi i comportamenti (controllo dei permessi, poi
invalidazione della cache; `newShortCodeValidator` per i codici e
`destinationSchema` per le destinazioni).

Ordine:

1. Merge di **#4**.
2. Riconfrontare **#5** con `main` dopo il merge di #4. Se #4 è stata integrata con squash o sono arrivati nuovi commit, riallineare #5 e verificare il diff prima del merge.
3. Il branch della Bio Page parte da `main` aggiornato.

Prima di andare in produzione con #5 va impostata `ALLOWED_EMAILS` (oppure le
variabili `ROLE_*`): senza regole il login non concede alcun ruolo.
Con la sola allow-list ogni email ammessa riceve `admin`. Con entrambe le
configurazioni servono sia l’email ammessa sia un ruolo dai claim OIDC.

---

## 1. Scope

| Fase | Contenuto |
| :--- | :--- |
| **MVP (Wave 1)** | Una sola pagina su `/`. Layout `bento` e `list`. Temi `minimal-dark` e `warm-editorial`, più un colore d'accento. Blocchi `link`, `section`, `text`, `social`. Editor in `/admin` con anteprima Desktop/Mobile. Conteggio dei click provenienti dalla bio. Cutover da `vigab-links`. |
| **Wave 2** | Temi `clean-light` e `frosted-glass`. Blocchi `copy` e `image`. Programmazione dei blocchi (`starts_at`/`ends_at`). Share + QR pubblico. vCard. Immagine Open Graph dinamica. Visualizzazioni di pagina e CTR. |
| **Rimandato (non pianificato)** | Più pagine bio (`/p/<slug>`). Anteprima Open Graph automatica degli URL (richiede protezioni SSRF complete). Card GitHub (richiede `GITHUB_TOKEN` e un job di aggiornamento). |

Il sito ha un solo proprietario: ogni elemento rimandato è una scelta, non un
debito. Si riprende solo se serve davvero.

---

## 2. Modello dati

File: `src/lib/bio-schema.ts`, che esporta `BIO_SCHEMA_SQL`. Va concatenato in
`DATABASE_BOOTSTRAP_SQL` **dopo** la tabella `urls`, per via della foreign key.

Regole:

- Tutto idempotente: `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`,
  `ALTER TABLE … ADD COLUMN IF NOT EXISTS`.
- I vincoli hanno un **nome**, così potranno essere cambiati in seguito con
  `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT`.
- `updated_at` viene aggiornato esplicitamente nelle query del service, come
  già fa `url-service.ts`.

```sql
CREATE TABLE IF NOT EXISTS bio_pages (
  id            SERIAL PRIMARY KEY,
  is_root       BOOLEAN NOT NULL DEFAULT FALSE,
  is_published  BOOLEAN NOT NULL DEFAULT FALSE,
  layout_mode   VARCHAR(8)  NOT NULL DEFAULT 'bento'
    CONSTRAINT bio_pages_layout_chk CHECK (layout_mode IN ('bento', 'list')),
  theme_preset  VARCHAR(24) NOT NULL DEFAULT 'minimal-dark'
    CONSTRAINT bio_pages_theme_chk CHECK (theme_preset IN
      ('minimal-dark', 'warm-editorial', 'clean-light', 'frosted-glass')),
  accent_color  CHAR(7)
    CONSTRAINT bio_pages_accent_chk CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  lang          VARCHAR(8)   NOT NULL DEFAULT 'it',
  display_name  VARCHAR(100) NOT NULL,
  badge_text    VARCHAR(80),
  bio           TEXT NOT NULL DEFAULT ''
    CONSTRAINT bio_pages_bio_len_chk CHECK (char_length(bio) <= 500),
  avatar_url    TEXT,
  avatar_alt    VARCHAR(140) NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Al massimo una pagina radice
CREATE UNIQUE INDEX IF NOT EXISTS idx_bio_pages_single_root
  ON bio_pages (is_root) WHERE is_root;

CREATE TABLE IF NOT EXISTS bio_blocks (
  id          SERIAL PRIMARY KEY,
  page_id     INTEGER NOT NULL REFERENCES bio_pages(id) ON DELETE CASCADE,
  block_type  VARCHAR(16) NOT NULL
    CONSTRAINT bio_blocks_type_chk CHECK (block_type IN
      ('link', 'section', 'text', 'social', 'copy', 'image')),
  bento_size  VARCHAR(4) NOT NULL DEFAULT '2x1'
    CONSTRAINT bio_blocks_size_chk CHECK (bento_size IN ('1x1', '2x1', '2x2')),
  position    INTEGER NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  url_id      INTEGER CONSTRAINT bio_blocks_url_fk REFERENCES urls(id) ON DELETE RESTRICT,
  direct_url  TEXT,
  title       VARCHAR(80)  NOT NULL DEFAULT '',
  subtitle    VARCHAR(140),
  content     TEXT
    CONSTRAINT bio_blocks_content_len_chk CHECK (content IS NULL OR char_length(content) <= 1000),
  icon_key    VARCHAR(40),
  image_url   TEXT,
  image_alt   VARCHAR(140),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT bio_blocks_schedule_chk
    CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  -- Un blocco non può avere due destinazioni
  CONSTRAINT bio_blocks_single_target_chk
    CHECK (url_id IS NULL OR direct_url IS NULL),
  -- link e social devono avere una destinazione
  CONSTRAINT bio_blocks_target_required_chk
    CHECK (block_type NOT IN ('link', 'social') OR url_id IS NOT NULL OR direct_url IS NOT NULL),
  -- section, text e copy non hanno destinazione
  CONSTRAINT bio_blocks_target_forbidden_chk
    CHECK (block_type NOT IN ('section', 'text', 'copy') OR (url_id IS NULL AND direct_url IS NULL)),
  -- Riordino in un'unica transazione senza collisioni intermedie
  CONSTRAINT bio_blocks_position_uq
    UNIQUE (page_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- Serve anche al controllo ON DELETE RESTRICT quando si cancella un URL
CREATE INDEX IF NOT EXISTS idx_bio_blocks_url_id ON bio_blocks (url_id);
```

Decisioni:

- **Niente `slug` nell'MVP.** L'unica pagina è quella con `is_root = TRUE`. Se un
  giorno serviranno più pagine, si aggiungerà
  `slug VARCHAR(25) UNIQUE` con `ADD COLUMN IF NOT EXISTS` e le pagine
  vivranno sotto `/p/<slug>`: un segmento statico di un carattere, che nessun
  nuovo short code può occupare (minimo 2 caratteri).
- **`is_published DEFAULT FALSE`**: una pagina appena creata non va online.
- **`url_id … ON DELETE RESTRICT`**: non si può cancellare uno short link usato
  dalla bio. L'interfaccia mostra "Usato nella bio page", invece di lasciare una
  card pubblica senza destinazione.
- **La barra social è fatta di blocchi `social`**, non di un campo JSON. Viene
  mostrata sotto la bio, segue `position`, e può puntare a uno short link, quindi
  i click vengono tracciati.
- **`icon_key`** è una chiave di un registro chiuso (§5.5), mai un URL.
- **Niente `metadata` JSONB nell'MVP**: serviva solo per la card GitHub e
  l'anteprima Open Graph, entrambe rimandate.
- **Colonne della Wave 2** (`vcard_config JSONB`, `show_share_qr BOOLEAN`)
  arriveranno con `ADD COLUMN IF NOT EXISTS` insieme alla rispettiva feature.

### 2.1 Validazione (`src/lib/validations.ts`)

Unica fonte dei tipi è una discriminated union Zod su `block_type`, con i campi
ammessi per ogni tipo e gli stessi limiti di lunghezza del DDL.

Nuovi helper:

- `isSafeHref(raw)`: ammette solo `https:`, `http:`, `mailto:`, `tel:`. Si
  costruisce su `isSafeHttpUrl()` di #4. Si applica:
  - in scrittura (Zod);
  - di nuovo **in render**, come difesa in profondità (stesso schema che #4
    usa per i redirect). Un `href` non valido fa scartare il blocco.
- `isAllowedImageUrl(raw)`: solo `https:` e solo host presenti in
  `BIO_IMAGE_HOSTS`, la stessa lista usata in `images.remotePatterns` (§5.6).
  Per gli asset locali ammettere solo file statici sotto `/bio-assets/`
  dopo normalizzazione. Escludere URL relativi al protocollo, backslash,
  percorsi verso redirect, API o admin e SVG remoti non ottimizzati.

Testi (`bio`, `content`, `title`, `subtitle`) sono **testo semplice**: niente
HTML né Markdown. Gli a capo si rendono con `white-space: pre-line`.

### 2.2 Integrità con lo shortener (`src/lib/url-service.ts`)

| Operazione sugli URL | Effetto sui blocchi bio | Intervento |
| :--- | :--- | :--- |
| `deleteUrl` / `deleteUrlWithCodes` | Bloccata da `RESTRICT` | Per `23001` (`restrict_violation`, il codice che PostgreSQL usa per `ON DELETE RESTRICT`) o `23503` su `bio_blocks_url_fk` restituire `409` nel contratto e nel DELETE URL, con errore equivalente nella server action. Conservare il 404 per codice assente. |
| `insertAlias` con unione (alias uguale allo short code di un altro URL, la cui riga viene cancellata) | La `DELETE` fallirebbe per `RESTRICT` | Nella stessa transazione, **prima** della `DELETE`: `UPDATE bio_blocks SET url_id = $new WHERE url_id = $old`. |
| `renameShortCode` | L'`href` in cache punta al vecchio codice, che non esiste più | Invalidare la cache bio (§4). |
| `promoteAlias` | Il vecchio primario resta valido come alias | Invalidare la cache bio, così l'`href` usa il nuovo primario. |
| `updateUrl` (cambio destinazione) | Nessuno: la bio linka `/<short_code>` | Nessuno. |

---

## 3. Routing e rendering pubblico

### 3.1 Struttura delle route

```text
src/app/layout.tsx                 root layout snello: <html>, <body>, globals.css
src/app/(bio)/page.tsx             "/" → bio page radice
src/app/(bio)/opengraph-image.tsx  Wave 2, si applica solo al gruppo (bio)
src/app/(bio)/contact.vcf/route.ts Wave 2, "/contact.vcf"
src/app/admin/layout.tsx           QueryProvider, TooltipProvider, Toaster
src/app/[shortCode]/route.ts       redirect (#4), invariato a parte §6.1
```

- `QueryProvider`, `TooltipProvider` e `Toaster` passano da `src/app/layout.tsx`
  a `src/app/admin/layout.tsx`. Oggi li usano solo i componenti della dashboard.
  Così la pagina pubblica non scarica TanStack Query, Radix Tooltip e Sonner.
- La classe `dark` sull'`<html>` resta, ma i componenti bio usano **solo**
  variabili `--bio-*` (§5.3), mai i token shadcn. Così il tema `clean-light`
  non eredita i colori scuri.
- `<main lang={page.lang}>` dichiara la lingua del contenuto. L'`<html>` resta
  `lang="en"` per l'admin.

### 3.2 Pagina `/`

```ts
// src/app/(bio)/page.tsx
export const dynamic = "force-dynamic"

export async function generateMetadata() { /* usa getRootBioPageCached() */ }

export default async function HomePage() {
  const data = await getRootBioPageCached()
  if (!data || !data.page.is_published) notFound()
  const blocks = selectVisibleBlocks(data.blocks, new Date())
  return <BioPageView page={data.page} blocks={blocks} />
}
```

- **Rendering dinamico + Data Cache, non ISR.** Con ISR la pagina verrebbe
  prerenderizzata durante `next build`, che:
  - in CI gira senza DB (`SKIP_ENV_VALIDATION=true`);
  - su Vercel gira **prima** di `db:migrate`, quindi al primo deploy le tabelle
    bio non esistono ancora.

  Con `force-dynamic` ogni visita esegue la funzione, ma i dati arrivano dalla
  Data Cache. Postgres viene interrogato solo dopo una modifica o allo scadere
  del TTL di sicurezza.
- `getRootBioPageCached()` e `generateMetadata` condividono il risultato tramite
  React `cache()`, quindi una sola lettura per richiesta.
- `selectVisibleBlocks()` è una funzione pura: filtra `is_active`,
  `starts_at`/`ends_at` rispetto a `now`, e gli `href` che non passano
  `isSafeHref()`. È l'unico punto che decide cosa è visibile, usato sia dalla
  pagina sia dall'anteprima dell'editor.
- Pagina inesistente o non pubblicata → 404.

### 3.3 Cutover da `vigab-links`

La `rewrite` `beforeFiles` su `/` ha precedenza su `page.tsx`. Quindi la nuova
pagina può essere unita a `main` mentre `/` continua a servire `vigab-links`.

1. Merge dell'MVP con la `rewrite` ancora attiva.
2. Ricreare i contenuti di `vigab-links` dall'editor (sono pochi link: niente
   script di import). Verificare dall'anteprima dell'editor.
3. Pubblicare la pagina (`is_published = TRUE`) e aggiornare `/privacy` (§6.3).
4. PR separata che rimuove la `rewrite` da `next.config.ts`.
5. **Rollback**: revert di quella PR. `vigab-links` resta online per 30 giorni,
   poi viene archiviato.

### 3.4 Codici riservati

`RESERVED_SHORT_CODES` (da #5, che già include `privacy`) va esteso con le
nuove route statiche che hanno un nome valido come short code:

- `opengraph-image` (Wave 2);
- `p` (eventuali pagine multiple; oggi già escluso dal minimo di 2 caratteri,
  ma va reso esplicito).

`contact.vcf` e `openapi.json` contengono un punto, quindi la regex li esclude
già. Prima del merge, una query verifica che nel DB non esistano già codici o
alias con questi nomi.

---

## 4. Cache e invalidazione

File: `src/lib/bio-cache.ts`, sullo stesso schema di `url-cache.ts` di #4.

- `getRootBioPageCached()`: `unstable_cache` con chiave `["bio-root-v1"]`,
  tag `BIO_CACHE_TAG = "bio"`, `revalidate: 3600` come rete di sicurezza.
- Il payload contiene la pagina e **tutti** i blocchi attivi, compresi quelli
  programmati, con lo `short_code` corrente già risolto con una `JOIN` su `urls`.
  Il filtro temporale avviene al render (§3.2), quindi la programmazione non
  dipende dalla durata della cache.
- `revalidateBio()` = `revalidateTag(BIO_CACHE_TAG)`. Va chiamata:
  - da ogni mutazione bio (handler ts-rest);
  - nei percorsi URL che cambiano lo `short_code` di un URL usato dalla bio:
    `renameShortCode`, `promoteAlias`, `insertAlias` con unione. Va chiamata
    accanto a `revalidateUrlCodes()`, sia in `route.ts` sia in `actions.ts`.

Includere anche `createShortUrl` con alias iniziali, che chiama a sua volta
`insertAlias`. Invalidare dopo il commit anche in questo percorso, mantenendo
l’invalidazione di #4 per primario, vecchio codice e alias trasferiti. Se le
destinazioni differiscono, rollback senza spostare blocchi né invalidare.
La rinomina oggi passa dalla server action. Coprire ogni punto di ingresso
esistente senza introdurre un endpoint di rinomina.

La cache pubblica conserva timestamp ISO, da convertire prima dei confronti
(`starts_at <= now < ends_at`, estremi nulli aperti). Usare la stessa lettura
per pagina e metadata, senza esporre profilo o immagini di una bozza.
Inviare al client solo i blocchi visibili. L’editor legge direttamente dal DB
con risposta privata `no-store`, inclusi i blocchi disattivati.

Un unico tag globale basta: le scritture sono rare e c'è una sola pagina.

---

## 5. Layout e temi

### 5.1 `<BioPageView />`

- Componente **di sola presentazione**: riceve `page` e `blocks` già filtrati.
  Niente fetch, niente `async`, niente import server-only.
- Così funziona sia nella pagina pubblica (server component) sia nell'anteprima
  dell'editor, dove riceve lo stato non ancora salvato.
- Nell'MVP la pagina pubblica non ha componenti client. Nella Wave 2 si
  aggiunge un'isola per "copia negli appunti" e il QR, caricato con
  `import()` solo al click.

### 5.2 Responsive con container query

Il root di `BioPageView` dichiara `container-type: inline-size`. Tutti i
breakpoint sono **container query**, non media query: l'anteprima "Mobile"
dentro `/admin` deve comportarsi come un telefono anche se la finestra è larga.

| Larghezza del contenitore | Bento | List |
| :--- | :--- | :--- |
| `< 640px` | Profilo sopra, griglia a 2 colonne | Colonna unica |
| `640–1023px` | Profilo sopra, griglia a 4 colonne | Colonna centrata, max 560px |
| `≥ 1024px` | Profilo sticky a sinistra (300px) + griglia a 4 colonne | Colonna centrata, max 560px |

### 5.3 Griglia Bento

- **Una griglia per ogni sezione.** Un blocco `section` chiude la griglia
  corrente e ne apre una nuova sotto l'intestazione. Le card non possono più
  finire sopra l'intestazione della propria sezione.
- **Niente `grid-auto-flow: dense`.** Ordine visivo, ordine del DOM, ordine del
  focus e ordine scelto nell'editor coincidono (WCAG 2.4.3). I buchi eventuali
  si vedono nell'anteprima e si correggono cambiando dimensione o posizione.
- `grid-auto-rows: 136px`, con `line-clamp` (titolo 2 righe, sottotitolo 2 righe).
  I limiti di lunghezza del DDL (80 / 140 caratteri) sono pensati per stare
  nelle card.
- Dimensioni:

  | `bento_size` | 4 colonne | 2 colonne |
  | :--- | :--- | :--- |
  | `1x1` | 1 col × 1 riga | 1 col × 1 riga |
  | `2x1` | 2 col × 1 riga | 2 col × 1 riga |
  | `2x2` | 2 col × 2 righe | 2 col × 2 righe |

- In modalità `list`, `2x2` o `is_featured` producono la variante "rich" della
  card; `1x1` e `2x1` la variante normale.

### 5.4 Temi

Ogni tema è un insieme di variabili CSS `--bio-*` su `[data-bio-theme="…"]`
(sfondo, superficie, bordo, testo, testo secondario, accento,
testo-su-accento).

| Tema | Fase | Note |
| :--- | :--- | :--- |
| `minimal-dark` | MVP | Coerente con lo stile attuale di `vigab.cc`. |
| `warm-editorial` | MVP | Palette di `vigab-links/style.css` (`#f5f1e8` / `#fffaf0`, accenti `#176b5d` e `#c4663b`): continuità visiva al cutover. |
| `clean-light` | Wave 2 | Sfondo `#f7f7f9`, card bianche, ombre leggere. |
| `frosted-glass` | Wave 2 | Gradiente basato sull'accento e `backdrop-filter` limitato alle card. Fallback opaco con `@supports not (backdrop-filter: blur(1px))`. |

Colore d'accento:

- il colore del testo sopra l'accento (bianco o nero) si calcola dalla
  luminanza, per garantire un contrasto ≥ 4.5:1;
- l'editor avvisa se l'accento usato come colore di testo sullo sfondo del tema
  scende sotto 3:1.

Animazioni (hover, apertura QR) disattivate con `prefers-reduced-motion: reduce`.
Focus sempre visibile con `:focus-visible`.

### 5.5 Icone

`src/lib/bio-icons.ts` esporta un registro chiuso di circa 30 icone, importate
una per una da `@icons-pack/react-simple-icons` e `lucide-react`:

```ts
export const BIO_ICONS = { github: SiGithub, linkedin: SiLinkedin, mail: Mail, … }
export type BioIconKey = keyof typeof BIO_ICONS
```

`icon_key` è validato contro le chiavi del registro. Non si fa mai lookup per
nome dinamico sull'intera libreria, che porterebbe migliaia di icone nel bundle.

### 5.6 Immagini

- **MVP**: solo l'avatar, servito da `/public/bio-assets/` (URL `/bio-assets/…`) oppure da un host in
  `BIO_IMAGE_HOSTS`, sempre tramite `next/image`.
- `next/image` fa da proxy: il browser del visitatore non contatta mai il dominio
  esterno, quindi il suo IP non arriva a terze parti.
- `images.remotePatterns` in `next.config.ts` elenca **solo** gli host di
  `BIO_IMAGE_HOSTS`, mai `**`. Altrimenti chiunque potrebbe usare
  l'ottimizzatore immagini di Vercel come proxy a spese del progetto.
- **Wave 2** (blocco `image`): stessa regola. Se servisse caricare file, si
  valuterà Vercel Blob in quel momento.
- `alt` obbligatorio nell'editor (`avatar_alt`, `image_alt`); vuoto solo se
  l'immagine è dichiarata decorativa.

---

## 6. Analytics

### 6.1 Click dalla bio (MVP)

- Ogni card collegata a uno short link usa un normale
  `<a href="/<short_code>?src=bio">`, **non** `<Link>` di Next. Così nessun
  prefetch genera click fantasma.
- In `src/app/[shortCode]/route.ts`:
  `const fromBio = new URL(request.url).searchParams.get("src") === "bio"`.
  Il parametro non viene mai inoltrato alla destinazione. Le richieste `HEAD`
  continuano a non registrare nulla.
- In `src/lib/analytics-service.ts`:
  - nuova costante `BIO_SCOPE = -2`;
  - `RecordClickInput` riceve `fromBio: boolean`;
  - la CTE di `recordClick` (oggi fissa a due scope, route e link) viene
    generalizzata a N scope, con dedup giornaliera per ogni scope;
  - `getAnalytics` aggiunge lo scope "Dalla bio page" quando ha dati;
  - solo se `fromBio`, aggiungere una riga con token HMAC `${urlId}:bio`.
    Usare chiave `source:bio` (non valida come alias) e aggiornare `schemas.ts`.
    Conservare un solo incremento del contatore URL e dell’eventuale alias.
  - `promoteAlias` non tocca `-2`. Nell’unione di alias, #4 sposta i bucket
    e i dati per paese dell’URL assorbito su quello che resta (lo scope `0`
    diventa il nuovo alias, gli scope sentinella come `-1` e `-2` si sommano),
    quindi anche lo storico bio viene conservato.
  - Il redirect conta il click solo se il codice punta ancora al target
    catturato, altrimenti lo risolve di nuovo (`countClick` in #4). Lo scope
    bio va registrato sul target effettivamente accreditato.
- Documentare `-2` in `CLAUDE.md` (sezione Database) e in `analytics-schema.ts`.
- Limite accettato: chiunque può aggiungere `?src=bio` a uno short link e
  gonfiare il contatore della bio. Il contatore totale del link resta corretto.
- I blocchi con `direct_url` (`mailto:`, `tel:`, link esterni) **non** sono
  tracciati. L'editor lo indica e propone di creare uno short link.

### 6.2 Visualizzazioni di pagina e CTR (Wave 2)

- Nuova tabella `bio_page_view_buckets (page_id, bucket_type, bucket_start,
  views_count, unique_estimated_count)`, più la relativa tabella di dedup. Le
  tabelle esistenti hanno `url_id REFERENCES urls`, quindi non si possono
  riusare.
- Stesso HMAC giornaliero senza cookie di `analytics-service.ts`, registrato in
  `after()` dalla pagina `/`.
- Si escludono gli user-agent dei crawler di anteprima (Slack, WhatsApp,
  Telegram, Twitterbot, ecc.) per non gonfiare le visualizzazioni.

### 6.3 Privacy

Aggiornare `/privacy` prima del cutover:

- la bio page usa lo stesso conteggio aggregato e senza cookie dei redirect;
- le immagini passano dal proxy `next/image`;
- nella Wave 2: visualizzazioni di pagina e, se attivata, la vCard (dati di
  contatto pubblicati volontariamente).

---

## 7. API e permessi

### 7.1 Contratto

`src/lib/bio-contract.ts` definisce un router ts-rest dedicato, unito al
contratto principale in `contract.ts`. Il modulo resta separato, ma compare
nell'OpenAPI e segue la catena descritta in `CLAUDE.md`.

| Metodo e path | Permesso | Note |
| :--- | :--- | :--- |
| `GET /bio/page` | `bio:read` | Pagina radice e tutti i blocchi, compresi i non attivi. |
| `PUT /bio/page` | `bio:write` | Crea o aggiorna la pagina radice. |
| `POST /bio/blocks` | `bio:write` | |
| `PATCH /bio/blocks/:id` | `bio:write` | |
| `DELETE /bio/blocks/:id` | `bio:write` | |
| `PUT /bio/blocks/order` | `bio:write` | Body `{ ids: number[] }`. Una transazione; l'insieme degli id deve coincidere con i blocchi della pagina. |

- Usare `await authorizeApi(canReadBio)` su GET e `await authorizeApi(canWriteBio)`
  sulle mutazioni. In caso di diniego restituire subito `auth.response`.
  Ereditare `commonResponses` 401/403 di #5 e verificare l’OpenAPI generato.
  Dopo il commit chiamare `revalidateBio()` e aggiornare la query dell’editor.
- GET senza radice restituisce 404 e apre lo stato iniziale dell’editor.
  PUT usa `ON CONFLICT (is_root) WHERE is_root`. Per le mutazioni dei blocchi
  bloccare la radice con `FOR UPDATE` nella stessa transazione e limitare le
  query al suo ID. Rifiutare ID duplicati, mancanti o estranei nel riordino.
  Per PATCH validare con Zod il blocco risultante dopo l’unione con i dati
  esistenti. Dichiarare 400 e 404 dove applicabili nel contratto.
- Gli errori di vincolo (`23514` CHECK, `23503` FK) diventano `400` con un
  messaggio leggibile.

### 7.2 Short link dall'editor

| Azione | Permesso richiesto |
| :--- | :--- |
| Card con `direct_url` | `bio:write` |
| Scegliere uno short link esistente | `bio:write` **e** `urls:read` (usa l'API `/api/urls` esistente) |
| Creare un nuovo short link dalla card | `bio:write` **e** `urls:write`. Il link viene creato con il tag `bio` e compare normalmente in Short Links. |

Un utente con solo il ruolo `bio` può quindi usare soltanto link diretti. È una
regola da applicare sul server. Per POST e PATCH con `url_id` non nullo
verificare `canReadUrls(auth.caller.roles)` prima del lookup, anche per ID
inesistenti (403). Senza quel permesso il GET restituisce un riferimento
opaco (`hasShortLink: true`), senza ID, codice, destinazione o statistiche.
Un PATCH che omette il riferimento lo conserva. Nell’editor mostrare un
segnaposto e non montare le query URL, tag o analytics senza `urls:read`.
Per creare un link usare il POST URL di #5, poi associare l’ID restituito.
Se il secondo salvataggio fallisce, riprovare con lo stesso ID.

### 7.3 `/admin`

- Gate di `src/app/admin/page.tsx`: `canReadUrls(roles) || canReadBio(roles)`.
- Conservare i controlli OIDC di #5 e il bypass esplicito solo in sviluppo.
  Sostituire il singolo `canWrite` con permessi distinti per modulo, calcolati
  sull’intero array di ruoli. Applicarli anche ai componenti figli e alle
  scorciatoie da tastiera.
- `Dashboard` riceve i permessi e mostra le schede:
  - **Short Links** se `canReadUrls`;
  - **Bio** se `canReadBio`.

  Con una sola scheda disponibile, quella si apre direttamente.
- Lo stato read-only (`viewer`) disabilita i comandi di scrittura, come già fa
  #5 per gli URL.

---

## 8. Editor (scheda Bio in `/admin`)

- **Sinistra**:
  - *Profilo e stile*: dati profilo, layout `bento`/`list`, tema, accento,
    stato di pubblicazione.
  - *Blocchi*: elenco ordinabile, dimensioni `1×1 · 2×1 · 2×2`, attivo/non
    attivo. Con `urls:read`, mostrare i click bio degli ultimi 30 giorni
    per URL (scope `-2`, somma dei bucket giornalieri). Due card con lo stesso
    URL condividono il dato. Deduplicare le query per URL.
- **Destra**: anteprima con lo stesso `<BioPageView />` e con
  `selectVisibleBlocks()`, alimentata dallo stato locale non salvato.
  - *Mobile*: contenitore largo 390px.
  - *Desktop*: contenitore largo 1280px, ridotto con `transform: scale()` per
    entrare nel pannello. Grazie alle container query il layout è quello vero.
- **Riordino**: `@dnd-kit/core` + `@dnd-kit/sortable` (nuove dipendenze), con
  sensore da tastiera. In più, pulsanti ↑/↓ su ogni blocco come alternativa
  accessibile. Il salvataggio usa `PUT /bio/blocks/order`.
- Cancellare uno short link usato da un blocco mostra l'errore di §2.2 senza rivelare
  il nome del blocco agli utenti privi di `bio:read`.

---

## 9. Wave 2 — dettagli

| Feature | Implementazione |
| :--- | :--- |
| Temi `clean-light`, `frosted-glass` | Solo nuove variabili CSS (§5.4); i valori sono già ammessi dal `CHECK`. |
| Blocco `copy` | Isola client per copia negli appunti, con conferma visiva e annuncio `aria-live`. |
| Blocco `image` | `image_url` + `image_alt`, regole di §5.6. Collegamento facoltativo. |
| Programmazione | Selettore data/ora nell'editor e badge "Programmato" / "Scaduto". La logica di §3.2 è già nell'MVP. |
| Share + QR | Pulsante sulla pagina pubblica; `qr-code-styling` con `import()` solo al click. Colonna `show_share_qr`. |
| vCard | `src/app/(bio)/contact.vcf/route.ts` → `/contact.vcf`. Fuori da `/api`, che è riservato alle API autenticate. vCard 3.0 con escaping di `\`, `,`, `;` e a capo, `charset=utf-8`. Colonna `vcard_config`. |
| Open Graph dinamica | `src/app/(bio)/opengraph-image.tsx` con `ImageResponse`, colori del tema. Nel gruppo `(bio)` non viene ereditata da `/admin` o `/privacy`. Aggiungere `opengraph-image` ai codici riservati (§3.4). |
| Visualizzazioni e CTR | §6.2. |

Rimandati, con le condizioni per riprenderli:

- **Anteprima Open Graph automatica**: solo per `bio:write`. Richiede:
  - risoluzione DNS con verifica di **tutti** gli IP (privati, loopback,
    link-local, IPv6 e IPv4-mapped);
  - connessione sull'IP verificato;
  - massimo 3 redirect, ciascuno verificato di nuovo;
  - risposta massima 512 KB, solo `text/html`, timeout 4s.
- **Card GitHub**: `GITHUB_TOKEN` (le chiamate anonime hanno un limite di 60
  l'ora) e un aggiornamento periodico tramite Vercel Cron, con salvataggio in
  una colonna `metadata JSONB` aggiunta in quel momento. Nessuna chiamata
  esterna durante il render pubblico.
- **Più pagine** (`/p/<slug>`): §2.

---

## 10. Ordine di esecuzione

| # | Passo | File principali |
| :--- | :--- | :--- |
| 0 | Merge di #4, verifica e merge di #5 (§0.1) | — |
| 1 | Schema, validazione, service e cache | `bio-schema.ts`, `db-schema.ts`, `validations.ts`, `bio-service.ts`, `bio-cache.ts` |
| 2 | Integrità con lo shortener | `url-service.ts` (§2.2), `actions.ts`, `api/[...ts-rest]/route.ts` (`revalidateBio`) |
| 3 | Analytics click dalla bio | `analytics-service.ts`, `[shortCode]/route.ts`, `CLAUDE.md` |
| 4 | API | `bio-contract.ts`, `contract.ts`, `api/[...ts-rest]/route.ts` |
| 5 | Layout pubblici e vista | `layout.tsx`, `admin/layout.tsx`, `(bio)/page.tsx`, `components/bio/*`, `bio-icons.ts`, `next.config.ts` (`remotePatterns`) |
| 6 | Editor | `admin/page.tsx`, `dashboard.tsx`, `components/bio/editor/*` |
| 7 | Privacy e codici riservati | `privacy/page.tsx`, `validations.ts` |
| 8 | Contenuti e pubblicazione | dati, dall'editor |
| 9 | Cutover | PR separata: rimozione della `rewrite` |
| 10 | Wave 2 | §9 |

Ogni passo da 1 a 7 può essere una PR a sé. Fino al passo 9 `/` continua a
servire `vigab-links`.

**Ambienti di preview**: le build di preview non eseguono migrazioni (#4).
Prima di provare il branch su un deploy di preview, eseguire `pnpm db:migrate`
sul DB di preview. Se preview e produzione condividono il DB, la scheda Bio
della preview resta inutilizzabile finché la migrazione non arriva in
produzione.

---

## 11. Test e definizione di "fatto"

Test con PGlite (`src/lib/test-postgres.ts`):

- **Vincoli**: seconda pagina radice rifiutata; destinazione obbligatoria per
  `link`/`social`; doppia destinazione rifiutata; finestra di programmazione
  invalida rifiutata; riordino con posizioni scambiate in una transazione.
- **Integrità**: cancellare un URL usato da un blocco fallisce con un errore
  leggibile; `insertAlias` con unione sposta `bio_blocks.url_id` sull'URL
  rimasto; `renameShortCode` e `promoteAlias` invalidano la cache bio.
- **Sicurezza**: `isSafeHref` rifiuta `javascript:`, `data:`, `file:`, URL
  malformati; un blocco con `href` non valido già presente nel DB non viene
  renderizzato; `isAllowedImageUrl` rifiuta host fuori lista.
- **Permessi**: ogni endpoint bio risponde `401` senza sessione e `403` senza
  il permesso giusto; `bio`-only non può creare né elencare short link.
- **Analytics**: un click con `?src=bio` incrementa link, route e `-2`; senza
  parametro non tocca `-2`; `HEAD` non registra nulla.
- **Funzioni pure**: `selectVisibleBlocks` (attivo, finestra temporale ai
  bordi, `href` non validi); calcolo del colore del testo sull'accento.

Test di integrazione sulla base combinata di #4 e #5:

- Eseguire il bootstrap due volte su DB vuoto e su dati preesistenti. Provare
  unione via creazione e aggiunta alias, collisione con destinazione diversa,
  rollback, promozione e rinomina con cache già popolata. Verificare 307,
  destinazione e conteggi per primario e alias dopo ogni operazione.
- Provare richieste dirette con `bio` (anche ID inventato), `urls` (nessun
  accesso bio), `viewer` (sole letture), `bio + viewer` (associazione senza
  creazione URL) e `admin`. Verificare anche la dashboard e le richieste di rete.
- Su preview isolata disattivare la rewrite per provare la vera home.
  Verificare pubblicazione, ritiro, metadata, cambio di finestra a cache calda
  e 404 senza dati privati. Ripetere dopo il cutover e verificare il rollback.

Prima del merge di ogni PR:

- `pnpm exec biome ci .`, `pnpm test`, `pnpm build` superati;
- `pnpm build:analyze`: il chunk di `/` non contiene TanStack Query, Radix,
  Sonner, `qr-code-styling` né `@dnd-kit`;
- controllo manuale di `/` e dell'anteprima a 390px, 768px e 1280px, con i due
  temi dell'MVP, da tastiera.
