import type { Metadata } from "next"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { env } from "@/env"

export const metadata: Metadata = {
  title: "Privacy — Analytics",
  description:
    "How this URL shortener collects minimal, anonymous, aggregated click analytics.",
}

const CONTACT_EMAIL = "info@viganogabriele.com"

function Item({ children }: { children: React.ReactNode }) {
  return <li className="text-sm text-muted-foreground">{children}</li>
}

export default function PrivacyPage() {
  return (
    <div className="container mx-auto max-w-3xl p-6 space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold">Privacy & Analytics</h1>
        <p className="text-muted-foreground">
          {env.DOMAIN} collects the minimum necessary to give link owners basic,
          anonymous click statistics. This page explains exactly what is and
          isn&apos;t collected.
        </p>
        <p className="text-sm text-muted-foreground">
          Data controller: <strong>Gabriele Viganò</strong>, an individual
          acting in a personal (non-commercial) capacity — contact{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What we collect</CardTitle>
          <CardDescription>
            Almost everything kept is aggregated statistics; the only exception
            is a short-lived deduplication hash described below.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 list-disc pl-5">
            <Item>Total click counts per link and per alias.</Item>
            <Item>
              Clicks grouped into time buckets (by hour, day and month). Only
              the bucket is stored — never a precise per-click timestamp.
            </Item>
            <Item>
              Approximate <strong>country-level</strong> click counts. When the
              country can&apos;t be determined it is recorded as{" "}
              <strong>&quot;Unknown&quot;</strong>.
            </Item>
            <Item>
              Daily click counts per <strong>referring site</strong>. Only its
              host name is stored (for example <em>instagram.com</em>), never
              the address of the page. Without one we record &quot;Direct&quot;.
            </Item>
            <Item>
              Daily click counts per <strong>kind of device</strong>: mobile,
              tablet, desktop, bot or unknown. We do not store the model,
              browser or operating system.
            </Item>
            <Item>
              Daily totals of which <strong>printed QR code</strong> was scanned
              and, when a link leads to several versions of a page, which
              version was opened.
            </Item>
            <Item>
              For some links, daily totals of{" "}
              <strong>what happened next</strong> on a site of the owner, such
              as a sign-up. The destination then receives the name of the link
              in its address (<code>vgb=…</code>
              ). It is the same for everyone who opens that link, and says
              nothing about you.
            </Item>
            <Item>
              Addresses of this site that <strong>do not exist</strong>, with
              how many times they were asked for and the last day, to find
              misprinted links. They are deleted after 90 days at most without a
              new request.
            </Item>
            <Item>
              An <strong>estimated</strong> number of unique clicks per day (see
              below).
            </Item>
            <Item>
              A short-lived, link-scoped daily{" "}
              <strong>deduplication hash</strong> — the only per-visitor value
              stored, and only to avoid counting the same person twice in one
              day. It is deleted within roughly 24–48 hours (see below).
            </Item>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What we do not do</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 list-disc pl-5">
            <Item>
              We do not use cookies to count or recognise visitors. The few we
              can set are described below.
            </Item>
            <Item>
              We do not use localStorage or sessionStorage for tracking.
            </Item>
            <Item>We do not fingerprint your browser or device.</Item>
            <Item>We do not build user profiles.</Item>
            <Item>
              We do not track you across different days or different links.
            </Item>
            <Item>
              We do not use any third-party analytics or tracking scripts.
            </Item>
            <Item>
              We do not store your raw IP address or your raw User-Agent string.
            </Item>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How unique clicks are estimated</CardTitle>
          <CardDescription>
            Without cookies, and without any direct identifiers or profiles.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            When you open a short link, your IP address and User-Agent are used
            only for a brief moment, in memory, to (1) look up an approximate
            country, (2) tell phones, tablets and computers apart and (3)
            compute a one-way hash. Both values are then immediately discarded —
            they are never written to our database, logs or error reports.
          </p>
          <p>
            The hash is produced with HMAC-SHA256 using a secret key, and it
            includes the current date. Because the date is part of the input,
            the hash <strong>changes every day</strong>: the same visitor
            produces a different, unrelated hash tomorrow. This lets us avoid
            double-counting a visitor within a single day, while making it
            impossible to follow anyone from one day to the next. The hash is
            also scoped to a single link, so it can&apos;t be used to correlate
            activity across links.
          </p>
          <p>
            These short-lived hashes are the only per-visitor value stored, and
            they are automatically deleted shortly after the day they belong to
            (within roughly 24–48 hours). Only the aggregate counts survive.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Links that lead to several versions</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>
            Some links send part of their visitors to one version of a page and
            the rest to another. The choice is computed, in memory, from your IP
            address and User-Agent with a secret key, so that you find the same
            version when you come back. Nothing of that is stored: only the
            totals of each version are kept.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cookies</CardTitle>
          <CardDescription>
            None of them is needed to open an ordinary link or page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 list-disc pl-5">
            <Item>
              A bio page with a password sets one after you type it, so that it
              stays open until you close the browser.
            </Item>
            <Item>
              The people who manage this site can leave their own visits out of
              the statistics. Their browser then keeps a cookie that says only
              that.
            </Item>
            <Item>
              Signing in to the dashboard sets an encrypted session cookie.
            </Item>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password-protected links and pages</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>
            When you submit a password for a protected link or page, we count
            the attempts to stop people from guessing it. The counter is tied to
            a one-way daily hash of your IP address, scoped to it, and is
            deleted within roughly 24–48 hours. The password you type is never
            stored.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bio page</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            Short links opened from the bio page use the same aggregated,
            cookie-free click counting as other redirects. For every block of
            the page, direct links included, we also keep a daily total of
            clicks. When you click a block your browser sends us only which
            block it was, and nothing about you is stored with it.
          </p>
          <p>
            Visits to the bio page are counted in daily totals. To estimate
            unique visitors, the same short-lived, daily-rotating hash is used
            as for clicks. As for clicks, we also keep daily totals by country,
            kind of device and where the visit came from: the name of the site,
            or a word the owner put in the link. No cookies are set, except
            after the password of a protected page.
          </p>
          <p>
            Searching the page and showing its QR code happen in your browser:
            nothing you type there reaches us.
          </p>
          <p>
            If offered, the contact card contains only details the owner chose
            to publish.
          </p>
          <p>
            Videos, music and calendars of other sites (YouTube, Spotify,
            Cal.com) are loaded <strong>only after you press them</strong>. From
            then on that site receives your IP address and can use cookies under
            its own privacy policy. Latest posts and repository details are
            fetched by our server, so those sites never see you.
          </p>
          <p>
            If a page is available in two languages, the language preference
            sent by your browser picks one. It is not stored.
          </p>
          <p>
            Bio page images are served through the Next.js image proxy
            (next/image), so your browser loads them from this site.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Geolocation</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Country information is approximate and derived at the network edge.
            We only ever learn a country — never a city, region, precise
            location, ISP or network operator. If geolocation is unavailable the
            country is recorded as &quot;Unknown&quot;.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hosting & international data transfers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            The service (application and database) is hosted on{" "}
            <strong>Vercel</strong> (Vercel Inc., USA), whose network edge also
            provides the approximate country lookup. DNS and content delivery
            are provided through <strong>Cloudflare</strong> (Cloudflare, Inc.,
            USA). These providers act as data processors on our behalf and may
            transiently process technical connection data (such as your IP
            address) to deliver the site.
          </p>
          <p>
            Because these providers are based in the United States, the limited
            data involved — the aggregate statistics and the short-lived daily
            hashes stored in the database — may be transferred outside the EU.
            Each provider offers its own safeguards for this transfer:
          </p>
          <ul className="space-y-2 list-disc pl-5">
            <Item>
              <strong>Vercel</strong> — certified under the EU–US Data Privacy
              Framework and relying on the EU Standard Contractual Clauses in
              its Data Processing Addendum (
              <a
                href="https://vercel.com/legal/dpa"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                vercel.com/legal/dpa
              </a>
              ).
            </Item>
            <Item>
              <strong>Cloudflare</strong> — relying on the EU–US Data Privacy
              Framework and the EU Standard Contractual Clauses via its Data
              Processing Addendum (
              <a
                href="https://www.cloudflare.com/trust-hub/gdpr/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                cloudflare.com/trust-hub/gdpr
              </a>
              ).
            </Item>
          </ul>
          <p>
            You can obtain a copy of the applicable safeguards from each
            provider at the links above, or by contacting us at{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Legal basis & retention</CardTitle>
          <CardDescription>
            Under the EU GDPR and, for Italian users, Legislative Decree
            196/2003 as amended.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            Almost everything retained here is anonymous, aggregated statistics
            that do not identify anyone. The single exception is the short-lived
            daily hash described above, which may qualify as{" "}
            <strong>pseudonymised personal data</strong> for the ~24–48 hours it
            exists. The legal basis for this minimal processing is our{" "}
            <strong>legitimate interest</strong> (Art. 6(1)(f) GDPR) in
            understanding basic, non-identifying traffic to our own links, using
            the most privacy-protective method we could implement — no cookies,
            no profiling, no cross-day or cross-site tracking.
          </p>
          <p>
            <strong>Retention:</strong> aggregate counts (by time bucket,
            country, referring site, kind of device, printed code and version)
            are kept for as long as the link exists; the daily deduplication
            hashes are deleted automatically within roughly 24–48 hours. Changes
            that the owners make to their links, with the name of who made them,
            are kept for one year.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your rights & contact</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            We store no identifying cookies, no direct identifiers and no raw IP
            or User-Agent; the only per-visitor value we keep is the short-lived
            daily hash above, which we cannot reverse to identify a person.
            Where applicable law grants you rights of access, rectification,
            erasure, restriction or objection to processing, you can exercise
            them by writing to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
              {CONTACT_EMAIL}
            </a>
            . Note that, as we keep only anonymous aggregates and short-lived
            hashes we cannot reverse, we may be unable to locate data relating
            to a specific person.
          </p>
          <p>
            If you are in the EU you also have the right to lodge a complaint
            with your supervisory authority — in Italy, the{" "}
            <a
              href="https://www.garanteprivacy.it"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              Garante per la protezione dei dati personali
            </a>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
