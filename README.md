# SEKAI//OTAKU

A personal anime, manga, and character tracker with a Soft Neo-Brutalism interface. Phase 2 provides the application shell, local database, and metadata adapter. Feature pages are route previews for later phases.

## Local setup

Verified with Node 22.24.0 and npm 11.7.0. Run these commands in PowerShell from the project directory on D:. The cache, temporary directory, and Chromium installation are local to this checkout.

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

## Quality checks

Run the build before the browser suite. Playwright serves the production build on loopback and runs it in desktop Chromium and a mobile Chromium profile.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
npm.cmd audit
```

## Architecture

- `src/app` contains the responsive shell and route placeholders. `src/components` and `src/styles` provide shared controls, panels, and design tokens.
- `src/lib/api` defines the application’s metadata types and a Tenrai adapter for search and detail requests. The adapter validates consumed fields before normalization, retains MAL IDs, and limits concurrency to one in-flight request with at least 550 ms between request starts. It cancels obsolete requests when given an abort signal and allows up to two retries for transient failures. TanStack Query is configured with retries and focus refetch disabled. Feature wiring, search debounce, and discovery belong to later phases.
- `src/lib/db` keeps personal anime, manga, character, and settings records in versioned Dexie tables. The metadata snapshot table uses `[kind+malId]` as its key, so metadata updates cannot overwrite progress, scores, favorites, tiers, or notes. Keep prior schema declarations when adding an upgrade. The migration tests cover an additive upgrade and rollback after an upgrade failure.
- The production build limits browser requests with a Content Security Policy. A static host will need a route fallback to `index.html` and an HTTP policy header for frame restrictions before publication.
- Local storage belongs to a browser profile and origin. Clearing site data or switching origins can make an existing collection inaccessible. JSON export and import are scheduled for a later phase.

## Catalogue source and privacy

MyAnimeList is the catalogue source. Tenrai provides its public metadata through an unauthenticated, unofficial API. Search terms and request metadata reach Tenrai when catalogue features use the adapter. Poster requests go to the MyAnimeList image CDN. Personal collection records stay in IndexedDB. The shell makes no catalogue requests on its own. Tenrai has no uptime guarantee, and access to third-party artwork and descriptions is subject to the rights of their owners. [Tenrai documentation](https://api.tenrai.org/documentation) · [Terms](https://tenrai.org/terms) · [Privacy policy](https://tenrai.org/privacy)

## Dependency review

The Phase 2 npm audit returned zero known vulnerabilities. Direct packages use MIT, ISC, or Apache-2.0 licenses. The lockfile also lists transitive packages under BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, and MPL-2.0. Review distribution notices and catalogue image rights before a public release.
