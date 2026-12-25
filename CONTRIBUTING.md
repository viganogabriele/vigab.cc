# Contributing

Bug reports, corrections to the documentation and pull requests are welcome.
Everybody follows the [code of conduct](CODE_OF_CONDUCT.md).

- **A bug:** open an issue with what you did, what you expected and what happened.
- **A security problem:** do not open an issue, read [SECURITY.md](SECURITY.md).
- **An idea:** open an issue before you write the code, so that nobody works on
  something that does not fit. The project is for one owner or a small team:
  accounts with separate links, for example, are out of scope.
- **A provider or a platform you tried:** tell what worked in
  [Signing in](docs/sign-in.md#providers) or
  [Self-hosting](docs/self-hosting.md).

## Work on the code

You need Node.js 24, pnpm 10 and a PostgreSQL. With Docker:

```bash
git clone https://github.com/viganogabriele/vigab.cc.git
cd vigab.cc
pnpm install

docker run -d --name links-dev -p 127.0.0.1:5432:5432 \
  -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=links postgres:17-alpine

cat > .env.local <<'EOF'
DOMAIN=localhost:6111
DB_URL=postgresql://postgres:dev@localhost:5432/links
ALLOW_ANONYMOUS_LOCAL_ADMIN=true
EOF

pnpm dev
```

Open <http://localhost:6111/admin>. `ALLOW_ANONYMOUS_LOCAL_ADMIN` skips the
sign-in, only in development.

[`CLAUDE.md`](CLAUDE.md) describes the architecture and the conventions, for
people as much as for coding agents.

## Before a pull request

```bash
pnpm check:fix    # lint and format
pnpm test         # needs no database
pnpm build
```

The same checks run on the pull request, which also installs the app with Compose
and uses it (`scripts/smoke.mjs`).

- Keep one change for each pull request, and say how you checked it.
- Changes of the tables are idempotent SQL that also works while the previous
  version is still running.
- A new setting goes in `src/env.ts` and in
  [`docs/configuration.md`](docs/configuration.md): a test compares them.
- Tools that write code are fine. You are responsible for what you send: read it
  and understand it first.

By contributing you agree that your work is published under the
[AGPL-3.0](LICENSE), like the rest of the project.

## Releases

For maintainers: update `CHANGELOG.md` and the version in `package.json`, then
publish a GitHub release with a tag such as `v0.2.0`. The workflow builds the image
for both architectures and moves `latest` to it.
