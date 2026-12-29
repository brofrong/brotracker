# BroTracker

Self-hosted torrent search and download helper: search enabled torrent trackers (RuTracker, Kinozal), cache locally, resolve Title metadata, and download with the built-in torrent engine (rqbit).

## Language

### Catalog & search

**Catalog**:
The local-first search surface over cached torrents, with live tracker refresh when needed.
_Avoid_: Search service, torrent search module (when meaning the orchestration layer)

**Live search**:
A Catalog search that reports each enabled tracker separately (searching, found N, failed and why) and delivers its Torrents as soon as it answers. Ends when no tracker is searching.
_Avoid_: Streaming search, refresh (the older one-shot search that waits for every tracker)

**Torrent** (cached row):
A persisted tracker hit (topic, title text, size, seeds, quality signals) stored for local search and covers.
_Avoid_: Download, transfer (those are engine runtime state)

**Cover**:
The picture of a release, taken from its Topic page and kept in our own storage. Fetched when the release is on screen, not when it is found.
_Avoid_: Poster (the Title's picture from TMDB)

**Topic**:
A tracker-side torrent listing identified by topic URL / namespaced torrent id (`rutracker:…` / `kinozal:…`).
_Avoid_: Thread, post

### Titles & metadata

**Title**:
A watchable work the user cares about (film or TV), addressed by a Title ref (`tmdb:`, `topic:`, or `qb:`).
_Avoid_: Movie, show, media item (use Title; use `films` | `tv` for kind)

**Title kind**:
Either `films` or `tv`.
_Avoid_: movie/series as type names in code

**TitleWatch**:
The user's follow/tracking link between a Title and a Topic / engine torrent. One TitleWatch per Title; the Topic is attached once a release is found (a watch may start without one).
States: `waiting` (searching for a release that passes the rules), `downloading` (film release added to the engine), `tracking` (series Topic re-checked nightly), `paused`, `completed`, `off` (switched off; kept so the engine sync doesn't recreate it).
_Avoid_: Follow, subscription (except UI copy)

**Wanted release**:
The person's own rules for one TitleWatch (quality, HDR, size, words, tracker). A missing rule falls back to the general rules in Settings; the search waits for exactly this release even when others are out.
_Avoid_: Preferred torrent, filter

**Completed (TitleWatch)**:
Nothing is left to look for, so no check touches the watch again: the film is downloaded, or TMDB says the series ended and the whole pack is on disk. A break between seasons is not completion, and without TMDB data nothing is completed. The person can finish a watch by hand and bring it back; a series brought back is never completed automatically again.

**Plex watchlist**:
The list a person keeps in their Plex account. Titles added to it after the import is switched on start waiting in BroTracker, each once.
_Avoid_: Watchlist alone (that is the list of TitleWatches)

**Title schedule**:
The TMDB release calendar kept on a TitleWatch: status, film release dates, next episode, seasons.

**WatchTask**:
A queued unit of work to check a TitleWatch for a newer/better Topic release.
_Avoid_: Job, cron item (say WatchTask)

**TitleWatchEvent**:
A recorded outcome from a watch check (found, replaced, unchanged, failed).
_Avoid_: Log line, notification (domain event first)

**Release match**:
Whether a tracker release belongs to a Title: one release name equals one Title name after normalization, and the year fits.
_Avoid_: fuzzy match, similarity.

### Workers

**Worker**:
A registered background process (e.g. nightly Topic/TitleWatch checker) with optional manual trigger and durable run history.
_Avoid_: Job, cron (as the UI/API entity name)

**WorkerRun**:
One persisted execution of a Worker (`scheduled` or `manual`), with status, summary, and leveled log lines.
_Avoid_: Job run, cron execution (prefer WorkerRun)

### Downloads

**Transfer**:
Live torrent engine download/session state (progress, speeds, pause).
_Avoid_: Torrent (when meaning runtime engine state — use Transfer)

**Outside deletion**:
Files of a Transfer deleted by something other than BroTracker (Plex, a file manager). When nothing of it is left, the Transfer goes too and its TitleWatch is removed; when a part is left, the missing files become **gone files** and are never downloaded again, unless the person chooses them.
_Avoid_: Sync, orphan (files on disk without a Transfer)

**Cleanup**:
Deleting Transfers whose every video has been watched in Plex, the longest untouched first, once less disk space is free than the person wants. An item is ready some days after the last view by any profile, later while a profile is in the middle of it.
_Avoid_: Retention, expiration, garbage collection

**Kept (Transfer)**:
Marked by the person with "Keep": Cleanup never deletes it by itself.

**Provider**:
A configured external system: RuTracker, Kinozal, TMDB, Plex (credentials, address or proxy, enabled flag where applicable).
_Avoid_: Integration, connector
