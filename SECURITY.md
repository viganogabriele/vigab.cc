# Security

## Report a problem

Please do not open a public issue. Use GitHub's private form instead: on the page
[Security](https://github.com/viganogabriele/vigab.cc/security) of the repository,
press **Report a vulnerability**. Only the maintainers can read it.

Say which version you use, how to reproduce the problem and what someone could do
with it. This is a project of one person in their free time, so there is no promised
time for an answer and no reward, but reports are read before anything else.

## Which versions get corrections

Only the last release. Upgrades are described in
[Self-hosting](docs/self-hosting.md#upgrades).

## What counts

Anything that lets someone without permission read or change links, pages,
statistics or settings, get into the dashboard, reach the private network of the
server, or learn who visited a link.

These are known and documented, not vulnerabilities:

- [plain HTTP](docs/self-hosting.md#on-your-local-network) can be read on the
  network;
- a server [without a reverse proxy](docs/self-hosting.md#behind-a-proxy) cannot
  tell visitors apart;
- an admin can point a link to any address.
