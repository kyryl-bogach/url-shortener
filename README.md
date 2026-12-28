# URL shortener

[![CI](https://github.com/kyryl-bogach/url-shortener/actions/workflows/ci.yml/badge.svg)](https://github.com/kyryl-bogach/url-shortener/actions/workflows/ci.yml)

A small, self-hosted URL shortener. You choose the name, it redirects to any web page.
It runs at [link.bogach.es](https://link.bogach.es). For example, [link.bogach.es/CV](https://link.bogach.es/CV) opens my CV.

<p>
  <img src="docs/admin.png" alt="Admin page on a desktop: a form for a new link, a search field and a list of links" width="74%">
  <img src="docs/admin-phone.png" alt="The same admin page on a phone" width="19.2%">
</p>

## What it does

- **Custom names.** `/CV` and `/cv` are two different links.
- **Clean previews.** Every client gets a plain redirect, so search engines and chat apps show the target page.
- **Fast admin page.** Create, search, copy, edit and delete links with the mouse, the keyboard or a phone.
- **Dead link warning.** The app checks each target every hour and marks the ones that are gone.
- **Private click counts.** The app stores one number for each link and day. It stores no IP address, cookie or browser data.

## Architecture

One Node.js process and one SQLite file.

```mermaid
flowchart LR
  V[Visitor] --> P[nginx-proxy, TLS]
  A[Admin] --> P
  P -->|link.example.com| R[Redirects]
  P -->|admin.link.example.com| U[Admin page]
  subgraph App container
    R --> D[(SQLite)]
    U --> D
  end
```

The first version used MongoDB, an Express API and a separate React app. That was too much for a handful of links.
This version keeps only what the job needs:

| Choice | Reason |
|---|---|
| [Hono](https://hono.dev) on Node.js 24 | The only framework. Node.js runs the TypeScript files directly, so there is no build step. |
| `node:sqlite` | The database is part of Node.js. A backup is one file. |
| HTML from the server | Forms work without JavaScript. One small script adds copy, live search and confirmation. |

The cost of this design: `node:sqlite` is still a release candidate in Node.js 24, so the Docker image pins the exact version.
SQLite also limits the app to one server, which is fine here.

| File | Content |
|---|---|
| [`src/app.ts`](src/app.ts) | Routes for the public host and the admin host |
| [`src/auth.ts`](src/auth.ts) | Password check, sessions and login limit |
| [`src/validate.ts`](src/validate.ts) | Rules for names and targets |
| [`src/store.ts`](src/store.ts) | SQLite schema and queries |
| [`src/monitor.ts`](src/monitor.ts) | Hourly check of the targets |
| [`src/views.ts`](src/views.ts) | HTML pages |

## Security decisions

- **Separate hosts.** The public host only reads links. Login and every change exist only on the admin host.
- **Password.** The app stores a salted scrypt hash. After 5 failed logins, a client waits 15 minutes.
- **Sessions.** The cookie holds a random token and is `HttpOnly`, `Secure` and bound to the admin host. The database stores only a keyed hash of the token. A new password ends every session.
- **CSRF.** The app refuses a change unless the `Origin` header matches the admin host.
- **Targets.** Only `http` and `https` URLs are valid. This blocks `javascript:` and `data:` links.
- **Browser rules.** A strict Content Security Policy allows no inline script, no external resource and no framing.
- **Container.** It runs without root, capabilities or a writable root file system. It publishes no host port.

nginx-proxy must set `X-Real-IP`, because the login limit depends on it. This is its default.

## Run it locally

You need Node.js 24.12 or later.

```bash
npm ci
cp .env.example .env
npm run hash-password   # put the result in .env
npm run dev
```

Open <http://admin.localhost:3000> to add links. They work at <http://localhost:3000>.

```bash
npm test
npm run typecheck
```

## Deploy it

The Compose file expects [nginx-proxy](https://github.com/nginx-proxy/nginx-proxy) with acme-companion on a Docker network named `nginx-proxy`.
Point the DNS records of both hostnames to the server. Set every value in `.env`, with `https` URLs, then run:

```bash
docker compose up -d --build
```

To update, run `git pull` and then the same command. The links stay in the `data` volume.

### Back up and restore

The export uses the JSON lines format of `mongoexport`, so it also imports links from the first version.
An import adds all links or none, and it never changes an existing link.

```bash
docker compose exec -T app node src/transfer.ts export > links.jsonl
docker compose exec -T app node src/transfer.ts import < links.jsonl
```

## License

[MIT](LICENSE). The Inter font has its own [license](public/Inter-LICENSE.txt).
