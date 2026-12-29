# Changelog

## v0.1.0-rc.1 — 2026-12-29

Local candidate based on `6df8a71`. The private npm package stays at 0.1.0. No release has been published.

- Reduced initial collection rendering to 40 cards with keyboard-accessible expansion. Filters still search the entire shelf. Shortened note previews while preserving full editor and backup contents.
- Switched metadata reads to a range on the existing compound key. No database migration or dependency change.
- Improved skip navigation, mobile menu dismissal, dialog focus restoration and saved/progress announcements.
- Added backup array prechecks, referrer restrictions, static-host policies, SPA fallback and bundled dependency notices.
- Expanded browser coverage to Firefox and WebKit and added keyboard, privacy and performance checks.

Earlier milestones introduced the React shell and versioned IndexedDB, Tenrai catalogue and discovery, personal collections, statistics, preferences, random picks and versioned JSON recovery.
