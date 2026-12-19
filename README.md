# Portfolio

One page with a terminal where visitors run two of my projects in their own browser, with nothing to install.
There is no server: the built site is static files.

| Folder | What it is |
|---|---|
| `site/` | The page and the terminal (Vite, TypeScript) |
| `qpc-web/` | The released `qpc` CLI (v0.2.3) bundled to run in a browser |
| `bank-web/` | The payments ledger's own Postgres migrations running on PGlite, with the transfer logic ported from Java |
| `design/` | The approved sample page |

```bash
npm run setup   # install the three packages
npm run dev     # http://localhost:5199
npm test
npm run build   # static site in site/dist
```

## Where it lives

- https://portfolio.benzpham.workers.dev: Cloudflare, deployed by hand with `npm run build && npx wrangler@4 deploy`
- https://jesthanpham.github.io/portfolio/: GitHub Pages, published on every push to `main`. `SITE_URL` sets the address and path for that build.
