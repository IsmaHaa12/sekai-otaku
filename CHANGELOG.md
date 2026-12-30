# Changelog

## v0.3.0-alpha (unreleased)

- Install the production app with a standalone manifest and original regular, maskable and Apple icons.
- Reopen saved collections, edit progress and notes, view statistics and use JSON backups offline after initial caching. Remote catalogue and artwork requests stay outside the worker cache.
- Validate each production shell before installation. Keep navigation tied to its build, repair evicted files online and retain the working cache on failed updates.
- Choose **Update now** or **Later**. Updates check for edits, pending database writes and other windows before activation.
- Keep the dependency graph, IndexedDB schema, JSON format, MIT license and third-party notices unchanged.

## v0.2.0-alpha

- Browse anime and manga without a keyword. Combine genres with AND, filter by format, status, start year and minimum score, and share sorted, paginated results by URL.
- Keep pending edits while paging or toggling mobile filters. Back and Forward restore applied filters. Reject unsupported genre IDs before querying Tenrai and check both genre fields for explicit content.
- License project-owned code and documentation under [MIT](LICENSE). Keep npm publication disabled. Dependency versions, IndexedDB schema and JSON backup format remain unchanged.

## v0.1.0-rc.1 — 2026-12-29

Tagged at `eb79ecb`. The private npm package used version 0.1.0.

- Reduced initial collection rendering to 40 cards with keyboard-accessible expansion. Filters still search the entire shelf. Shortened note previews while preserving full editor and backup contents.
- Switched metadata reads to a range on the existing compound key. No database migration or dependency change.
- Improved skip navigation, mobile menu dismissal, dialog focus restoration and saved/progress announcements.
- Added backup array prechecks, referrer restrictions, static-host policies, SPA fallback and bundled dependency notices.
- Expanded browser coverage to Firefox and WebKit and added keyboard, privacy and performance checks.

Earlier milestones introduced the React shell and versioned IndexedDB, Tenrai catalogue and discovery, personal collections, statistics, preferences, random picks and versioned JSON recovery.
