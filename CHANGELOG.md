# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org). Before 1.0, a new minor
version can ask for a change in the settings.

## Unreleased

The first version meant for everybody, not only for the site it began on.

### Before you upgrade

- **Set `DOMAIN` or `PUBLIC_URL`.** There is no default address any more, and a
  server without one does not start. On Vercel the production domain of the project
  is used when both are missing.
- **Set `SITE_NAME`, `SITE_DESCRIPTION` and `SITE_LOGO`** for your own name and
  logo, and **`PRIVACY_CONTROLLER`, `PRIVACY_CONTACT` and `PRIVACY_HOSTING`** for the
  privacy page. The program no longer brings those of its author.
- Everybody has to sign in once more, because the session cookie has a new name.
- `/bio-assets/avatar.png` is not part of the program any more. If a page uses it,
  upload the picture in the editor first.
- The image `latest` is now the last release. Use `main` for the last change.
- A request to the API that writes a whole bio page without `lang` now makes it
  English, not Italian. Pages that exist keep their language.

### Added

- Sign-in with a password, for sites without an identity provider. A code in the
  log of the server protects the first setup, and `scripts/admin.ts` replaces a lost
  password. Sites that use a provider do not get it unless they ask for it.
- `compose.yaml`: the app, PostgreSQL, secrets made at the first start and, if you
  want, HTTPS.
- Images for `arm64`.
- `PUBLIC_URL`, also with plain HTTP and a port, for a local network.
- Secrets from files, with `_FILE` after the name of the variable.
- More identity providers: roles by email, in nested claims and in objects,
  `OIDC_CLIENT_AUTH`, `OIDC_REQUIRE_VERIFIED_EMAIL` and `OIDC_LOGOUT`.
- `/api/health`, and the health check of the image.
- A welcome page on a new site, and notices in the dashboard about what is still to
  set.
- Outside Vercel the daily jobs run by themselves, without a cron job.
- The license, AGPL-3.0, and the documents for contributors.

### Changed

- New API tokens begin with `lnk_`. Those that begin with `vgb_` keep working.
- Webhooks also send `X-Webhook-Event`, `X-Webhook-Timestamp` and
  `X-Webhook-Signature`. The headers that begin with `X-Vigab-` are still there.
- The command line is now `tools/shorten.mjs`, with `SHORTENER_URL` and
  `SHORTENER_TOKEN`. The old names of the variables still work.
- The themes “PoliNetwork” and “Gabriele” are now called “Network” and “Blueprint”.
  Pages that use them do not change.

### Fixed

- The counters of wrong passwords of bio pages are deleted after a day also when
  nobody tries again.
- Copying to the clipboard works on sites without HTTPS.

## 0.1.0 - 2026-12-22

The first release.
