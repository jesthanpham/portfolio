# Portfolio

My portfolio site: **https://jesthanpham.github.io/portfolio/**

It has a terminal and a database view where you can run two of my projects in your own browser, with nothing to
install. There is no server: the site is static files.

## What is real in the demos

| In the demo | What it is |
|---|---|
| Database | Real Postgres, compiled to run in the browser ([PGlite](https://pglite.dev)) |
| Tables, checks and triggers | The same SQL files the [Java ledger](https://github.com/jesthanpham/payments-ledger) uses. A test compares them with a fixed version of that project before every publish |
| Payment code | The Java logic rewritten in TypeScript |
| Query results and errors | Whatever Postgres returns, for the buttons and for SQL you type |
| "Simulate a crash" | Simulated: the code stops halfway and Postgres rolls back. The Java project kills the real programs instead |
| "Run two at once" | The payments and the refusal are real. The wait is staged, because the browser database allows one connection. The Java project tests real waiting |
| `qpc` | The released command-line tool, bundled for the browser |

## Run it

Needs Node 24.

```bash
npm run setup   # install the three packages
npm run dev     # http://localhost:5199
npm test
npm run build   # static site in site/dist
```

## Folders

| Folder | What it is |
|---|---|
| `site/` | The page, the terminal and the Database tab (Vite, TypeScript) |
| `bank-web/` | The ledger's database files on PGlite, and the payment code |
| `qpc-web/` | The `qpc` command-line tool (v0.2.3) bundled to run in a browser |
| `design/` | Source of the link preview image, and the first sample page |

Every push to `main` runs all the tests, then publishes to GitHub Pages
([workflow](.github/workflows/pages.yml)).
