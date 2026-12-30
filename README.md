# SEKAI//OTAKU

Preparing `v0.3.0-alpha` for review | [MIT License](LICENSE) | [Release readiness](RELEASE-READINESS.md) | [Changes](CHANGELOG.md)

A personal anime, manga, and character tracker with a Soft Neo-Brutalism interface. Search the catalogue or open Discover. Add a title to start watching or reading, or favorite a character. Open My Anime, My Manga, or My Characters to edit your entries. The dashboard shows up to four recent entries per section. Use the dashboard picker for planned titles and favorite characters. Statistics summarizes current progress, with duration and appearance coverage shown where available. Settings controls the display name, dashboard sections, per-page catalogue order, shelf order and density. Resetting preferences leaves all collections intact.

## Browse by genre

In **Discover**, choose **Browse anime** or **Browse manga**. No search term is needed. On narrow screens open **Filters**. Select genres with a click, Space or Enter. Every result must match **all** selected genres. Set a format, release status, calendar start year or minimum community score, then choose **Apply filters**. Remove an applied chip to update results immediately. **Reset filters** returns to the first page in popularity order.

Share the resulting URL, for example `/discover?list=browse-anime&genres=1%2C10&format=tv&sort=score`. Genre IDs belong to their media catalogue. Invalid or unavailable selections show a reset link. Tenrai receives the applied parameters and they may appear in browser history and host logs. Personal status, scores and notes are separate.

Tenrai sorts all matches by member count, score or start date, descending. Latest start date can include future releases. The per-page A–Z preference still applies elsewhere. Counts come from Tenrai before local safety exclusions and deduplication, so some pages may contain fewer than 20 visible results. The standard SFW setting remains enabled. Manga Upcoming is omitted because live validation returned no examples.

Genre lists are cached separately in memory for up to 24 hours. Opening either browser with an empty cache requests one genre list and one page. Draft edits send no requests. Each new applied combination or page uses one request before retries. Fresh cached results are reused. Automated tests mock the provider. For an independent live check use the local preview and inspect the catalogue requests in the browser network panel.

## Local setup

Verified with Node 22.24.0 and npm 11.7.0. Run these commands in PowerShell from the project directory. The cache, temporary directory, and browser installations are local to this checkout.

```powershell
New-Item -ItemType Directory -Force -Path '.local\npm-cache','.local\tmp','.local\playwright' | Out-Null
$env:npm_config_cache = Join-Path $PWD '.local\npm-cache'
$env:TEMP = Join-Path $PWD '.local\tmp'
$env:TMP = $env:TEMP
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD '.local\playwright'

npm.cmd ci
npm.cmd exec -- playwright install chromium --only-shell
npm.cmd run dev
```

Open the loopback URL printed by Vite. Use the same browser profile and origin each time. Development and production preview normally have different ports, so they have separate collections.

## Production build and local preview

```powershell
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open [local preview](http://127.0.0.1:4173). Stop preview before starting browser tests.

### Install the app

Open a production build over HTTPS or on the same device's loopback address. On Android or desktop Chrome and Edge, choose the browser's install option when offered. On iPhone or iPad, use Safari's Share menu, choose **Add to Home Screen** and enable **Open as Web App** if shown. You can always use the browser directly.

Export a JSON backup before installing. On Android and desktop, use the same browser profile and site address and check the shelves in the installed window. On iPhone and iPad, treat each [Home Screen installation as separate from Safari](https://web.dev/learn/pwa/detection/#ios_and_ipados_storage_isolation). Open the installed app online once. If it starts empty, use **Settings > Import JSON**, review the counts and choose **Merge backup**. Check the shelves after a reload before removing the original. Devices do not sync.

### Use the tracker offline

Open the production build online first and let it finish loading. To verify offline readiness, disconnect and reopen a saved collection. You can edit progress, ratings, notes and character tiers, use the dashboard picker, check statistics, change preferences, and export or restore JSON backups. Search, discovery and fresh catalogue details need a connection. Offline posters use the app mark when artwork is unavailable.

The Vite build generates `dist/sw.js` from `sw.js`. Each shell version includes the original HTML and security headers, all emitted JavaScript and CSS (including lazy imports), the manifest and app icons. Installation checks response status, media type, size and SHA-256 before caching the assets. A failed candidate leaves the active version available.

Only those build files enter the worker cache. Catalogue responses, remote artwork, hosting scripts, personal records and JSON exports stay outside it. The browser can evict site storage. Keep a separate private backup, especially before changing browser, device or origin.

If offline launch fails, free space without clearing site data, reconnect and reopen the app at its original address. A working worker can rebuild missing shell files when the matching build is available. Verify a disconnected reload before relying on offline access. [Browser storage pressure](https://webkit.org/blog/14403/updates-to-storage-policy/) can also remove personal records. Only a separate backup can restore lost data.

### Update the app

When **Update available** appears, finish any edits or backup preview and close other SEKAI tabs and app windows in this browser profile. **Update now** waits for pending local writes and reloads this window once the new worker takes over. **Later** dismisses this version's notice for the tab session. Closing every app window lets the browser activate the waiting version normally. Each device and separate browser profile updates independently.

The app checks on reconnection and on returning to the app, with rate limits and no polling timer. A paused update can be retried after reconnecting and saving changes. The worker retires the previous shell only after a new entry has loaded, its assets pass verification, and no other window needs the previous version. See [rollback guidance](RELEASE-READINESS.md#rollback) before reverting a hosted build.

## Personal use on Netlify

**Hosting is on hold.** Review the [permissions and privacy checks](RELEASE-READINESS.md#personal-hosting-on-netlify) before authorizing a deployment. A reachable URL can be opened by anyone. The robots directives discourage indexing and provide no access control.

The repository-root [netlify.toml](netlify.toml) selects Node 22.24.0 and npm 11.7.0, runs `npm run build` and publishes only `dist/`. Its last-resort rewrite serves the app for deep links while existing files take precedence. Vite copies [the response headers](public/_headers) to the publish directory. A manual upload of `dist/` alone omits the repository routing configuration.

Choose one stable HTTPS origin. Before moving, export a private JSON backup in Settings on the original device and origin. Import it on the new origin, review the preview, merge and check your shelves after reloading. Each browser profile, device and preview hostname has separate storage. Never put a backup in the repository or publish directory.

## Quality checks

Run the build before the browser suite. Playwright serves the production build on loopback and tests Chromium desktop, Pixel 7 emulation, Firefox and WebKit. Allow about 540 MiB for the additional installed engines on Windows plus temporary download space. For Chromium alone append `-- --project=desktop --project=mobile` to the browser test command and omit the additional install.

```powershell
npm.cmd exec -- playwright install firefox webkit
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
npm.cmd audit
node qa/performance.mjs
```

## Architecture

- `src/features/collection` uses live IndexedDB queries for the dashboard, personal lists, and gallery. The v2 migration adds character tags and preserves existing categories. Progress buttons read the latest values inside a write transaction. A revised total below saved progress allows decreases and blocks increases. Opening a saved detail refreshes its metadata. Lists and editors work during provider outages while the app is reachable. Posters need CDN access or browser cache.

- `src/app` contains the responsive shell. `src/features/catalogue` owns search, discovery, and detail pages. The search term, discovery list, formats, and page are represented in the URL. Format filters are available on supported endpoints. Cast loads on demand from the selected detail page.
- `src/lib/api` defines the application’s metadata types and the shared Tenrai adapter. The adapter validates consumed fields before normalization, retains MAL IDs, and limits concurrency to one in-flight request with at least 550 ms between request starts per app instance. Search pauses for 400 ms after editing and cancels obsolete queries. TanStack Query caches and deduplicates requests by search, list, or record identity. It delegates retry decisions to the adapter, which allows up to two retries for transient failures and honors Tenrai’s shared-IP rate-limit cooldown.
- `src/lib/db` keeps personal anime, manga, character, and settings records in versioned Dexie tables. The metadata snapshot table uses `[kind+malId]` as its key, so metadata updates cannot overwrite progress, scores, favorites, tiers, or notes. Keep prior schema declarations when adding an upgrade. The migration tests cover an additive upgrade and rollback after an upgrade failure.
- The production build limits browser requests with a Content Security Policy. The local production preview mirrors the global response headers in `public/_headers`.

## Backup and recovery

- Local storage belongs to a browser profile and origin. Clearing site data or switching origins can make an existing collection inaccessible. Browsers can also evict data under storage pressure. Export regularly in Settings and keep the plaintext JSON private. Version 1 includes personal records, saved metadata (including image URLs only) and supported preferences. Files are limited to 10 MiB and 50,000 rows per list.
- Preview a file before importing. Invalid records and duplicate keys block the entire file. Merge adds missing records and preserves local entries by media kind and MAL ID, along with local preference values. Confirmed replacement overwrites all collections and supported preferences. If data changes after preview, select the file again. The restore transaction rolls back on failure. Progress may exceed corrected metadata totals and is preserved.

- Before moving origins, use **Settings > Export JSON** at the old address and save a separate copy. At the new address select **Import JSON** and check counts, conflicts and invalid rows. Prefer **Merge backup**. To restore exactly, first export the current state, choose **Replace local data**, confirm erasure and select **Replace and restore**. Check each shelf and reload. To undo a replacement, restore your earlier export. A missing image does not prevent access to notes.
- For a rejected file, keep the original, check its version and size and retry with a known good export. For a storage error, free disk space without clearing this site's data. There is no server copy to recover lost records.

## Catalogue source and privacy

MyAnimeList is the catalogue source. Tenrai provides its public metadata through an unauthenticated, unofficial API. Search terms and request metadata reach Tenrai when catalogue features use the adapter. Poster requests go to the MyAnimeList image CDN. Personal entries and settings stay in IndexedDB unless exported. IDs in detail requests and poster URLs can reveal interests. Search terms appear in the URL and may appear in browser history and host logs. External services receive network information such as IP addresses. No analytics or cloud sync is included. Discovery and search request Tenrai’s adult-content filter and also drop entries with known explicit ratings or genre tags. Filtering depends on the provider’s metadata and labelling. Tenrai offers no uptime guarantee, and public distribution of third-party artwork and descriptions may require permission from their owners. [Tenrai documentation](https://api.tenrai.org/documentation) · [Terms](https://tenrai.org/terms) · [Privacy policy](https://tenrai.org/privacy)

## License and third-party rights

Copyright © 2026 IsmaHaa12. The [MIT License](LICENSE) covers project-owned source code and documentation. Keep the copyright and permission notices with copies or substantial portions of the software.

Third-party artwork, catalogue data (including descriptions), trademarks and dependencies are outside this grant. Their owners retain their rights. Dependencies carry their own licenses. Review applicable terms before redistributing content or hosting the application. The npm package stays private to prevent accidental publication.

## Dependency review

Direct packages use MIT, ISC, or Apache-2.0 licenses. The lockfile also lists transitive packages under BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, and MPL-2.0. See [bundled notices](public/THIRD-PARTY-NOTICES.txt). Review distribution notices and catalogue image rights before a public release. Automated catalogue tests use mocked Tenrai responses and run independently of live provider checks.
