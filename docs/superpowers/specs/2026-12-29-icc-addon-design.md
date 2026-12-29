# ICC Stremio addon: design

Approved 2026-12-29.

**Why:** give the ICC servers (`10.16.100.202/ftps10`, `10.16.100.206/ftps3`) what the DhakaFlix addon gives DhakaFlix: streams on normal Stremio titles, plus browsable catalogs.

**Constraints:** plain Apache listings with no search API; 18 disks repeating the same category folders with spelling differences; one folder per season, possibly on different disks, dated with the season's year; disks that time out when first contacted; sizes are rounded; only reachable from an ICC connection.

## Approaches

1. **Copy the DhakaFlix project and adapt it (picked).** Crawl to a saved index. Quick, and the live addon is untouched. Some code is duplicated.
2. Shared codebase for both. No duplication, but means reworking a live addon.
3. List folders live per request. No index, but slow, and it cannot match Stremio titles.

## Design

- `apache.js` walks folders with retries. When a folder stays unreadable, its previous entries are kept.
- The index stores raw files per disk; items are built from all disks together, so categories and seasons merge.
- One catalog per category. Games, software, e-books, audio and courses are not indexed.
- Season folders of one show in one category become one series. Matching a Stremio series accepts any season year from the show's start onward.
- Posters come from Cinemeta where title and year match.
- Own ID (`community.icc.ftp`), prefix (`icc:`) and port (7011).
- Beamup deploy files are included; nothing is published.

**Not included:** changes to the DhakaFlix addon, music videos, archives, transcoding.
