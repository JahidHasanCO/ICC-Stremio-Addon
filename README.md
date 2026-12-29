# ICC for Stremio

A Stremio addon for the ICC FTP servers (`10.16.100.202/ftps10` and `10.16.100.206/ftps3`):

- **Streams on normal Stremio titles.** Open any movie or episode in Stremio and ICC copies appear in the stream list with quality, size and audio.
- **ICC catalogs.** One row per category, merged across all 18 disks. Each can be searched and filtered by decade or language.

Works only on an ICC internet connection. Video plays straight from the ICC servers; this addon only tells Stremio where the files are.

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm start
```

The first start indexes all disks, which takes from 15 seconds to a few minutes (idle disks are slow to wake). After that it starts instantly from `data/index.json.gz` and re-indexes every 6 hours while running. Install `http://127.0.0.1:7011/manifest.json` in Stremio on the same computer, or open `http://127.0.0.1:7011/` for an Install button.

Phones and TVs need an HTTPS address. For a temporary one, which changes on every restart:

```bash
brew install cloudflared   # once
npm run tunnel
```

Use the Stremio apps (desktop, Android, TV). Stremio Web can't play these streams: browsers block plain-http video on an HTTPS page.

## Deploy to Beamup (fixed HTTPS address)

Not deployed yet. The setup is the same as the DhakaFlix addon: the index is built on a computer with an ICC connection, uploaded to a GitHub release, and GitHub Actions deploys it with the code.

1. Create a GitHub repository for this folder.
2. Add the repository secret `BEAMUP_SSH_KEY`, the private half of an SSH key whose public half is on your GitHub account.
3. Run `gh auth login`, then push. This first deploy fails because there is no index yet.
4. On an ICC connection, run `npm run publish-index`. It uploads the index and starts a deploy.

Afterwards, `git push` deploys code and `npm run publish-index` refreshes the catalog. The address will be `https://fa2972c5d322-icc.baby-beamup.club/manifest.json`; if you deploy from another GitHub account, change `PUBLIC_URL` in the `Procfile`.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `7011` | Port to listen on |
| `PUBLIC_URL` | from the request | Address used for the install page and poster links |
| `REFRESH_HOURS` | `6` | How often to re-index while running |
| `CRAWL_CONCURRENCY` | `6` | Requests at the same time per server |
| `ICC_DATA` | `./data` | Where the index is stored |
| `CRAWL` | `1` | `0` serves the saved index only (same as `--no-crawl`) |

`npm run index` rebuilds the index without starting the addon and prints counts per category.

## How it works

- `src/apache.js` walks the Apache folder pages. If a folder stays unreadable after retries, its previous entries are kept.
- `src/indexer.js` turns paths into titles. Season folders of one show are joined, even across disks. WWE weekly shows become one series with a season per year.
- For Stremio's own titles, the name and year come from Cinemeta and must match; for series, the folder's year must be near the year that season aired.
- ICC has no artwork, so posters are looked up on Cinemeta when Stremio asks for them. Titles Cinemeta doesn't know have no poster.

Disks and categories live in `src/config.js`.

## Tests

```bash
npm test
```
