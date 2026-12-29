# SEKAI//OTAKU v0.2.0-alpha

The public source tag v0.2.0-alpha identifies 7b69748. The Netlify configuration is a subsequent preparation change. No hosted deployment has been authorized.

## Publication decisions

| Target | Status | Remaining work |
| --- | --- | --- |
| Local use | Ready | Use a stable browser profile and origin. Keep private JSON backups. |
| Public source | Published | Keep [LICENSE](LICENSE) and [third-party notices](public/THIRD-PARTY-NOTICES.txt). |
| Hosted application | On hold | Confirm rights to display catalogue text and artwork and use the CDN. Review host logging, privacy disclosures, routing, HTTPS and headers. Complete real-device and assistive technology checks. |

The MIT grant covers project-owned code and documentation. Third-party artwork, catalogue data, trademarks and dependencies remain subject to their own terms. The npm package stays private. No dependency, database or backup format changes are required.

## Personal hosting on Netlify

**Hold deployment pending permission checks and owner approval.** The [Tenrai terms](https://tenrai.org/terms) (sections 3–6) allow conditional API use and caching. They reserve third-party rights and restrict redistribution. The [MyAnimeList terms](https://myanimelist.net/about/terms_of_use) limit personal use and restrict copying and distribution of service content. The review did not establish permission to show descriptions, posters or portraits to visitors of a hosted app or to embed CDN images there. Confirm those rights with the relevant providers and rights holders first. Keep source links and attribution. The app requests remote material at runtime and does not bundle a catalogue or proxy images.

The site has no sign-in. Anyone with access to the URL can load the app. Search engines may ignore noindex. IndexedDB records stay in each profile and origin. Anyone sharing that browser profile can access them. The host can receive IP addresses and requested URLs, including query strings on direct visits and reloads. Tenrai sees catalogue queries and the image CDN sees requested images. Review host log retention and keep analytics and script injection disabled. Never upload plaintext backups as site assets.

The Netlify preparation build passed lint, strict TypeScript, 61 unit tests and 60 browser cases (15 per project). The new cases checked deep links, JavaScript responses, robots directives, security headers and a mocked CDN image. A separate live Tenrai genre request returned HTTP 200 with wildcard CORS. The dependency audit reported zero known vulnerabilities.

Local preview checks exercise the built app and mirror [response headers](public/_headers). They cannot verify Netlify edge behavior. After separate approval, verify the following on the chosen HTTPS hostname before importing real data.

1. Open and reload `/library/anime` and `/discover?list=browse-anime`. Check for a 200 HTML response and preserved URL. Verify hashed scripts and styles return their correct MIME types.
2. Inspect the document response for CSP, no-referrer and X-Robots-Tag. Check that Tenrai queries and MyAnimeList images work without CSP errors. Confirm the host adds no unexpected scripts or tracking requests.
3. On a phone, test navigation and keyboard focus, save a synthetic entry, reload, export JSON and restore it in a separate profile. Verify the backup stays local and the original profile remains unchanged.

## Alpha verification

All 117 [automated tests](README.md#quality-checks) passed with the alpha package metadata. Vitest passed 61 cases. Playwright passed 14 cases each on Chromium desktop, Pixel 7 emulation, Firefox and WebKit. Catalogue responses were mocked. ESLint, strict TypeScript and the production build passed. npm audit reported zero known vulnerabilities.

The privacy review covered tracked files, reachable Git history, tag and commit identities, and ignore rules. It found no embedded credentials, personal backups, profiles or screenshots. Upstream copyright contacts remain in the dependency notices. Pattern scans cannot rule out all sensitive content.

---

# Historical review of v0.1.0-rc.1

The following measurements and findings apply to the December 2026 candidate.

## Verification

Windows 10.0.26200, Intel Core i5-13420H, Node 22.24.0, npm 11.7.0. Follow [README](README.md) for commands. Playwright 1.66.1 ran against a production build on loopback with two workers, isolated profiles and mocked provider responses. Desktop engines were Chromium 161.0.8219.4, Firefox 162.0.1 and Playwright WebKit 27.2. Pixel 7 is Chromium emulation. Firefox and WebKit added about 540 MiB under the project's ignored D: cache.

| Check | Result |
| --- | --- |
| ESLint, strict TypeScript, production build | Passed |
| Vitest, including persistence and recovery | 33 passed across 5 files |
| Production browser tests | 9 per project, 36 passed, no skips |
| npm audit | 0 known vulnerabilities reported across 247 dependencies |
| Separate live request | Public Tenrai anime ID 1 returned HTTP 200, JSON, matching ID and wildcard CORS. Single point-in-time check. |

Search, pagination, stale-request cancellation, cached return to page two, details, discovery, favorites, tiers, all shelf edits, reload, progress, outage behavior, navigation, statistics and preferences ran in all four projects. Backup tests covered export and reimport, duplicates, stale previews, unsupported versions, size and field limits, unsafe URLs, local-first merge, explicit replacement and independent preference reset. A forced failure on the final table write restored all original records in the simulated IndexedDB test. Browser tests exercised real IndexedDB and plaintext rendering.

Firefox initially crashed creating tabs in the Windows execution sandbox. The approved local rerun outside that sandbox passed. Initial WebKit skip navigation and cross-engine save timing failures led to an explicit skip-link tab stop and waiting for IndexedDB readiness before keyboard activation. A missing Node console import in the benchmark was corrected. Final checks passed.

## Visual and accessibility review

Reviewed 57 Chromium captures across 1440, 768 and 390 CSS pixels with synthetic records and original geometric poster fixtures. The 19 views include the empty and populated dashboard, three catalogues, three details, three shelves including tiers, Discover, Statistics, Settings, import preview, skeletons, no results, a 404 and a simulated network outage. Additional 320 px checks found no document overflow. Representative captures are local under `.local/screenshots/rc/`, named by width and page, e.g. `390-dashboard.png` and `1440-restore.png`. The [catalogue outage tests](e2e/catalogue.spec.ts) and [saved workflows](e2e/collection.spec.ts) exercise network failures separately.

Targeted checks against [WCAG 2.2](https://www.w3.org/TR/WCAG22/) included the following.

- **1.4.3, 1.4.11** — Computed sRGB contrast for ink on lavender 9.62:1, muted text on cream 8.12:1, muted on lavender 4.66:1, focus purple on lavender 5.09:1 and error text on paper 8.19:1. Charts have numeric labels.
- **1.4.4, 1.4.10** — Tested equivalent 200% and 400% reflow from 1280 × 800 using 640 × 400 and 320 × 200 CSS viewports for dashboard, manga editor, restore, statistics, character search and anime detail. No horizontal scrolling observed. These simulations do not test browser chrome zoom or OS text scaling.
- **2.1.1, 2.4.1, 2.4.3, 2.4.7, 2.4.11** — Keyboard skip, route focus, Escape, native modal entry and focus return, pagination, expansion and backup controls. Focus outlines, bottom navigation clearance and reduced-motion styling reviewed.
- **2.5.8, 3.3.2, 4.1.2, 4.1.3** — Checked form label associations, accessible names in role-based tests and visible button/navigation bounds against 24 CSS px. Main controls generally use 44 px. Checked status, alert and polite live regions. Imported text renders as text.

This is a targeted audit. No full AA certification, physical-device, Safari, assistive technology, high-contrast OS or exhaustive zoom/keyboard testing. Verify announcements, focus after record removal and fixed navigation with virtual keyboards on real devices. Long catalogue captions and notes have intentional previews. Full text is available in details or the editor.

## Production performance

Run `node qa/performance.mjs` three times after building. Each run starts a new headless Chromium profile at 1440 × 900 on port 4197, blocks external HTTPS, uses no throttling and imports 1,000 synthetic anime with 1,000 snapshots, no images and 9,900 ASCII note characters each. JSON size was 10,186,695 bytes against a 10,485,760-byte limit. Medians and ranges below cover the final three runs. Paint uses the browser performance timeline. Other measurements use elapsed Playwright time from action/navigation to observable UI or download completion, including driver overhead.

| Operation | Median ms | Range ms |
| --- | ---: | ---: |
| First contentful paint | 116 | 108–128 |
| Dashboard storage ready | 146 | 141–162 |
| Backup preview | 721 | 717–722 |
| Merge | 123 | 109–124 |
| Export | 258 | 230–263 |
| Shelf first card | 143 | 139–147 |
| Increment to visible update | 129 | 116–136 |
| Filter to one result | 13 | 12–14 |
| Statistics | 133 | 125–135 |

The initial single baseline run mounted all 1,000 cards, taking 1,584 ms to open and 1,761 ms to update. Initial rendering now mounts 40, full filtering stays available and expanding focuses the first added card. Snapshot reads use the kind prefix of the existing compound key and an ID map. Only the first 300 characters enter note previews. Reads and aggregate calculations still scale with collection size. Loading every batch can again create a large DOM. These local timings predict neither field Core Web Vitals nor low-end device performance.

| Vite output | kB | gzip kB |
| --- | ---: | ---: |
| HTML | 0.90 | 0.46 |
| Entry JS | 446.64 | 140.85 |
| CSS | 28.99 | 6.95 |
| Backup | 5.59 | 2.31 |
| Tenrai | 7.61 | 3.05 |
| Shared validation | 86.45 | 24.27 |

Tailwind scans application source only so documentation edits do not change generated CSS. Route components remain in the entry. Backup operations and catalogue requests load their modules and shared validation on demand. Initial timings did not justify additional route splitting. Posters reserve 2:3 space with CSS and lazy-load except the detail lead. The browser suite checks stale search cancellation, one request for the revisited page and no eager detail calls. No field layout-shift or real CDN latency study was conducted.

## Security, privacy and release obligations

- Reviewed rendering, network calls, input validation, URL construction and storage. React escapes provider and backup text. Source links use typed IDs and fixed MAL paths. Only HTTPS MAL CDN images are accepted. Requests to Tenrai omit credentials and referrers and reject redirects. CSP limits scripts and styles to self, images to self and the CDN, and connections to self and Tenrai. The preview tests check response headers and direct-route reloads. Static host files are untested on a public host.
- The network regression observed no outgoing HTTPS requests for an image-free import, shelf and statistics. A search then sent one expected GET with no body or referrer. The adapter receives terms, IDs, pagination and catalogue options. No personal scores, progress, notes, tags or preferences are sent. Poster URLs and detail IDs can reveal interests. Host logs, history, external IP visibility and plaintext exports remain privacy considerations.
- Tenrai requests serialize per app instance at least 550 ms apart with an eight-second timeout, two transient retries at most and a 429 cooldown. Tabs and other users sharing an IP can consume the same quota. See the [API changelog](https://api.tenrai.org/changelog) and [documentation](https://api.tenrai.org/documentation). Malformed responses are rejected. No independent streaming byte cap is applied to provider JSON.
- Backup validation bounds file size, row counts and nested lists before expensive record checks. Imports recheck local state in one write transaction. JSON parsing and validation still consume memory on the main thread. The 50,000-row ceiling per list was boundary-tested for rejection above the limit, not load-tested at every valid combination. Oversized local collections may exceed export limits. Keep regular private copies.
- Reviewed tracked filenames, history and common credential patterns. No matching private artifacts or embedded credentials were identified. This is a heuristic check. Generated output, profiles, screenshots, traces, backup patterns, caches and environment files are ignored. Keep arbitrary personal files outside the checkout.
- Lockfile license review found MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0 and MPL-2.0. MPL entries belong to Lightning CSS build tooling and its platform packages. Reassess if redistributing tools or modified sources. [Third-party notices](public/THIRD-PARTY-NOTICES.txt) include package license texts, Dexie's NOTICE and Tailwind CSS. The candidate predated the project MIT license.
- [Tenrai terms](https://tenrai.org/terms) reviewed December 29, 2026, especially sections 3–6. They permit conditional project use and caching, appreciate attribution to MAL and Tenrai, and do not grant rights to third-party material. Keep the app's source links and avoid raw-data redistribution. See [Tenrai privacy](https://tenrai.org/privacy). The [MAL terms page](https://myanimelist.net/about/terms_of_use) could not be independently retrieved. Artwork, description and CDN permissions remain unresolved. This review is not legal clearance.
