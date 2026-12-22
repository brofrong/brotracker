# New torrents UI (rqbit phase 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the torrents page into a full client on top of the built-in rqbit engine. It adds:

- an add dialog with every entry point and a preview;
- simple and detailed views;
- a side panel per torrent;
- file selection at runtime;
- streaming with a VLC link and m3u;
- a delete dialog that shows the freed space.

**Architecture:**

- **Backend.** The `engine` port and rqbit client grow the calls the UI needs: details with files, peers, trackers, update files, stream. `engine.router` exposes them.
- **Streaming.** A small HTTP handler (`http/stream-proxy.ts`, wired in `index.ts`) proxies rqbit's stream endpoint under session auth, or a short-lived HMAC-signed URL for external players.
- **Frontend.** `features/torrents/transfers-page.tsx` (1409 lines) is split into a page shell plus focused files: views, add dialog, side panel, delete dialog, player. Pure logic (file tree, filters, subfolder template, paste detection, view preference) lives in `.ts` files with vitest tests.

**Tech Stack:**

- Backend: Bun 1.5, TypeScript 7, tRPC v11 (WS subscriptions), drizzle + Postgres, zod 4.
- Frontend: React, TanStack Router/Query, Astryx 0.7.17, vitest + testing-library.
- Engine: rqbit 9.1.0.

**Spec:** `docs/superpowers/specs/2026-12-21-rqbit-engine-design.md`. This plan covers phase 3 only, see "Delivery: phases" item 3 and the whole "UI" section. Phase 4 (speed schedule, seeding rules, disk view) is out of scope.

## Global Constraints

- **rqbit 9.1.0 HTTP endpoints** (verified in `crates/librqbit/src/http_api/handlers/mod.rs`):
  - `GET /torrents/{id}`: details with `files[]` = `{name, components, length, included, attributes}`.
  - `GET /torrents/{id}/stats/v1`: `file_progress[]` in bytes, indexed like `files`.
  - `GET /torrents/{id}/peer_stats?state=live` returns `{ peers: { "<addr>": { counters: { fetched_bytes, uploaded_bytes, … }, state, conn_kind, client_name } } }`.
  - `GET /torrents/{id}/metadata`: the raw .torrent bytes.
  - `POST /torrents/{id}/update_only_files` with body `{ "only_files": number[] }`.
  - `GET /torrents/{id}/stream/{file_idx}`: honours `Range`.
  - `{id}` accepts the info hash.
- **rqbit's own `/playlist` endpoints are NOT used:** they build URLs from rqbit's localhost host. We build our own m3u.
- **BEP47 pad files are hidden from every file list in the UI and never sent in `only_files`.** A pad file is one whose `attributes.padding` is true, or whose path has a `.pad` component. File indices always stay rqbit's own indices, never re-numbered after filtering.
- **File kinds** are decided on the backend and sent as flags (`playable`, `isSample`); the frontend never re-derives them:
  - Playable video extensions (case-insensitive): `mkv mp4 m4v avi mov webm ts m2ts wmv flv mpg mpeg`.
  - Sample = some path component matches `/(^|[\W_])sample([\W_]|$)/i` and length < 500 MiB (524 288 000 bytes).
- **Stream URLs:**
  - Paths: `GET|HEAD /api/stream/<infoHash>/<fileIdx>` and `GET /api/stream/<infoHash>/playlist.m3u`.
  - Authorised by the better-auth session cookie, or by query `exp=<unix seconds>&sig=<hex>`.
  - `sig = HMAC-SHA256(key, "<infoHash>:<fileIdx|playlist>:<exp>")`, with `key = HMAC-SHA256(ensureBetterAuthSecret(), "brotracker-stream-v1")`.
  - Signed lifetime: **12 h**.
  - Expired or wrong `sig` → 403. No session and no sig → 401.
- **Add-dialog buttons:** exactly «▶ Скачать» (primary, Enter) and «⏸ Добавить на паузе». No «start now» checkbox and no per-torrent limit fields.
- **Speeds** in our API are bytes/s; sizes are bytes.
- **Engine errors:** engine down ⇒ tRPC `PRECONDITION_FAILED` / `engine_unavailable`, as in phases 1–2.
- **Files are never moved or renamed by brotracker.** Jellyfin and Plex read the same folders.
- **Subfolder:**
  - Per-preset `subfolderTemplate`, placeholders `{title}` and `{year}`.
  - No Title → the torrent's name. No year → the ` ({year})` part is dropped.
  - Characters `<>:"/\|?*` and control chars are removed. The result is trimmed, and trailing dots/spaces are stripped.
  - An empty template means "no subfolder" and keeps today's placement.
  - The final subfolder is relative, must not contain a `..` segment or start with `/`, and must stay under the preset folder.
- **Frontend:**
  - Astryx rules from `AGENTS.md`: start from templates, no raw `<div>`/`<span>`, no `style={{}}`, token-backed utilities only.
  - Read props with `bunx astryx component <Name>` before using a component.
  - Run `bunx astryx doctor --built apps/frontend/dist/client` after `bun run --cwd apps/frontend build` before delivering any UI task.
- **Copy:** every new UI string goes through i18n in both `apps/frontend/src/shared/i18n/locales/ru.json` and `en.json`, namespace `transfers`. The Russian copy is the spec's wording.
- **Release note:** `changes/unreleased/` gets one note per visible change (`docs/agents/release-notes.md`), written in English.
- **Gate:** each task ends green on:
  - `bun check`, `bun lint`, `bun fmt --check` (repo root);
  - `bun test src` (in `apps/backend`) when backend files changed;
  - `bun run --cwd apps/frontend test` when frontend files changed.
- **Branch and commits:**
  - Work on branch `feat/torrents-ui` in a worktree (superpowers:using-git-worktrees), never on `main`.
  - Commits are conventional and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Do not release or deploy** from this plan. Prod is busy with a qB→rqbit migration, and a deploy restarts it.

## Review Focus

1. **A magnet nobody seeds.** Resolving its file list hits the 60 s add timeout. Expected: the dialog shows «Не удалось получить список файлов» and stays usable. It must not show the "engine unavailable" banner. Test in Task 2: a preview timeout maps to tRPC `TIMEOUT` / `preview_timeout`, not `engine_unavailable`.
2. **Adding something already in the client** (same info hash, e.g. the same file dropped twice). Expected: preview says «Уже добавлен», «Скачать» is disabled, and the existing torrent's metadata and state stay untouched. Test in Task 2: `addManual` for an existing hash throws `CONFLICT` and never calls `client.add`.
3. **Ctrl+V while typing.** The user pastes into the search box or any other input on the page. Expected: paste goes to the input and the add dialog does not open. Test in Task 6: `magnetFromPaste` returns null when the event target is an editable element.
4. **Stream URL abuse.** Cases: a forged or expired `sig`; a valid sig for file 1 used for file 2; `fileIdx` that is not a non-negative integer or is out of range; no session. Expected: 403 / 403 / 403 / 400 or 404 / 401. rqbit is never reached in any of them. Test in Task 3.
5. **Subfolder escape.** A user-edited subfolder like `../../etc`, `/abs` or `a/../../b`. Expected: `addManual` rejects it with `BAD_REQUEST` before touching rqbit or the DB. Test in Task 2. The template renderer strips path separators from `{title}`, tested in Task 6.

---

## File map

```
apps/backend/src/
  engine/
    rqbit.types.ts          + details/peer-stats schemas
    rqbit.client.ts         + details, statsV1, peerStats, metadata, stream; updateOnlyFiles exists
    bencode.ts              NEW minimal bencode decoder + trackersFromTorrent(bytes)
    file-kinds.ts           NEW isPadFile, isPlayable, isSample
    engine.types.ts         + TorrentDetail, TorrentFileDetail, PeerInfo, ManualAddInput; LiveTorrent fields
    engine.ts               + torrentDetail, setFiles, peers, trackers, openStream, addManual
    live-torrent.ts         + downloadedBytes, folderPresetId, tracker
    engine.router.ts        + detail, peers, trackers, setFiles, preview, addManual, freeSpaceByPreset, streamLink, playlistLink
    stream-signing.ts       NEW signStream / verifyStream (pure, key injected)
  http/stream-proxy.ts      NEW createStreamHandler(deps) → (req,res) => Promise<boolean>
  settings/downloads-config.ts  + subfolderTemplate on FolderPreset, resolveManualOutputFolder
  title/title.ts            + transferCards()
  title/title.router.ts     + transferCards query
  index.ts                  wire stream handler before static
apps/frontend/src/features/torrents/
  transfers-page.tsx        page shell only (header, view switch, dialogs, drop/paste listeners)
  page-header.tsx           title, speeds+GlobalLimitControl, search, view switcher, add button
  view-preference.ts(+test) load/save "simple" | "detailed"
  torrent-filters.ts(+test) status buckets, chips counts, search, preset/tracker filters
  detailed-view.tsx         today's table moved here + filters, column picker, bulk bar
  simple-view.tsx           chips, groups, cards
  torrent-card.tsx          one card
  file-tree.ts(+test)       tree model, tri-state, quick filters, selected size
  file-tree-view.tsx        tree with checkboxes, used by add dialog and side panel
  subfolder-template.ts(+test) renderSubfolder
  add-entry.ts(+test)       magnetFromPaste, torrentFilesFromDataTransfer
  add-torrent-dialog.tsx    source step + preview step + multi list
  side-panel.tsx            header + tabs Файлы/Пиры/Трекеры/Общее
  player-dialog.tsx         <video> + VLC link + copy link
  watch-menu.tsx            «▶ Смотреть»: pick ready file / season playlist
  delete-dialog.tsx         two options + freed space + TitleWatch note
```

---

### Task 1: Engine detail, files, peers, trackers, update files

**Files:**

- Modify: `apps/backend/src/engine/rqbit.types.ts`, `rqbit.client.ts`, `engine.types.ts`, `engine.ts`, `engine.router.ts`
- Create: `apps/backend/src/engine/bencode.ts`, `apps/backend/src/engine/file-kinds.ts`
- Test: `rqbit.client.test.ts`, `bencode.test.ts`, `file-kinds.test.ts`, `engine.test.ts`, `engine.router.test.ts`

**Interfaces:**

- Consumes: existing `createRqbitClient`, `createEngine(deps)`, `EngineTorrentRepository.getMeta`, `trackerSourceFromTopicId` (used by `live-torrent`/title).
- Produces:
  - `RqbitClient.details(hash): Promise<RqbitTorrentDetails>`, where `files[].attributes` is passthrough.
  - `RqbitClient.statsV1(hash): Promise<RqbitStats>`.
  - `RqbitClient.peerStats(hash): Promise<RqbitPeerStats>`.
  - `RqbitClient.metadata(hash): Promise<Uint8Array>`.
  - `RqbitClient.stream(hash, fileIdx, init: { range?: string; method: "GET" | "HEAD"; signal?: AbortSignal }): Promise<Response>`. It returns the raw response without status mapping and with no timeout. Streaming is long-lived; only the connect is guarded by `RQBIT_REQUEST_TIMEOUT_MS` (until headers arrive).
  - `isPadFile(file: { components: string[]; attributes?: unknown }): boolean`.
  - `isPlayable(path: string[]): boolean`.
  - `isSample(path: string[], length: number): boolean`.
  - `trackersFromTorrent(bytes: Uint8Array): string[]`: `announce` plus the flattened, deduped `announce-list`. Returns `[]` on any decode error.
  - Port types:
    ```ts
    type TorrentFileDetail = {
    	index: number;
    	path: string[];
    	length: number;
    	included: boolean;
    	progressBytes: number;
    	playable: boolean;
    	isSample: boolean;
    };
    type TorrentDetail = {
    	id: string;
    	name: string;
    	savePath: string;
    	folderPresetId: string | null;
    	totalBytes: number;
    	progressBytes: number;
    	uploadedBytes: number;
    	addedAt: Date | null;
    	completedAt: Date | null;
    	topicId: string | null;
    	files: TorrentFileDetail[];
    }; // pad files already removed
    type PeerInfo = {
    	address: string;
    	client: string | null;
    	connKind: string | null;
    	downloadedBytes: number;
    	uploadedBytes: number;
    };
    ```
  - `Engine.torrentDetail(hash): Promise<TorrentDetail | null>`: `null` when rqbit returns 404.
  - `Engine.setFiles(hash, onlyFiles: number[]): Promise<void>`.
  - `Engine.peers(hash): Promise<PeerInfo[]>`: `[]` when the torrent is not live, because rqbit answers 412 "torrent is not live".
  - `Engine.trackers(hash): Promise<string[]>`.
  - tRPC `engine.detail({id})`, `engine.peers({id})`, `engine.trackers({id})`, `engine.setFiles({id, onlyFiles})`. `setFiles` calls `refreshTorrentUpdates()` like the other mutations.

- [ ] **Step 1: Write failing tests**
  - `file-kinds.test.ts`:
    - `isPlayable(["S01","E01.MKV"])` is true; `isPlayable(["a.srt"])` is false.
    - `isSample(["Sample","x.mkv"], 50e6)` is true; `isSample(["x-sample.mkv"], 50e6)` is true; `isSample(["x-sample.mkv"], 600e6)` is false; `isSample(["Samples of War.mkv"], 50e6)` is false.
    - `isPadFile({components:[".pad","1024"]})` is true; `isPadFile({components:["a"], attributes:{padding:true}})` is true.
  - `bencode.test.ts`: a hand-built torrent with `announce` = `http://a/ann` and `announce-list` = `[["http://a/ann"],["udp://b:80"]]` gives `["http://a/ann","udp://b:80"]`. Garbage bytes give `[]`.
  - `rqbit.client.test.ts`:
    - `updateOnlyFiles` already exists, so no new test for it.
    - `details("ABC")` GETs `/torrents/abc`.
    - `peerStats` GETs `/torrents/abc/peer_stats?state=live`.
    - `stream("abc", 2, {range:"bytes=0-", method:"GET"})` forwards the `Range` header and returns the 206 response untouched.
  - `engine.test.ts`:
    - `torrentDetail` drops pad files but keeps the original indices (files `[a.mkv, .pad/1, b.mkv]` give indices `[0,2]`).
    - It merges `file_progress` into `progressBytes`.
    - It returns `null` on `EngineRequestError` 404.
    - `setFiles(hash, [])` throws `RangeError("onlyFiles must not be empty")` without calling the client.
    - `setFiles` with an index of a pad file or one past the end throws `RangeError` without calling the client.
    - `peers` maps `client_name` and `conn_kind`, and returns `[]` on 412.
  - `engine.router.test.ts`: `engine.setFiles({id, onlyFiles: []})` is rejected by input validation (`BAD_REQUEST`).
- [ ] **Step 2:** Run `cd apps/backend && bun test src/engine`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `bencode.ts` is a recursive decoder over `Uint8Array` (int/bytes/list/dict). It decodes strings as UTF-8 only where needed for the announce keys and values.
  - `torrentDetail` fetches `details` and `statsV1` in parallel, plus `repo.getMeta`.
  - `setFiles` validates against `details(hash).files` (non-pad indices) before calling `client.updateOnlyFiles`.
- [ ] **Step 4:** Run `bun test src/engine`. Expected: PASS. Then run the repo gate.
- [ ] **Step 5: Commit** `feat(engine): torrent details, file selection, peers and trackers`.

### Task 2: Manual add (preview, add, subfolder templates, free space per preset)

**Files:**

- Modify: `apps/backend/src/settings/downloads-config.ts` (+test), `engine/engine.types.ts`, `engine/engine.ts` (+test), `engine/live-torrent.ts` (+test), `engine/engine.router.ts` (+test), `apps/frontend/src/features/settings/downloads-settings.tsx`, the locales

**Interfaces:**

- Consumes: Task 1 `isPadFile`, `isPlayable`, `isSample`; existing `doPreview`, `presetPath`, `sanitizeName`, `resolveOutputFolder`.
- Produces:
  - `FolderPreset.subfolderTemplate: string`. It is optional in the zod schema with default `""`, and stored configs without it parse as `""`. Defaults stay `""` for «Фильмы»/«Сериалы».
  - `resolveManualOutputFolder(root, preset, subfolder: string, torrent: {name, isMultiFile}): string`:
    - empty `subfolder` → exactly `resolveOutputFolder(root, preset, torrent)`;
    - otherwise → `presetPath(root, preset)/<subfolder>`;
    - throws `RangeError` when `subfolder` is absolute, contains a `..` segment, or resolves outside the preset folder.
  - `TorrentPreview.files[]` gains `playable` and `isSample`; pad files are removed, indices kept.
  - `TorrentPreview` gains `alreadyAdded: boolean`.
  - `type ManualAddInput = { source: TorrentSource; presetId: string; subfolder: string; onlyFiles: number[] | null; paused: boolean }`.
  - `Engine.addManual(input): Promise<{ infoHash: string }>`:
    - throws `TorrentExistsError` (new, in `engine.types.ts`) when the hash is already in rqbit;
    - throws `RangeError` for a bad subfolder, unknown preset id, or empty/invalid `onlyFiles`;
    - otherwise follows `addTorrent`'s meta-row and rollback path with `folderPresetId = presetId` and `topicId = null`.
  - `Engine.freeSpaceByPreset(): Promise<{ presetId: string; freeBytes: number | null }[]>`.
  - `LiveTorrent` gains:
    - `downloadedBytes: number` (rqbit `progress_bytes`);
    - `folderPresetId: string | null`;
    - `tracker: "rutracker" | "kinozal" | null`, via the existing `trackerSourceFromTopicId`.
  - tRPC procedures:
    - `engine.preview({ source: { kind: "file"; base64: string } | { kind: "magnet"; uri: string } })` → `TorrentPreview`.
    - `engine.addManual({ source, presetId, subfolder, onlyFiles, paused })` → `{ infoHash }`.
    - `engine.freeSpaceByPreset()`.
    - Mapping: `TorrentExistsError` → `CONFLICT` / `already_added`; `RangeError` → `BAD_REQUEST`. A preview whose rqbit call aborted on the add timeout → `TIMEOUT` / `preview_timeout`, not `engine_unavailable`. To make that possible, the client throws `EngineTimeoutError extends EngineUnavailableError` on timeouts, so existing `instanceof EngineUnavailableError` checks keep working.
    - Base64 input is limited to 10 MiB of decoded bytes; above that → `BAD_REQUEST`.
  - Settings page: each preset row gets a «Шаблон подпапки» text input (placeholder `{title} ({year})`).

- [ ] **Step 1: Write failing tests**
  - `downloads-config.test.ts`:
    - an old config without `subfolderTemplate` parses with `""`;
    - `resolveManualOutputFolder("/downloads", films, "Dune (2021)", multi)` = `/downloads/films/Dune (2021)`;
    - `""` + multi = `/downloads/films/<name>`;
    - `"../x"`, `"/abs"` and `"a/../../b"` throw `RangeError`.
  - `engine.test.ts`:
    - `addManual` for a hash present in `listTorrents` throws `TorrentExistsError`, and `client.add` is called only once (the `list_only` preview);
    - `addManual` with subfolder `"../../etc"` throws `RangeError` before any `upsertMeta`;
    - `addManual` with `paused: true` adds and then pauses, like `addTorrent`;
    - `preview` sets `alreadyAdded` true for a known hash;
    - `preview` strips pad files and keeps indices.
  - `live-torrent.test.ts`: `downloadedBytes` equals `progress_bytes`; `tracker` is `"rutracker"` for a rutracker topic id, `null` without one.
  - `engine.router.test.ts`: `TorrentExistsError` → `CONFLICT`; `EngineTimeoutError` from preview → `TIMEOUT` with message `preview_timeout`; an 11 MiB base64 → `BAD_REQUEST`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** as specified, plus the settings field and its i18n keys (`downloads.subfolderTemplate`).
- [ ] **Step 4:** Run the tests and the gate. Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): manual add with folder preset and subfolder`.

### Task 3: Streaming proxy and signed links

**Files:**

- Create: `apps/backend/src/engine/stream-signing.ts` (+test), `apps/backend/src/http/stream-proxy.ts` (+test)
- Modify: `apps/backend/src/index.ts`, `engine/engine.router.ts` (+test), `engine/engine.ts` (+ `openStream`)

**Interfaces:**

- Consumes: Task 1 `RqbitClient.stream`, `Engine.torrentDetail`; `ensureBetterAuthSecret()` from `settings/app-settings.ts`; `auth.api.getSession` + `fromNodeHeaders`.
- Produces:
  - `signStream(key: Uint8Array, hash: string, target: number | "playlist", exp: number): string` (hex).
  - `verifyStream(key, hash, target, exp, sig, nowSec): "ok" | "expired" | "bad"`, using a constant-time compare.
  - `STREAM_LINK_TTL_SEC = 43_200`.
  - `Engine.openStream(hash, fileIdx, { range, method, signal }): Promise<Response>`.
  - `createStreamHandler(deps: { getSession(req): Promise<unknown | null>; getKey(): Promise<Uint8Array>; openStream: Engine["openStream"]; detail: Engine["torrentDetail"]; publicBaseUrl: string; nowSec(): number }): (req, res) => Promise<boolean>`.
  - `buildPlaylist(baseUrl, hash, files: TorrentFileDetail[], sign: (idx) => {exp, sig}): string`:
    - `#EXTM3U\r\n`, then for each ready playable non-sample file in natural path order: `#EXTINF:-1,<file name>\r\n<url>\r\n`;
    - a "ready" file is `progressBytes === length && included`. If none are ready, it lists included playable non-sample files, because streaming fetches on demand.
  - tRPC procedures:
    - `engine.streamLink({ id, fileIdx })` → `{ url, vlcUrl, expiresAt }`;
    - `engine.playlistLink({ id })` → `{ url, expiresAt }`;
    - `url` is absolute, from `env.BETTER_AUTH_URL`; `vlcUrl` = `vlc://` + url.

- [ ] **Step 1: Write failing tests**
  - `stream-signing.test.ts`: round-trip gives `"ok"`; `exp < now` gives `"expired"`; a sig made for file 1 but checked for file 2 gives `"bad"`; a tampered hash gives `"bad"`.
  - `stream-proxy.test.ts`, with fake deps and fake `req`/`res`:
    - no session and no sig → 401;
    - bad sig → 403;
    - expired → 403;
    - `fileIdx` `"1a"` or `"-1"` → 400;
    - index of a pad file or out of range → 404;
    - a valid session plus `Range: bytes=10-` → `openStream` called with the range, and status 206 plus `Content-Range`, `Content-Length`, `Accept-Ranges` and `Content-Type` piped through;
    - `HEAD` → headers only;
    - the client aborting the request aborts the upstream `signal`;
    - `playlist.m3u` with a valid playlist sig returns `audio/x-mpegurl` whose entries carry their own file sigs;
    - in every rejected case, `openStream` was never called;
    - non-`/api/stream/` paths return `false`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Wire the handler in `index.ts` middleware right after `tryServeMedia`, before static serving.
  - Set `Content-Type` from the extension: `video/x-matroska` for mkv, `video/mp4` for mp4/m4v, else `application/octet-stream`.
  - Never buffer the body: pipe `Response.body` into `res`.
- [ ] **Step 4:** Run the tests and the gate. Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): authenticated streaming with signed links and m3u`.

### Task 4: Title cards for transfers

**Files:**

- Modify: `apps/backend/src/title/title.ts` (+test), `title/title.router.ts`

**Interfaces:**

- Consumes: the existing `module.transferLinks()` and `module.get({ id })`.
- Produces:
  - `module.transferCards(): Promise<{ cards: Record<string, { titleId: string; name: string; poster: string | null; year: number | null; kind: "films" | "tv" }> }>`. Keys are info hashes, and the value shape matches frontend `TitleCardData` minus `rating`.
  - Resolution: unique title ids from `transferLinks`, at most 4 concurrent `get` calls. A title whose `get` throws is skipped, so its torrents show the placeholder.
  - tRPC `title.transferCards` query.

- [ ] **Step 1:** Write a failing test: two hashes linked to the same title → one `get` call and two map entries. A throwing `get` for a second title → that hash is absent and there is no throw.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and the gate. Expected: PASS.
- [ ] **Step 5: Commit** `feat(title): poster cards for linked transfers`.

### Task 5: Page shell, header, view switcher, search

**Files:**

- Create: `apps/frontend/src/features/torrents/page-header.tsx`, `view-preference.ts` (+test), `torrent-filters.ts` (+test), `detailed-view.tsx`
- Modify: `transfers-page.tsx`, the locales

**Interfaces:**

- Consumes: the `trpc.engine.listUpdates` subscription as today, `GlobalLimitControl`, and the existing bucket logic in `transfers-page.tsx` / `shared/lib/transfer-status.ts`.
- Produces:
  - `type TorrentsView = "simple" | "detailed"`.
  - `loadView(storage: Pick<Storage,"getItem"> | null): TorrentsView` reads key `brotracker.torrents.view`. Default `"detailed"`; an unknown value or a throwing storage → `"detailed"`.
  - `saveView(storage, v): void` swallows errors.
  - `type StatusBucket = "all" | "downloading" | "ready" | "seeding" | "paused" | "error"`. Mapping:
    - downloading = `downloading | stalled | metadata | checking`;
    - ready = `completed`;
    - seeding = `seeding`;
    - paused = `paused`;
    - error = `error`.
  - `bucketOf(t: LiveTorrent): Exclude<StatusBucket,"all">`.
  - `countBuckets(ts): Record<StatusBucket, number>`.
  - `matchesSearch(t, query)`: case-insensitive substring on name, with `.`/`_` treated as spaces.
  - `applyFilters(ts, { bucket, search, presetId: string | null, tracker: "rutracker" | "kinozal" | "manual" | null })`.
  - `<PageHeader view onViewChange search onSearchChange onAdd />`:
    - Heading «Торренты».
    - Live ↓/↑ totals from the list next to `GlobalLimitControl`.
    - A `TextInput` search.
    - A segmented control «Простой» / «Подробный».
    - A primary button «＋ Добавить торрент».
  - `<DetailedView torrents … />` holds today's table, moved out of `transfers-page.tsx` without behaviour changes. `transfers-page.tsx` keeps only state, subscriptions and dialog mounting.

- [ ] **Step 1:** Write failing tests for `view-preference` (default, round-trip, throwing storage) and `torrent-filters` (each state maps to its bucket, counts, search `"padre pio"` matches `"Padre.Pio.2022"`, tracker `"manual"` matches `tracker === null`).
- [ ] **Step 2:** Run `bun run --cwd apps/frontend test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Start the header from `bunx astryx build "page header with search, segmented view switch and primary action"`. The simple view slot renders `DetailedView` until Task 9.
- [ ] **Step 4:** Run the tests, the gate, the build and `astryx doctor`. Expected: PASS. The torrents page works as before, with the header on top.
- [ ] **Step 5: Commit** `refactor(torrents): page shell with header, search and view switch`.

### Task 6: Pure helpers: file tree, subfolder template, add entry points

**Files:**

- Create: `apps/frontend/src/features/torrents/file-tree.ts` (+test), `subfolder-template.ts` (+test), `add-entry.ts` (+test)

**Interfaces:**

- Consumes: the file shape `{ index, path: string[], length, playable, isSample, progressBytes?, included? }` from Tasks 1–2.
- Produces:
  - `type FileNode = { kind: "file"; index: number; name: string; length: number; playable: boolean; isSample: boolean; progressBytes: number } | { kind: "dir"; name: string; path: string; children: FileNode[]; length: number }`.
  - `buildTree(files): FileNode[]`: directories first, then natural sort (`localeCompare` with `{ numeric: true }`). A single top-level dir equal to the torrent name is NOT collapsed, because rqbit components exclude the name.
  - `dirState(node, selected: Set<number>): "checked" | "unchecked" | "mixed"`.
  - `toggleDir(node, selected): Set<number>`: mixed or unchecked → all files under it checked; checked → all unchecked.
  - `quickSelect(files, mode: "video" | "noSamples" | "all" | "none"): Set<number>`:
    - `video` = playable and not sample;
    - `noSamples` = all minus samples.
  - `selectedBytes(files, selected): number`.
  - `renderSubfolder(template, { title: string | null; year: number | null }, torrentName): string`, per Global Constraints.
  - `magnetFromPaste(target: EventTarget | null, text: string): string | null`:
    - null when the target is an `input`, `textarea`, `select` or `isContentEditable`;
    - accepts `magnet:?xt=urn:btih:…`, a bare 40-hex or 32-base32 hash (returned as `magnet:?xt=urn:btih:<hash>`), trimmed;
    - anything else → null.
  - `torrentFilesFromDataTransfer(dt: { files: ArrayLike<File> }): File[]`: only names ending `.torrent`, case-insensitive.

- [ ] **Step 1: Write failing tests**
  - `renderSubfolder("{title} ({year})", {title:"Дюна", year:2021}, "x")` = `"Дюна (2021)"`.
  - `{year:null}` → `"Дюна"`.
  - `{title:null}` → the torrent name.
  - Title `"AC/DC: Live"` → `"ACDC Live"`.
  - `""` template → `""`.
  - `dirState` cases for all/none/some.
  - `toggleDir` from mixed → all.
  - `quickSelect("video")` excludes a sample mkv and an srt.
  - Natural order puts `E2` before `E10`.
  - `magnetFromPaste(inputEl, "magnet:?xt=…")` is null; `(document.body, "  ABCDEF…40hex ")` gives a magnet.
  - `torrentFilesFromDataTransfer` drops `a.txt`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(torrents): file tree, subfolder template and paste helpers`.

### Task 7: Add-torrent dialog with all entry points

**Files:**

- Create: `apps/frontend/src/features/torrents/file-tree-view.tsx`, `add-torrent-dialog.tsx`
- Modify: `transfers-page.tsx`, the locales; add a release note `changes/unreleased/<ts>-add-torrent-dialog.md` (type `feature`)

**Interfaces:**

- Consumes:
  - Task 2: `engine.preview`, `engine.addManual`, `engine.freeSpaceByPreset`, `settings.downloads.get` (presets with `subfolderTemplate`).
  - Task 6 helpers.
  - `title.search` (as `LinkTitleDialog` uses), `title.linkTransfer`, `title.setWatch({ …, watch: "tracking" })`.
  - `guessTitleQuery`.
- Produces:
  - `<FileTreeView files selected onChange mode: "add" | "runtime" />`:
    - checkboxes with tri-state dirs;
    - size per row;
    - in runtime mode, per-file progress and an `onPlay(index)` slot;
    - quick-filter buttons «Только видео», «Без сэмплов», «Все», «Ничего».
  - `<AddTorrentDialog open initial: { files?: File[]; magnet?: string } | null onOpenChange />`.
  - Entry points in `transfers-page.tsx`:
    - The button opens the source step.
    - A page-wide `dragover` shows a highlight overlay (Astryx `Layer`/`Overlay` component if present, else a full-size `Card`). A `drop` of `.torrent` files opens the preview step with those files.
    - A document `paste` passing `magnetFromPaste` opens the preview step with that magnet.
  - Source step: a drop zone, «Выбрать файл на компьютере…» (`<input type=file multiple accept=".torrent">` via Astryx `FileInput`/`Dropzone`, whichever exists), «или», a magnet/hash `TextInput` with «Вставить» (reads the clipboard), and «Далее →».
  - While a magnet resolves, the dialog shows «Получаем список файлов…». A `preview_timeout` error shows a `Banner` «Не удалось получить список файлов», and the source step stays editable.
  - Preview step:
    - name, size and file count;
    - guessed Title: the first `title.search(guessTitleQuery(name))` result, with poster, plus «Другой тайтл» (opens a search list) and «＋ в watchlist» (toggle; applied after add);
    - preset `Selector` with each option's free space;
    - subfolder `TextInput`, prefilled by `renderSubfolder(preset.subfolderTemplate, title, name)` and re-rendered on preset/title change unless the user edited it;
    - `FileTreeView` (mode `add`), all non-sample files selected by default;
    - footer: «Выбрано N ГБ · свободно после загрузки M ГБ» (M = preset free − selected; shown in red when < 0), «← Назад», «Отмена», «⏸ Добавить на паузе», «▶ Скачать» (primary, Enter submits);
    - `alreadyAdded` → a «Уже добавлен» badge, and both add buttons disabled.
  - Several files:
    - a list on the side (`List`), each item with its own preview state;
    - «Применить ко всем» copies preset, title-less subfolder template mode and quick-filter mode to the others;
    - «Скачать» adds all configured items in sequence and reports per-item failures in a `Banner` without closing.
  - After a successful add: `title.linkTransfer({ hash, titleId })` when a Title is chosen; `title.setWatch` when «＋ в watchlist» is on; a toast «Торрент добавлен»; close.

- [ ] **Step 1:** Scaffold with `bunx astryx build "dialog with two steps: file drop zone and file tree preview with footer actions"` and read `bunx astryx component Dialog`, plus the components the build output names.
- [ ] **Step 2:** Implement the dialog and its entry points. No new pure logic: everything testable is in Task 6.
- [ ] **Step 3:** Run the gate, the build and `astryx doctor`. Then run the app locally (`bun run dev`, with rqbit installed via `RQBIT_BIN`, or against the engine-unavailable path) and check:
  - drop, paste and the button each open the dialog;
  - typing a magnet into the search box does not open it;
  - Enter adds.
- [ ] **Step 4: Commit** `feat(torrents): add-torrent dialog with drop, paste and preview`.

### Task 8: Player and «▶ Смотреть»

**Files:**

- Create: `apps/frontend/src/features/torrents/player-dialog.tsx`, `watch-menu.tsx`
- Modify: the locales

**Interfaces:**

- Consumes: Task 1 `engine.detail`; Task 3 `engine.streamLink`, `engine.playlistLink`, and the same-origin path `/api/stream/<hash>/<idx>` (cookie auth).
- Produces:
  - `<PlayerDialog target: { hash: string; fileIdx: number; name: string } | null onOpenChange />`:
    - `<video controls autoplay src="/api/stream/<hash>/<idx>">` inside an Astryx `Dialog`;
    - on the video's `error` event, shows «Браузер не может воспроизвести этот файл» with the VLC button highlighted;
    - buttons «Открыть в VLC» (`vlcUrl` from `streamLink`) and «Скопировать ссылку» (the signed `url`).
  - `<WatchMenu hash name onPlay(fileIdx, name) />`, a button «▶ Смотреть» that fetches `engine.detail` on open:
    - a single ready playable non-sample file → calls `onPlay` directly;
    - several (a series) → a menu of ready episodes in natural order plus «Плейлист сезона» (downloads the m3u via `playlistLink`);
    - none ready → the button is disabled, with tooltip «Ещё нет готовых файлов».
    - Ruling: the spec's «first unwatched ready episode» needs watch history we don't have. The menu lists ready episodes instead.

- [ ] **Step 1:** Read `bunx astryx component Dialog Menu Tooltip`.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run the gate, the build and `astryx doctor`.
- [ ] **Step 4: Commit** `feat(torrents): in-browser player, VLC link and season playlist`.

### Task 9: Simple view

**Files:**

- Create: `apps/frontend/src/features/torrents/simple-view.tsx`, `torrent-card.tsx`
- Modify: `transfers-page.tsx`, the locales; add a release note (type `feature`) for simple/detailed views

**Interfaces:**

- Consumes: Task 4 `title.transferCards`; Task 5 `countBuckets`, `applyFilters`, `bucketOf`; Task 8 `WatchMenu`, `PlayerDialog`; the existing pause/resume mutations.
- Produces:
  - `<SimpleView torrents cards onOpen(hash) onPlay />`:
    - status chips with counts: «Все», «Качается», «Готово», «Раздаётся», «Пауза», «Ошибка»;
    - groups: «Качается» (header shows the total ETA = max `etaSeconds`), «Готово к просмотру» (bucket ready), «Раздаётся» (collapsed by default);
    - paused and error torrents appear under their chips only, not in a group;
    - two columns on desktop, one on phones (Astryx grid/`Columns` responsive props, no media-query CSS).
  - `<TorrentCard>`:
    - poster `Thumbnail` from the card map, with a placeholder when missing;
    - name, then the Title name when linked;
    - `TransferProgressBar` with «X из Y»;
    - speed and ETA while downloading;
    - `WatchMenu`;
    - pause/resume icon button;
    - status `Tag` = `stateLabel`;
    - clicking the card (outside the buttons) → `onOpen(hash)`.

- [ ] **Step 1:** Run `bunx astryx build "responsive two-column card grid grouped by section with filter chips"`, then read the components it names.
- [ ] **Step 2:** Implement. Hook the view switch so `"simple"` renders `SimpleView`.
- [ ] **Step 3:** Run the gate, the build and `astryx doctor`. Check at 390 px width: one column, no horizontal scroll.
- [ ] **Step 4: Commit** `feat(torrents): simple poster view`.

### Task 10: Detailed view: filters, column picker, bulk bar

**Files:**

- Modify: `apps/frontend/src/features/torrents/detailed-view.tsx`, `torrent-filters.ts` (+test), the locales

**Interfaces:**

- Consumes: Task 5 `applyFilters`, `countBuckets`; `settings.downloads.get` for preset names.
- Produces:
  - Filter chips:
    - status (same buckets as the simple view);
    - preset («Все папки» + each preset name);
    - tracker («Все», «RuTracker», «Kinozal», «Вручную»).
  - Sortable columns stay as today.
  - Column picker: a menu of checkable column names, persisted in `localStorage` key `brotracker.torrents.columns` via `loadColumns`/`saveColumns` in `torrent-filters.ts`. They have the same error-swallowing contract as `view-preference`. Name and progress are always visible.
  - Multi-select bulk bar, shown when ≥ 1 row is selected: «Старт», «Пауза», «К тайтлу» (enabled when exactly one selected row has a title; navigates), «Удалить…» (opens the Task 12 dialog for the selection).
  - A row click (not the checkbox) → `onOpen(hash)`.

- [ ] **Step 1:** Write failing tests for `loadColumns`/`saveColumns`: default set, unknown ids dropped, name/progress always included.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests, the gate, the build and `astryx doctor`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(torrents): detailed view filters, column picker and bulk bar`.

### Task 11: Side panel

**Files:**

- Create: `apps/frontend/src/features/torrents/side-panel.tsx`
- Modify: `transfers-page.tsx`, the locales; add a release note (type `feature`) for the side panel and runtime file selection

**Interfaces:**

- Consumes:
  - Task 1 `engine.detail`, `engine.peers`, `engine.trackers`, `engine.setFiles`;
  - Task 3 `engine.playlistLink`; Task 4 cards; Task 6 file-tree helpers; Task 7 `FileTreeView`; Task 8 `PlayerDialog`;
  - the delete dialog (Task 12);
  - `transferLinks` for the Title link.
- Produces:
  - `<SidePanel hash | null onClose />`: an Astryx side sheet/drawer (`astryx search "drawer"`), opened from both views.
  - Header: name, linked Title (link to `/title/$id`) and save folder.
  - Tab «Файлы»:
    - `FileTreeView` mode `runtime`, with progress per file and ▶ for playable files;
    - edits are staged locally, and a «Применить» button calls `engine.setFiles`; it is disabled when nothing is selected;
    - below it, a hint «Снятые файлы не удаляются с диска».
  - Tab «Пиры»: a `Table` of address, client, connection kind, downloaded, uploaded. It refetches every 3 s while the tab is open. «Нет подключённых пиров» when empty.
  - Tab «Трекеры»: a list of tracker URLs. When empty: «Список трекеров недоступен (торрент добавлен по magnet-ссылке)».
  - Tab «Общее»:
    - info hash (copyable), path, added date, size, ratio (`uploadedBytes / totalBytes`, 2 decimals), source topic link when `topicId` is set (the existing topic URL helper for its tracker);
    - actions: pause/resume, «Плейлист m3u», «Удалить…».
  - `detail` refetches when the list subscription reports a change in that torrent's `progress` or `stateKind`.

- [ ] **Step 1:** Read `bunx astryx component Tabs Table` and the drawer component found by search.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run the gate, the build and `astryx doctor`. Manual check: unchecking a file, then «Применить», makes rqbit's `included` flip on refetch.
- [ ] **Step 4: Commit** `feat(torrents): side panel with files, peers, trackers and details`.

### Task 12: Delete dialog with freed space

**Files:**

- Create: `apps/frontend/src/features/torrents/delete-dialog.tsx`
- Modify: `transfers-page.tsx`, `detailed-view.tsx` (replace the existing confirm), the locales

**Interfaces:**

- Consumes: `engine.delete` / `engine.deleteMany` (existing, `deleteFiles` flag); `LiveTorrent.downloadedBytes` (Task 2); `transferLinks`.
- Produces:
  - `<DeleteDialog targets: LiveTorrent[] onOpenChange />`:
    - a radio choice: «Только торрент (файлы остаются)» (default) and «Вместе с файлами · освободится N ГБ», where N = Σ `downloadedBytes`, formatted like other sizes;
    - when any target has a linked Title, a note «Связанный тайтл останется в watchlist, но его статус сбросится»;
    - confirm button «Удалить» (danger).
  - The implementer confirms the TitleWatch-reset claim by reading the current nightly sync code (`sync-watches` in `title/watch/`). If deleting does NOT reset the watch state, change the note to match the real behaviour and record that in the report.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the gate, the build and `astryx doctor`.
- [ ] **Step 3: Commit** `feat(torrents): delete dialog with freed space`.

### Task 13: Final sweep

**Files:** any touched above; `changes/unreleased/`

- [ ] **Step 1:** Delete code that became dead after the split, e.g. the old inline delete confirm and unused columns code. `bun lint` must report no unused exports in `features/torrents/`.
- [ ] **Step 2:** Every new string exists in both `ru.json` and `en.json`: run `bun run --cwd apps/frontend test` (there is an i18n parity test, if one exists), or diff the key sets with a one-off script.
- [ ] **Step 3:** Release notes exist for: the add dialog, simple/detailed views, the side panel with runtime file selection, streaming/VLC/m3u, and the delete dialog with freed space. Merge them into fewer notes if they overlap.
- [ ] **Step 4:** Run the full gate, the build, and `bunx astryx doctor --built apps/frontend/dist/client`. Expected: all green.
- [ ] **Step 5: Commit** `chore(torrents): phase 3 sweep`.
