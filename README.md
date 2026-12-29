# ICC for Stremio

A Stremio addon for the ICC FTP servers (`10.16.100.202/ftps10` and `10.16.100.206/ftps3`):

- **Streams on normal Stremio titles.** Open any movie or episode in Stremio and ICC copies appear in the stream list with quality, size and audio.
- **ICC catalogs.** One row per category, merged across all 18 disks. Each can be searched and filtered by decade or language.

Works only on an ICC internet connection. Video plays straight from the ICC servers; this addon only tells Stremio where the files are.

## Install

Paste this address in Stremio (**Addons → search box → Install**) on any device:

```
https://fa2972c5d322-icc.baby-beamup.club/manifest.json
```

Or open [fa2972c5d322-icc.baby-beamup.club](https://fa2972c5d322-icc.baby-beamup.club) and press **Install**.

- The device must be on an ICC connection, because video plays straight from the ICC servers.
- Use the Stremio apps (desktop, Android, TV). Stremio Web can't play these streams: browsers block plain-http video on an HTTPS page.
- The catalog is as fresh as the last `npm run publish-index` (see [Deploy](#deploy-to-beamup)).

## Run it on your own computer

Needs Node.js 20 or newer.

```bash
npm install
npm start
```

The first start indexes all disks, which takes from 15 seconds to a few minutes (idle disks are slow to wake). After that it starts instantly from `data/index.json.gz` and re-indexes every 6 hours while running. Install `http://127.0.0.1:7011/manifest.json` in Stremio on the same computer, or open `http://127.0.0.1:7011/` for an Install button.

Other devices need an HTTPS address. To test your local copy on one, use a temporary address, which changes on every restart:

```bash
brew install cloudflared   # once
npm run tunnel
```

## Deploy to Beamup

[Beamup](https://github.com/Stremio/stremio-beamup) is Stremio's free addon host. Neither Beamup nor GitHub can reach ICC, so the index is built on a computer with an ICC connection and uploaded to a GitHub release; GitHub Actions then deploys the code plus that index.

| You do | What happens |
|---|---|
| `npm run publish-index` (on ICC) | builds the index, uploads it to the `index` release, starts a deploy |
| `git push` to `main` | tests run; if they pass, the code is deployed with the latest uploaded index |

A deploy takes about 3 minutes, and the address stays the same. The hosted copy never re-indexes by itself, so run `npm run publish-index` when ICC adds files.

To deploy from another GitHub account:

1. Add the repository secret `BEAMUP_SSH_KEY`: the private half of an SSH key whose public half is on that GitHub account.
2. Change `PUBLIC_URL` in the `Procfile`. The deploy's summary shows the new address.
3. Run `gh auth login`, then `npm run publish-index` on an ICC connection.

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
