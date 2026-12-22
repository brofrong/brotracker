# Built-in torrent engine (rqbit) and a full torrent client UI

Date: 2026-12-21
Status: approved (2026-12-21); phases 1–2 plan: `docs/superpowers/plans/2026-12-21-rqbit-engine-phase1-2.md`

## Intent

Today brotracker drives an external qBittorrent over its Web API: it adds releases, polls transfers,
and keeps TitleWatches in sync with qB torrents. The user wants to drop the separate qBittorrent and
have the torrent client live inside brotracker itself, with a torrents page that is a complete client
on its own: add .torrent files and magnet links, choose where files go, pick which files of a release
to download, watch while it downloads, limit speed, manage what is on disk. Two ways to look at it: a
simple poster view ("what can I watch") and a dense table like today's.

Engine: **rqbit** (Rust, Apache-2.0, v9.1.0 of 2026-10-29), run as a child process of the backend.
We use only what rqbit already does; anything that needs changes to rqbit (a fork or upstream PR) is
a later, separate decision.

## Decisions made with the user

- Engine: rqbit, as-is. No fork for now.
- Integration: rqbit runs **inside the brotracker container**, started and supervised by the Bun
  backend (approach 1 below).
- qBittorrent support is **removed**, not kept as a second engine. A one-off migration wizard imports
  existing qB torrents.
- Add-torrent: a «＋ Добавить торрент» button opens a dialog (pick a file on the computer, drop files,
  or paste a magnet); additionally drag-and-drop anywhere on the page and Ctrl+V with a magnet.
- The add dialog finishes with two buttons, **«▶ Скачать»** (primary, Enter) and **«⏸ Добавить на
  паузе»**, instead of a «start now» checkbox.
- Speed limits: **global only** in the first version. No per-torrent limits in the UI (see
  Constraints for why).
- Everything in the mockups and the idea list is in scope; phases below order it.

## Goals

- brotracker works with no external torrent client.
- Everything that works with qBittorrent today keeps working: add from tracker (title page, search,
  watch auto-add), live transfers list, pause/resume/delete (single, many, all), free space, home
  transfer stats and speed history, TitleWatch ↔ torrent sync, nightly series re-check that replaces
  the torrent.
- New: add by .torrent / magnet with preview, folder presets, per-file selection (also after adding),
  streaming playback, m3u playlist, simple and detailed views, a side panel per torrent, global speed
  limit with a schedule, seeding rules, a disk view with orphan files.

## Non-goals

- Per-file priorities (high/normal/low): rqbit only has include/exclude.
- Per-torrent speed limits (see Constraints).
- Moving files of an active torrent to another folder: rqbit can't.
- Creating torrents, RSS, a search plugin system.
- Keeping qBittorrent as an alternative engine.
- Exposing rqbit's own web UI or API outside the container.

## Anti-goals

- A setting that silently doesn't stick (e.g. a per-torrent limit lost after restart).
- A crash in the torrent engine taking down the web app.
- Losing RuTracker topic links or TitleWatch links during migration (they live in qB tags today).
- Re-downloading data that is already on disk after migration.

## Constraints

### What rqbit 9.1.0 does (verified in source, `crates/librqbit`)

| Need                                                                            | rqbit                                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add .torrent bytes / magnet                                                     | `POST /torrents`                                                                                                                                                                         |
| Preview files before adding                                                     | `list_only` option; `POST /torrents/resolve_magnet` for magnets                                                                                                                          |
| Choose save folder                                                              | `output_folder` / `sub_folder` at add time                                                                                                                                               |
| Choose files                                                                    | `only_files` at add; `POST /torrents/{id}/update_only_files` at runtime                                                                                                                  |
| First + last piece of each file first                                           | always on (`FileInfo::iter_piece_priorities`: first, last, then in order)                                                                                                                |
| Sequential order                                                                | effectively the default piece order within a file; no toggle                                                                                                                             |
| Global speed limit                                                              | `GET/POST /torrents/limits`, changeable at runtime                                                                                                                                       |
| Per-torrent speed limit                                                         | only at add (`AddTorrentOptions.ratelimits`); not changeable; **not persisted** across restarts (`SerializedTorrent` stores only info hash, trackers, output folder, only_files, paused) |
| Pause / start / forget / delete                                                 | `/torrents/{id}/pause`, `/start`, `/forget`, `/delete`                                                                                                                                   |
| Stats                                                                           | `/torrents/{id}/stats/v1` (state, file_progress, progress/uploaded/total bytes, live speeds/peers), `/stats`                                                                             |
| Peers                                                                           | `/torrents/{id}/peer_stats`                                                                                                                                                              |
| Streaming with Range                                                            | `/torrents/{id}/stream/{file_idx}`; prioritises pieces being read                                                                                                                        |
| Playlists                                                                       | `/torrents/{id}/playlist`, `/torrents/playlist` (m3u)                                                                                                                                    |
| Persistence / fastresume                                                        | yes (JSON in a session dir)                                                                                                                                                              |
| Tags, categories, per-file priority, ratio/time seeding limits, free disk space | **no**                                                                                                                                                                                   |
| Prebuilt static Linux binaries                                                  | `rqbit-linux-amd64`, `rqbit-linux-arm64`, `rqbit-linux-arm-v7` in GitHub releases                                                                                                        |

### Project constraints

- Backend module DAG (`docs/adr/0001-module-boundaries.md`): routers/workers → feature cores →
  adapters → infra. The engine is an adapter. Title/watch/home reach it through ports, not by
  importing its client. The `qbittorent` folder is replaced, not renamed into a second spelling.
- Frontend vertical slices (`docs/adr/0002-frontend-vertical-slices.md`): the torrents UI lives in
  `features/torrents/`; routes stay thin; shared bits in `shared/`.
- UI uses Astryx (see `AGENTS.md`): start pages from templates, no raw `<div>`, token-backed styles,
  run `astryx doctor --built` before delivering.
- qB tags carry the RuTracker topic id today (`title/topic-tag.ts`: `extractTopicIdFromTags`,
  `replace-torrent-in-qb.ts`, `sync-watches-from-qb.ts`). rqbit has no tags, so brotracker must
  store this itself.
- `title_watch.qb_hash` holds the v1 info hash; rqbit exposes the same info hash, so the column keeps
  its meaning (rename to `info_hash` is optional and left to the builder).
- Prod image is `linux/amd64` Alpine (`oven/bun:1.4-alpine`), deployed by Arcane; compose in
  `docker/docker-compose.yml` is the reference.
- User-facing changes get a note in `changes/unreleased/` (`docs/agents/release-notes.md`).

## Approaches considered

1. **rqbit as a child process inside the brotracker container — chosen.** The backend spawns
   `rqbit server`, supervises it, and talks to its HTTP API on `127.0.0.1`. One service for the user;
   an rqbit crash doesn't kill the backend; the rqbit version is pinned by our image. Cost: two
   processes in one container, and the compose file must publish the BitTorrent port and mount the
   downloads folder.
2. **rqbit as a separate container in the same compose.** Simpler Docker story, but it is again "a
   separate client", which is what the user wants to get rid of.
3. **rqbit inside the Bun process via N-API (`rqbit-napi`).** Rejected: package activity unclear, a
   Rust panic takes down the whole app, native builds for musl/Alpine.

## Design

### Engine module (backend)

New adapter module `apps/backend/src/engine/` replacing `qbittorent/`:

- **Supervisor.** On backend start, spawn the pinned rqbit binary with: HTTP API on
  `127.0.0.1:<port>` only, session/persistence dir on the data volume, default output folder = the
  download root, BitTorrent listen port from env, UPnP off by default (it rarely works in Docker).
  Wait for the API to answer, restart with backoff if the process exits, forward its log lines to our
  logger, stop it on backend shutdown. If the binary is missing (local dev on macOS), the engine
  reports "not available" the same way `QbittorrentNotConfiguredError` works today; dev can point to a
  locally installed rqbit via env.
- **Client.** Typed calls for the endpoints in the table above. `@ctrl/rqbit` may be used if it fits
  9.1.0; otherwise a thin fetch client like today's.
- **Port (`engine.types.ts`).** The shape title/watch/home depend on: list torrents (with our
  metadata merged), add (bytes or magnet, folder, files, paused, metadata), pause/resume/delete
  (single/many/all), update files, transfer stats, free space, limits get/set. `LiveTorrent` stays the
  UI-facing shape; `stateKind` becomes our own small enum derived from rqbit state + `finished` +
  live speeds: `checking`, `downloading`, `stalled`, `seeding`, `paused`, `completed` (paused and
  finished), `error`, `metadata` (magnet resolving).
- **Our metadata table** (`engine_torrent`), primary key `info_hash` (lowercase v1 hex), columns
  (_builder's call on types/indices_): `tracker` (rutracker / kinozal / null for manual adds),
  `topic_id` (what qB tags held; nullable), `folder_preset_id` (nullable), `relative_path` (subfolder
  under the preset), `added_at`, `completed_at`, cumulative `downloaded_bytes` / `uploaded_bytes`
  (only if rqbit counters reset on restart — builder to verify), seeding-rule fields (phase 4:
  `seed_ratio_limit`, `seed_days_limit`, nullable = use default). Rows are created by our add path
  and by migration; a torrent present in rqbit without a row (e.g. added via rqbit directly) is shown
  with empty metadata, and a row whose torrent is gone from rqbit is deleted by the poller.
  `topic-tag.ts` helpers read `tracker`+`topic_id` instead of parsing a tags string; the port returns
  torrents with these fields merged in, so `sync-watches-from-qb` / `replace-torrent-in-qb` keep
  matching by topic id as today.
- **TitleWatch link stays by info hash** (`title_watch.qb_hash`), exactly as now; topic id matching
  moves from tags to `engine_torrent.topic_id`. No new link table.
- **Free space** via `statfs` on each preset's folder from Bun (rqbit doesn't report it); shown per
  preset (they may be different mounts). Home's single "free space" figure uses the download root.
- **Ports and failure mode** (_my call_): rqbit API port from env `RQBIT_API_PORT` (default `3030`),
  bound to `127.0.0.1`; BitTorrent listen port from env `RQBIT_LISTEN_PORT` (default `6881`). If rqbit
  can't start or dies, the backend keeps serving: engine-backed endpoints return a typed
  "engine unavailable" error (the role `QbittorrentNotConfiguredError` plays today), the UI shows a
  banner, and the supervisor retries with exponential backoff (1 s doubling to a 60 s cap, forever),
  logging each failure.
- **Who calls the engine.** Title, watch (including the nightly re-check that replaces a torrent),
  home and settings get engine functions injected in their `index.ts` composition, as they get qB
  client functions today; feature cores only see the port types.
- **Live updates.** Keep the existing poll-and-broadcast pattern (`qbittorent.poller.ts`), now polling
  rqbit `GET /torrents` + stats.

### Folders

Settings → «Загрузки» replaces qB URL/API key/films path/series path with:

- **Download root** inside the container (e.g. `/downloads`, a mounted volume).
- **Folder presets**: name, relative path, which Title kind uses it by default (film / series /
  other). Defaults: «Фильмы», «Сериалы».
- **Subfolder template** per preset, e.g. `{title} ({year})`, filled from the Title linked in the add
  dialog (_my call_): no Title → the torrent's own name; no year → the `({year})` part is dropped;
  characters invalid in paths are replaced. The resulting subfolder is always editable before adding.

Auto-add from watch/title page uses the preset for the Title's kind, as filmsPath/seriesPath do today.

### Docker / deploy

- Dockerfile: a stage downloads the pinned `rqbit-linux-<arch>` release asset and checks its sha256;
  runtime copies it to `/usr/local/bin/rqbit`. Renovate can bump the version.
- Compose: publish the BitTorrent port (TCP+UDP), mount the downloads folder and an rqbit state dir.
  The prod compose lives in Arcane, so the release notes and the PR must spell out the compose change.
- **Storage (decided by the user):** qBittorrent runs on the same host as prod (`brofrong`) and its
  files are on that host's disk. The brotracker container bind-mounts **the same host folder** as the
  download root, so migrated torrents are verified in place and nothing is copied or re-downloaded.
  qB is its own compose project in Arcane on `brofrong`; its files live on the host's RAID root
  folder, and **Jellyfin and Plex read their libraries from the same folders**. So the existing folder
  layout must stay as it is: presets point at the existing library folders, migration never moves or
  renames files. The builder looks up the actual host path and qB's in-container save paths on
  `brofrong` (qB may see them under a different prefix than brotracker; the migration's prefix
  mapping covers that). During
  migration both clients see the same files, so each torrent is paused in qB before rqbit starts it.

### Streaming

rqbit's stream endpoint stays on localhost. The backend proxies it under our auth, passing `Range`
through: `GET /api/stream/:infoHash/:fileIdx`. For VLC/Infuse links and m3u, the backend issues a
short-lived signed URL (no session cookie in external players). The in-browser player is a plain
`<video>`; formats the browser can't play (e.g. some MKV audio codecs) fall back to the VLC link.

## UI

Mockups were reviewed with the user (2026-12-21); the layouts below are what they approved.

### Page header (both views)

Title, live global ↓/↑ speed with the global limit (and the active schedule tag in phase 4), search,
view switcher «Простой / Подробный» (remembered per browser), «＋ Добавить торрент».

### Adding a torrent

1. **Entry points:** the button (opens the source step); dropping one or more .torrent files anywhere
   on the page (page-wide drop highlight, opens the preview step); Ctrl+V with a magnet/hash on the
   page (opens the preview step).
2. **Source step:** drop zone + «Выбрать файл на компьютере…» (multiple allowed), «или», magnet/hash
   input with «Вставить». «Далее →». A magnet shows «Получаем список файлов…» while resolving.
3. **Preview step:** release name, size, file count; the guessed Title (existing guess-title logic)
   with «Другой тайтл» and «＋ в watchlist»; folder preset (with free space) and subfolder (from the
   template, editable); file tree with folder tri-state checkboxes and quick filters «Только видео»,
   «Без сэмплов», «Все», «Ничего»; footer: selected size and free space after download, «← Назад»,
   «Отмена», «⏸ Добавить на паузе», «▶ Скачать». Several .torrent files: a list on the side, each
   configured separately, with «применить ко всем».
   No per-torrent limit fields (removed from the mockup).

### Simple view

Status chips with counts (Все, Качается, Готово, Раздаётся, Пауза, Ошибка). Groups: «Качается»
(with total ETA), «Готово к просмотру», «Раздаётся» (collapsed by default). Cards: poster from the
linked Title (fallback placeholder), name, progress bar with sizes, speed and ETA, «▶ Смотреть» (for a
series: the first unwatched ready episode / «Плейлист сезона»), pause/resume, a status tag (e.g.
«E01–E05 готовы»). Two columns on desktop, one on phones. Tap opens the side panel.

### Detailed view

The current table, extended: filter chips by status, folder preset and tracker; sortable columns;
column picker; multi-select with a bulk bar (Старт, Пауза, К тайтлу, Удалить…). Selecting a row opens
the side panel.

### Side panel

Header: name, linked Title, folder. Tabs:

- **Файлы**: tree with checkboxes (runtime `update_only_files`), per-file progress, ▶ per playable
  file, quick filters.
- **Пиры**: from `peer_stats`.
- **Трекеры**: tracker list and status as far as rqbit exposes it.
- **Общее**: info hash, path, added date, size, ratio, seeding rule (phase 4), source topic link.
  Actions: pause/resume, m3u, «Удалить…».

### Delete dialog

«Только торрент (файлы остаются)» / «Вместе с файлами · освободится N ГБ». Note that a linked
TitleWatch remains but its state resets (matches current behaviour, builder to confirm).

### Settings

«Загрузки»: download root, folder presets, subfolder templates, BitTorrent port (read-only info),
global limits; phase 4 adds the speed schedule and default seeding rule. Migration wizard (phase 2).

## Delivery: phases

Each phase is its own plan; 1 and 2 ship in the same release (prod can't switch engines without
migrating).

1. **Engine swap with parity.** Engine module, supervisor, Docker/compose, metadata table, folder
   settings, rewire title/watch/home through the port, live updates, current transfers page working
   on rqbit, global limit in the header. Remove qB client code except what migration needs.
2. **Migration from qBittorrent.** One-off wizard in settings: connect with the existing qB settings,
   list torrents, export each .torrent (`/api/v2/torrents/export`), map qB save paths to paths inside
   brotracker (path-prefix mapping the user enters, prefilled from qB filmsPath/seriesPath → the
   «Фильмы»/«Сериалы» presets), carry tags → topic id into `engine_torrent`, add to rqbit with the
   same file selection so it verifies existing data instead of downloading, show progress and
   failures. Each torrent is paused in qB before rqbit starts it (same files on the same disk); at
   the end the wizard offers to remove them from qB (keeping files). After migration, qB settings are
   deleted.
   _My call:_ every torrent is added **paused** first; after rqbit's check, torrents whose data was
   found are started, and ones with missing or partial data stay paused and are listed in the wizard
   («данные не найдены / найдено N %») for the user to start or drop. qB file selection
   (priority 0 = skipped) maps to `only_files`.
3. **New torrents UI.** Add dialog with all entry points and preview, simple and detailed views, side
   panel, file selection at runtime, streaming + VLC link + m3u, delete dialog with freed space.
4. **Extras.** Speed schedule (worker sets global limits), seeding rules (worker pauses at ratio X or
   after N days; global default + per torrent), disk view (usage per preset, orphan files not owned by
   any torrent, delete them).

## Left to the builder

- Exact rqbit CLI flags and env names; whether `@ctrl/rqbit` fits 9.1.0.
- Mapping of rqbit states to `stateKind` and the Russian labels. Guidance: `stalled` = live, not
  finished, download speed 0 for ≥ 30 s; `error` = rqbit `error` state or non-null `error`;
  `metadata` = magnet still resolving.
- Whether rqbit's uploaded/downloaded counters survive a restart; if not, accumulate them in
  `engine_torrent`.
- How transfer history/home stats sample totals and speeds from rqbit (`/stats`).
- File-type detection for the quick filters (by extension) and "sample" detection (name/size).
- Signed-URL format and lifetime for external players.
- Whether to rename `qb_hash` → `info_hash`.
- Test strategy for the engine port (a fake engine for title/watch/home tests, like today's fakes).
