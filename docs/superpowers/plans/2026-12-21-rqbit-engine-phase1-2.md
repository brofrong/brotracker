# Built-in rqbit engine + qBittorrent migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the external qBittorrent with an rqbit child process supervised by the backend, keep every current torrent feature working on it, and ship a one-off wizard that moves existing qB torrents into rqbit without re-downloading.

**Architecture:** New adapter module `apps/backend/src/engine/` (rqbit HTTP client, supervisor, port implementation, poller, router) plus an `engine_torrent` table that holds what qB tags held (topic id). Title/watch/home/settings get engine functions injected in their `index.ts`, exactly as they get qB functions today. A separate `qb-migration/` module keeps the slice of the qB client the wizard needs; everything else in `qbittorent/` is deleted.

**Tech Stack:** Bun 1.4.5, TypeScript 7, tRPC v11 (WS subscriptions), drizzle-orm 1.0.0-rc.5 + Postgres, zod 4, pino; React + TanStack Router + Astryx on the frontend; rqbit 9.1.0 static binary.

**Spec:** `docs/superpowers/specs/2026-12-21-rqbit-engine-design.md` (phases 1 and 2; phases 3–4 get their own plans).

## Global Constraints

- rqbit **9.1.0**, release asset `rqbit-linux-amd64`, sha256-checked in the Dockerfile, installed to `/usr/local/bin/rqbit`.
- rqbit HTTP API bound to `127.0.0.1:${RQBIT_API_PORT}` (default `3030`), never published. BitTorrent port `RQBIT_LISTEN_PORT` (default `6881`), published TCP+UDP in compose. UPnP off.
- Supervisor restart backoff: 1 s, doubling, capped at 60 s, forever; every failure logged.
- Engine down ⇒ backend keeps serving; engine endpoints throw `EngineUnavailableError`; tRPC maps it to `PRECONDITION_FAILED` with message `engine_unavailable`.
- `stateKind` is exactly: `checking`, `downloading`, `stalled`, `seeding`, `paused`, `completed`, `error`, `metadata`. `stalled` = live, not finished, download speed 0 for ≥ 30 s.
- Speeds in our API are **bytes/s**. rqbit reports `{ mbps }` where mbps is MiB/s (`bytes = mbps * 1024 * 1024`).
- Every rqbit add passes `overwrite=true` (without it rqbit refuses existing files and can't resume/seed).
- "Add paused" = `POST /torrents` then immediately `POST /torrents/{hash}/pause` (rqbit's HTTP add has no `paused`; pause during `initializing` is supported and takes effect after the check).
- Files on disk are never moved or renamed by brotracker (Jellyfin/Plex read the same folders).
- The `qbittorent/` folder is deleted, not renamed; no new `qbittorrent` spelling except in `qb-migration/` and existing persisted keys (`title_watch.qb_hash`, title-link keys `qb:<hash>`), which stay as they are.
- Downloads root comes from env `DOWNLOADS_DIR` (default `/downloads`); presets are paths relative to it; a relative path containing `..` or starting with `/` is rejected.
- Preset kinds reuse `TitleKind`: `"films" | "tv"`, plus `"other"`. Default presets: «Фильмы» → `films`, kind `films`; «Сериалы» → `series`, kind `tv`.
- Frontend: Astryx rules from `AGENTS.md` (templates, no raw `<div>`, token-backed styles); run `bunx astryx doctor --built apps/frontend/dist/client` before delivering UI tasks.
- Every user-facing change has a note in `changes/unreleased/` (`docs/agents/release-notes.md`).
- Each task ends green on: `bun check`, `bun lint`, `bun fmt --check` (repo root), `bun test src` (in `apps/backend`), `bun run --cwd apps/frontend test` when frontend files changed.
- Work on branch `feat/rqbit-engine` (worktree via superpowers:using-git-worktrees), never on `main`. Commit messages are conventional and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Wrong path mapping in migration.** If a qB torrent's mapped folder doesn't exist inside the container, rqbit would start a full download into the wrong place. Expected: such a torrent is not added at all and is listed as «данные не найдены». Tested in Task 11.
2. **rqbit restarts or is still loading.** An empty or failed `GET /torrents` right after start must not delete `engine_torrent` rows (that would lose topic links, an anti-goal). Expected: orphans are deleted only after being absent from 3 consecutive successful lists, with at least 5 min since the engine became ready. Tested in Task 6.
3. **Counters reset on rqbit restart.** rqbit session counters start at 0 again. Expected: Home's all-time totals keep growing and the 30-day chart has no gap or negative day. Tested in Task 3.
4. **Global limit after an engine restart.** Expected: the saved limit is re-applied on every (re)start, so the limit doesn't silently stop working. Tested in Task 6.
5. **Engine binary missing (local macOS dev) or crashing.** Expected: the title page, Home and search still render; torrent lists are empty; mutations fail with `engine_unavailable`; the UI shows the banner. Tested in Tasks 5, 7 and 8.

---

## File map

```
apps/backend/src/
  engine/
    engine.types.ts          port: Engine, LiveTorrent, EngineStateKind, inputs, errors
    rqbit.types.ts           zod schemas for rqbit wire JSON
    rqbit.client.ts          createRqbitClient({ baseUrl, fetch }) — thin HTTP client
    engine-state.ts          deriveStateKind, STATE_LABELS, mibpsToBytes
    live-torrent.ts          toLiveTorrent(details, meta, ctx)
    transfer-counters.ts     accumulateCounters (pure)
    supervisor.ts            createSupervisor(deps) — spawn/health/backoff/stop
    engine.ts                createEngine(deps): Engine — the port implementation
    orphan-sweeper.ts        createOrphanSweeper (pure state machine)
    engine-torrent.repository.ts   drizzle access to engine_torrent / engine_counters
    add-from-tracker.ts      moved from qbittorent/, now takes topicId
    engine.poller.ts         moved from qbittorent/qbittorent.poller.ts
    engine.router.ts         tRPC namespace `engine`
    index.ts                 composition: env → client → supervisor → engine
  db/engine/engine-torrent.schema.ts
  db/engine/engine-counters.schema.ts
  settings/downloads-config.ts      zod schema, defaults, resolveOutputFolder, presetForKind
  qb-migration/
    qb.client.ts             subset of the old qB client (list, files, export, pause, delete)
    plan-migration.ts        pure planner
    migration-runner.ts      createMigrationRunner(deps)
    qb-migration.router.ts   tRPC namespace `qbMigration`
    index.ts
apps/frontend/src/
  features/torrents/…        call sites → trpc.engine.*, banner, global limit control
  features/settings/downloads-settings.tsx   presets + limits (rewritten)
  features/settings/qb-migration-wizard.tsx  wizard (phase 2)
  shared/lib/transfer-status.ts               new stateKind enum
Dockerfile, docker/docker-compose.yml, changes/unreleased/<ts>-rqbit-engine.md
```

---

### Task 1: rqbit wire types and HTTP client

**Files:**

- Create: `apps/backend/src/engine/rqbit.types.ts`, `apps/backend/src/engine/rqbit.client.ts`, `apps/backend/src/engine/engine.types.ts` (errors only for now)
- Test: `apps/backend/src/engine/rqbit.client.test.ts`

**Interfaces:**

- Produces (`engine.types.ts`): `class EngineUnavailableError extends Error` (name `"EngineUnavailableError"`), `class EngineRequestError extends Error { status: number }`.
- Produces (`rqbit.types.ts`): zod schemas + inferred types `RqbitTorrentDetails { info_hash: string; name: string | null; output_folder: string; files?: RqbitFile[]; stats?: RqbitStats }`, `RqbitFile { name; components: string[]; length: number; included: boolean }`, `RqbitStats { state: "initializing" | "live" | "paused" | "error"; file_progress: number[]; error: string | null; progress_bytes; uploaded_bytes; total_bytes; finished: boolean; live: { download_speed: { mbps: number }; upload_speed: { mbps: number } } | null }`, `RqbitSessionStats { counters: { fetched_bytes: number; uploaded_bytes: number }; download_speed: { mbps }; upload_speed: { mbps } }`, `RqbitLimits { download_bps: number | null; upload_bps: number | null }`. Schemas use `.passthrough()`/loose objects so unknown fields don't fail parsing.
- Produces (`rqbit.client.ts`): `createRqbitClient({ baseUrl: string; fetch?: typeof fetch })` returning `RqbitClient`:
  - `listTorrents(): Promise<RqbitTorrentDetails[]>` — `GET /torrents?with_stats=true`
  - `add(body: Uint8Array | string, q: { outputFolder?: string; onlyFiles?: number[]; listOnly?: boolean }): Promise<RqbitTorrentDetails>` — `POST /torrents?overwrite=true&…`; string body is sent with `is_url=true`; returns `details` from the response
  - `pause(hash)`, `start(hash)`, `forget(hash)`, `deleteWithFiles(hash)` — `POST /torrents/{hash}/pause|start|forget|delete`
  - `updateOnlyFiles(hash, files: number[])` — `POST /torrents/{hash}/update_only_files` JSON `{ only_files }`
  - `sessionStats(): Promise<RqbitSessionStats>` — `GET /stats`
  - `getLimits(): Promise<RqbitLimits>` / `setLimits(l: RqbitLimits)` — `GET/POST /torrents/limits` (JSON keys `download_bps`, `upload_bps`; `null` = unlimited)
  - `ping(): Promise<boolean>` — `GET /` answers 2xx

- [ ] **Step 1: Write the failing tests** (fake `fetch` that records `Request`s and returns canned JSON)

```ts
test("listTorrents asks for stats and parses rqbit JSON", async () => {
	const { client, calls } = clientWith({ torrents: [rqbitDetailsFixture()] });
	const list = await client.listTorrents();
	expect(calls[0].url).toBe("http://127.0.0.1:3030/torrents?with_stats=true");
	expect(list[0].info_hash).toBe("aa".repeat(20));
	expect(list[0].stats?.live?.download_speed.mbps).toBe(1.5);
});
test("add sends overwrite=true, output_folder and comma-joined only_files", async () => {
	const { client, calls } = clientWith({ id: 1, details: rqbitDetailsFixture(), output_folder: "/downloads/films/X", seen_peers: null });
	await client.add(new Uint8Array([1, 2]), { outputFolder: "/downloads/films/X", onlyFiles: [0, 2] });
	const url = new URL(calls[0].url);
	expect(url.searchParams.get("overwrite")).toBe("true");
	expect(url.searchParams.get("output_folder")).toBe("/downloads/films/X");
	expect(url.searchParams.get("only_files")).toBe("0,2");
	expect(url.searchParams.has("is_url")).toBe(false);
});
test("add with a magnet string sets is_url=true", …);
test("connection refused becomes EngineUnavailableError", async () => {
	const client = createRqbitClient({ baseUrl: BASE, fetch: async () => { throw new TypeError("fetch failed"); } });
	await expect(client.listTorrents()).rejects.toBeInstanceOf(EngineUnavailableError);
});
test("HTTP 400 becomes EngineRequestError with rqbit's message", …); // status 400, message includes body text
```

- [ ] **Step 2: Run** `cd apps/backend && bun test src/engine/rqbit.client.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the three files. One private `request(path, init)` maps thrown fetch errors → `EngineUnavailableError`, non-2xx → `EngineRequestError(status, text)`, parses JSON with the zod schema.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): add rqbit HTTP client`

---

### Task 2: State mapping and `LiveTorrent`

**Files:**

- Create: `apps/backend/src/engine/engine-state.ts`, `apps/backend/src/engine/live-torrent.ts`
- Modify: `apps/backend/src/engine/engine.types.ts`
- Test: `apps/backend/src/engine/engine-state.test.ts`, `apps/backend/src/engine/live-torrent.test.ts`

**Interfaces:**

- Consumes: `RqbitTorrentDetails`, `RqbitStats` (Task 1).
- Produces (`engine.types.ts`):
  ```ts
  export type EngineStateKind =
  	| "checking"
  	| "downloading"
  	| "stalled"
  	| "seeding"
  	| "paused"
  	| "completed"
  	| "error"
  	| "metadata";
  export type TorrentMeta = { topicId: string | null; addedAt: Date | null };
  export type LiveTorrent = {
  	id: string;
  	name: string;
  	progress: number;
  	size: number;
  	downloadSpeed: number;
  	uploadSpeed: number;
  	etaSeconds: number | null;
  	addedOn: number;
  	savePath: string;
  	stateKind: EngineStateKind;
  	stateLabel: string;
  	topicId: string | null;
  	error: string | null;
  };
  ```
- Produces (`engine-state.ts`): `mibpsToBytes(mbps: number): number` (rounded integer), `STALL_AFTER_MS = 30_000`, `deriveStateKind(stats: RqbitStats | undefined, zeroSpeedSinceMs: number | null, nowMs: number): EngineStateKind`, `STATE_LABELS: Record<EngineStateKind, string>`.
- Produces (`live-torrent.ts`): `toLiveTorrent(d: RqbitTorrentDetails, meta: TorrentMeta | null, ctx: { nowMs: number; zeroSpeedSinceMs: number | null }): LiveTorrent`.

Rules (`deriveStateKind`): no stats → `metadata`; `error` state or non-null `error` → `error`; `initializing` → `checking`; `paused` → `finished ? "completed" : "paused"`; `live` → `finished ? "seeding" : zeroSince != null && now − zeroSince ≥ 30 000 ? "stalled" : "downloading"`.
Labels: checking «Проверка», downloading «Загрузка», stalled «Простой», seeding «Раздаётся», paused «На паузе», completed «Готово», error «Ошибка», metadata «Метаданные».
`toLiveTorrent`: `progress = total_bytes ? progress_bytes / total_bytes : 0`; `size = total_bytes`; `etaSeconds = downloadSpeed > 0 && !finished ? ceil((total − progress)/speed) : null`; `addedOn = meta?.addedAt ? seconds : 0`; `name = d.name ?? info_hash`; `savePath = output_folder`.

- [ ] **Step 1: Write the failing tests** — one table-driven test for `deriveStateKind` covering every row above, including the boundary (`now − zeroSince = 29 999` → `downloading`, `30 000` → `stalled`); `mibpsToBytes(1.5) === 1_572_864`; `toLiveTorrent` with `meta = null` gives `topicId: null`, `addedOn: 0`; finished torrent has `etaSeconds: null`; `progress` is 0 when `total_bytes` is 0.
- [ ] **Step 2: Run** `bun test src/engine/engine-state.test.ts src/engine/live-torrent.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): map rqbit stats to LiveTorrent`

---

### Task 3: `engine_torrent` / `engine_counters` tables and the counter accumulator

**Files:**

- Create: `apps/backend/src/db/engine/engine-torrent.schema.ts`, `apps/backend/src/db/engine/engine-counters.schema.ts`, `apps/backend/src/engine/transfer-counters.ts`, `apps/backend/src/engine/engine-torrent.repository.ts`
- Modify: `apps/backend/src/db/schema.ts` (re-export)
- Generated: `apps/backend/drizzle/<timestamp>_engine/…` via `bun run db:generate`
- Test: `apps/backend/src/engine/transfer-counters.test.ts`

**Interfaces:**

- Produces (schema): `engine_torrent(info_hash text PK, topic_id text null, folder_preset_id text null, added_at timestamptz not null default now(), completed_at timestamptz null)`. No `tracker` column: it is derived from `topic_id` via `trackerSourceFromTopicId` (spec left columns to the builder). `engine_counters(id text PK = 'total', total_downloaded bigint, total_uploaded bigint, last_session_downloaded bigint, last_session_uploaded bigint, updated_at timestamptz)`. Use `bigint({ mode: "number" })`.
- Produces (`transfer-counters.ts`):
  ```ts
  export type CounterState = {
  	totalDownloaded: number;
  	totalUploaded: number;
  	lastSessionDownloaded: number;
  	lastSessionUploaded: number;
  };
  export function accumulateCounters(
  	prev: CounterState,
  	session: { downloaded: number; uploaded: number },
  ): CounterState;
  ```
  For each direction: `session ≥ last` → `total += session − last`; `session < last` (rqbit restarted) → `total += session`; then `last = session`.
- Produces (repository): `createEngineTorrentRepository(db)` with `listMeta(): Promise<Map<string, TorrentMeta & { folderPresetId: string | null }>>`, `upsertMeta(hash, { topicId, folderPresetId, addedAt? })`, `deleteMeta(hashes: string[])`, `loadCounters(): Promise<CounterState | null>`, `saveCounters(state)`, `latestTransferSnapshot(): Promise<{ downloadedBytes; uploadedBytes } | null>` (reads `transfer_snapshots` ordered by `day desc`). Hashes are stored lowercase.

- [ ] **Step 1: Write the failing tests** for `accumulateCounters`: growth adds the delta; a restart (`session` drops from 900 to 50) adds 50, not −850; two restarts in a row; unchanged session adds 0.
- [ ] **Step 2: Run** `bun test src/engine/transfer-counters.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `accumulateCounters`, the two schemas, the repository, and the `db/schema.ts` re-export.
- [ ] **Step 4: Generate the migration** `cd apps/backend && bun run db:generate --name engine` — Expected: a new folder in `apps/backend/drizzle/` creating both tables; inspect the SQL.
- [ ] **Step 5: Run** the tests and `bun check` — Expected: PASS.
- [ ] **Step 6: Commit** `feat(engine): add engine_torrent metadata and counter tables`

---

### Task 4: Downloads settings (root, presets, limits)

**Files:**

- Create: `apps/backend/src/settings/downloads-config.ts`
- Modify: `apps/backend/src/utils/env.ts` (add `DOWNLOADS_DIR`, `RQBIT_BIN`, `RQBIT_API_PORT`, `RQBIT_LISTEN_PORT`, `RQBIT_STATE_DIR`), `apps/backend/src/settings/provider-config.ts` (+ `.live.ts`): `DOWNLOADS_PROVIDER = "downloads"`, `loadDownloads()`, `saveDownloads()`; `apps/backend/src/settings/settings.router.ts`: `settings.downloads.get/set`
- Test: `apps/backend/src/settings/downloads-config.test.ts`, extend `apps/backend/src/utils/env.test.ts`

**Interfaces:**

- Produces:
  ```ts
  export type PresetKind = TitleKind | "other";
  export type FolderPreset = {
  	id: string;
  	name: string;
  	relativePath: string;
  	kind: PresetKind;
  };
  export type DownloadsConfig = {
  	presets: FolderPreset[];
  	limits: { downloadBps: number | null; uploadBps: number | null };
  };
  export const DEFAULT_DOWNLOADS_CONFIG: DownloadsConfig; // presets «Фильмы»(id "films", path "films", kind "films"), «Сериалы»(id "series", path "series", kind "tv"); limits null/null
  export const downloadsConfigSchema; // zod; relativePath: trimmed, no leading "/", no ".." segment, non-empty
  export function presetForKind(
  	config: DownloadsConfig,
  	kind: PresetKind,
  ): FolderPreset; // first preset of that kind, else first preset
  export function presetPath(root: string, preset: FolderPreset): string; // path.join(root, relativePath)
  export function resolveOutputFolder(
  	root: string,
  	preset: FolderPreset,
  	torrent: { name: string; isMultiFile: boolean },
  ): string;
  ```
  `resolveOutputFolder`: single-file → `presetPath`; multi-file → `presetPath/<sanitized name>` (`/`, `\`, `:` and control chars → `_`; result must stay under `root`, otherwise throw). This matches qB's default layout, so auto-adds land where they land today.
- Env defaults: `DOWNLOADS_DIR=/downloads`, `RQBIT_BIN=/usr/local/bin/rqbit`, `RQBIT_API_PORT=3030`, `RQBIT_LISTEN_PORT=6881`, `RQBIT_STATE_DIR=/data/rqbit`.
- `settings.downloads.get` returns `DownloadsConfig & { root: string; listenPort: number }`; `set` takes `DownloadsConfig` (limits are applied to rqbit by the engine in Task 6, so `set` calls an injected `onLimitsChanged`).
- Path mapping during migration: qB's save paths come from qB's container and may use a different prefix than brotracker; the wizard maps them in Task 11, so presets must point at the **existing** library folders under `DOWNLOADS_DIR`.

- [ ] **Step 1: Write the failing tests:** default config parses; `relativePath: "../etc"` and `"/abs"` are rejected; `presetForKind(cfg, "tv").id === "series"`; `resolveOutputFolder("/downloads", films, { name: "Dune: Part Two", isMultiFile: true }) === "/downloads/films/Dune_ Part Two"`; single-file → `"/downloads/films"`; env test: defaults applied when unset.
- [ ] **Step 2: Run** `bun test src/settings/downloads-config.test.ts src/utils/env.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**; the router `set` validates with `downloadsConfigSchema`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): add download folder presets`

---

### Task 5: Supervisor

**Files:**

- Create: `apps/backend/src/engine/supervisor.ts`
- Test: `apps/backend/src/engine/supervisor.test.ts`

**Interfaces:**

- Produces:
  ```ts
  export type EngineStatus = {
  	state: "starting" | "ready" | "unavailable";
  	error: string | null;
  };
  export type SupervisorDeps = {
  	binPath: string;
  	args: string[];
  	spawn: (bin: string, args: string[]) => ChildHandle; // ChildHandle = { exited: Promise<number>; kill(): void; lines: AsyncIterable<string> }
  	binExists: (bin: string) => Promise<boolean>;
  	ping: () => Promise<boolean>;
  	onReady: () => Promise<void>; // Task 6 re-applies limits here
  	sleep: (ms: number) => Promise<void>;
  	log: {
  		info: (o: object, m: string) => void;
  		warn: (o: object, m: string) => void;
  		error: (o: object, m: string) => void;
  	};
  };
  export function backoffMs(attempt: number): number; // 1000·2^attempt, max 60_000
  export function rqbitArgs(o: {
  	apiPort: number;
  	listenPort: number;
  	stateDir: string;
  	downloadsDir: string;
  }): string[];
  export function createSupervisor(deps: SupervisorDeps): {
  	start(): void;
  	stop(): Promise<void>;
  	status(): EngineStatus;
  	onStatusChange(cb: (s: EngineStatus) => void): () => void;
  };
  ```
- `rqbitArgs` → `["--http-api-listen-addr", "127.0.0.1:<apiPort>", "--listen-port", "<listenPort>", "--disable-upnp-port-forward", "server", "start", "--persistence-location", "<stateDir>/session", "<downloadsDir>"]`. Global flags go before `server start`; confirm against `rqbit --help` / `rqbit server start --help` of 9.1.0 when the binary is available and adjust only the flag spelling.
- Loop: binary missing → status `unavailable` with error `"rqbit binary not found: <path>"`, retry with backoff (lets dev install it without restarting). Spawn → poll `ping` every 250 ms up to 15 s → `ready`, reset attempt, call `onReady` (an `onReady` error is logged, not fatal) → await `exited` → `unavailable`, log exit code, sleep `backoffMs(attempt++)`, respawn. `stop()` sets a flag, kills the child, resolves after exit; no respawn after stop. Child stdout/stderr lines go to `log.info({ engine: "rqbit" }, line)`.

- [ ] **Step 1: Write the failing tests** (fake spawn with a controllable `exited` promise, fake `sleep` that records delays):
  - `backoffMs` gives 1000, 2000, 4000, …, 32000, 60000, 60000.
  - Missing binary: status `unavailable`, `spawn` never called, sleeps recorded `[1000, 2000]` after two loops.
  - Healthy start: status goes `starting → ready`, `onReady` called once.
  - Child exits: status `unavailable`, then respawn after `sleep(1000)`; `onReady` called again after the second ready.
  - `onReady` throws: still `ready`, error logged.
  - `stop()` kills the child and no further `spawn` happens.
- [ ] **Step 2: Run** `bun test src/engine/supervisor.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): supervise rqbit child process`

---

### Task 6: Engine port implementation

**Files:**

- Create: `apps/backend/src/engine/engine.ts`, `apps/backend/src/engine/orphan-sweeper.ts`
- Modify: `apps/backend/src/engine/engine.types.ts`
- Test: `apps/backend/src/engine/engine.test.ts`, `apps/backend/src/engine/orphan-sweeper.test.ts`

**Interfaces:**

- Consumes: `RqbitClient` (1), `toLiveTorrent`, `deriveStateKind` (2), repository + `accumulateCounters` (3), `DownloadsConfig` helpers (4), `EngineStatus` (5).
- Produces (`engine.types.ts`):
  ```ts
  export type TorrentSource =
  	{ kind: "bytes"; bytes: Uint8Array } | { kind: "magnet"; uri: string };
  export type TorrentPreview = {
  	infoHash: string;
  	name: string;
  	isMultiFile: boolean;
  	totalBytes: number;
  	files: { index: number; path: string[]; length: number }[];
  };
  export type AddTorrentInput = {
  	source: TorrentSource;
  	target: { presetKind: PresetKind } | { outputFolder: string }; // outputFolder is absolute, used by migration and watch replace
  	topicId: string | null;
  	onlyFiles?: number[];
  	paused?: boolean;
  	addedAt?: Date;
  };
  export type TransferStats = {
  	downloadedBytes: number;
  	uploadedBytes: number;
  	downloadSpeed: number;
  	uploadSpeed: number;
  	freeSpaceBytes: number | null;
  };
  export type SpeedLimits = {
  	downloadBps: number | null;
  	uploadBps: number | null;
  };
  export type Engine = {
  	status(): EngineStatus;
  	listTorrents(): Promise<LiveTorrent[]>;
  	previewTorrent(source: TorrentSource): Promise<TorrentPreview>;
  	addTorrent(input: AddTorrentInput): Promise<{ infoHash: string }>;
  	pause(hashes: string[] | "all"): Promise<void>;
  	resume(hashes: string[] | "all"): Promise<void>;
  	remove(hashes: string[], opts: { deleteFiles: boolean }): Promise<void>;
  	torrentStats(hash: string): Promise<{
  		state: RqbitStats["state"];
  		progressBytes: number;
  		totalBytes: number;
  		finished: boolean;
  	} | null>;
  	getTransferStats(): Promise<TransferStats>;
  	getFreeSpace(dir?: string): Promise<number | null>;
  	getLimits(): Promise<SpeedLimits>;
  	setLimits(l: SpeedLimits): Promise<void>;
  	applySavedLimits(): Promise<void>; // passed to the supervisor as onReady
  };
  ```
- Produces: `createEngine(deps: { client: RqbitClient; repo: EngineTorrentRepository; supervisorStatus: () => EngineStatus; loadDownloads: () => Promise<DownloadsConfig>; saveDownloads: (c) => Promise<void>; downloadsDir: string; statfs: (dir: string) => Promise<{ bavail: number; bsize: number }>; now: () => number }): Engine`.
- Produces: `createOrphanSweeper({ minAbsentLists: 3, minReadyAgeMs: 300_000 })` with `observe(presentHashes: Set<string>, knownHashes: string[], readySinceMs: number, nowMs: number): string[]` → hashes safe to delete.

Behaviour:

- Every method except `status` throws `EngineUnavailableError` when `supervisorStatus().state !== "ready"`.
- `listTorrents`: client list + `repo.listMeta()`, `toLiveTorrent` each; keeps a `Map<hash, zeroSpeedSinceMs>` for stall detection (set when live and download speed 0, cleared otherwise); passes the sweeper's result to `repo.deleteMeta`; sets `completed_at` the first time a torrent is `finished`.
- `previewTorrent`: `client.add(body, { listOnly: true })`; `isMultiFile = files.length > 1 || files[0].components.length > 1`.
- `addTorrent`: preview → resolve the output folder (`resolveOutputFolder(downloadsDir, presetForKind(...), preview)` or the given `outputFolder`) → `repo.upsertMeta` **before** `client.add` (so the poller never sees it without meta) → `client.add(body, { outputFolder, onlyFiles })` → if `paused`, `client.pause(hash)` immediately. If `client.add` throws, delete the meta row and rethrow.
- `pause/resume("all")` iterates the current list. `remove` → `deleteWithFiles` or `forget`, then `repo.deleteMeta`.
- `getTransferStats`: `client.sessionStats()` → `accumulateCounters(state, …)` → `repo.saveCounters`. On first run with no counter row, seed totals from `repo.latestTransferSnapshot()` (the last qB-era all-time totals) so Home's chart continues, with `last* = 0`. Speeds via `mibpsToBytes`. `freeSpaceBytes = getFreeSpace()`.
- `getFreeSpace(dir = downloadsDir)`: `bavail * bsize`; `null` on error. Use `fs.promises.statfs` (check Bun supports it; if not, parse `df -Pk <dir>`).
- `setLimits`: save into `DownloadsConfig.limits`, then `client.setLimits`. `applySavedLimits`: load, then `client.setLimits`.

- [ ] **Step 1: Write the failing tests** (fake client + in-memory repo + fixed `now`):
  - a torrent with no meta row lists with `topicId: null`;
  - `addTorrent` for kind `tv` multi-file "Show S01" → `client.add` called with `outputFolder "/downloads/series/Show S01"`, meta row has the topicId, and `pause` is called after `add` only when `paused: true`;
  - a failing `client.add` leaves no meta row;
  - stall: zero speed at t=0 and t=31 s → second list says `stalled`;
  - `getTransferStats` with no counter row and a last snapshot of 5 TB / 1 TB → `downloadedBytes = 5 TB + session`;
  - a counter reset between two calls never lowers `downloadedBytes`;
  - `applySavedLimits` sends the saved `{ downloadBps: 1_048_576, uploadBps: null }` to `client.setLimits`;
  - when status is `unavailable`, `listTorrents` rejects with `EngineUnavailableError`;
  - sweeper: a hash absent from 2 lists is kept; absent from 3 lists but engine ready for only 60 s is kept; absent from 3 lists after 5 min is returned.
- [ ] **Step 2: Run** `bun test src/engine/engine.test.ts src/engine/orphan-sweeper.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(engine): implement the engine port on rqbit`

---

### Task 7: Composition, poller, router, add-from-tracker

**Files:**

- Create: `apps/backend/src/engine/index.ts`, `apps/backend/src/engine/engine.router.ts`
- Move (git mv, then edit): `qbittorent/qbittorent.poller.ts` → `engine/engine.poller.ts`; `qbittorent/add-from-tracker.ts` (+ test) → `engine/add-from-tracker.ts`
- Modify: the app router file that mounts `qbittorentRouter` (find with `grep -rn qbittorentRouter apps/backend/src`), `apps/backend/src/index.ts` (start the supervisor after migrations; stop it on `SIGTERM`/`SIGINT`)
- Test: `apps/backend/src/engine/add-from-tracker.test.ts` (updated), `apps/backend/src/engine/engine.router.test.ts`

**Interfaces:**

- Consumes: `createEngine` (6), `createSupervisor`, `rqbitArgs` (5), env (4).
- Produces (`engine/index.ts`): `export const engine: Engine`, `export function startEngine(): void`, `export function stopEngine(): Promise<void>`, `export const addFromTracker: (torrentFileUrl: string, kind: TitleKind, topicId: string | null) => Promise<void>`, `export function onEngineStatus(cb)`. Real spawn uses `Bun.spawn` with `stdout/stderr: "pipe"`.
- Produces (`add-from-tracker.ts`): `createAddFromTracker({ fetchTorrentFile, addTorrent: Engine["addTorrent"] })` → `addFromTracker(url, kind, topicId)` calls `addTorrent({ source: { kind: "bytes", bytes }, target: { presetKind: kind }, topicId })`. The `loadConfig`/`AddFromTrackerPreconditionError` path for "qB not configured" goes away (presets always exist); `AddFromTrackerGatewayError` and the URL allow-list stay.
- Produces (`engine.router.ts`, mounted as `engine`): `status` (query → `EngineStatus & { listenPort }`), `statusUpdates` (subscription), `list`, `listUpdates` (subscription, same payload as today's), `freeSpace`, `pause/pauseMany/pauseAll`, `resume/resumeMany/resumeAll`, `delete/deleteMany` (input `deleteFiles` default `true`, as today), `add({ torrentFileUrl, mediaType: TitleKind, topicId? })`, `limits.get`, `limits.set({ downloadBps: number | null, uploadBps: number | null })`. Same procedure names as `qbittorentRouter` so the frontend diff is a namespace rename. Errors: `EngineUnavailableError` → `PRECONDITION_FAILED` `engine_unavailable`; `EngineRequestError` → `BAD_GATEWAY` with its message.

- [ ] **Step 1: Write the failing tests:** add-from-tracker passes `target: { presetKind: "tv" }` and the topicId through; router test with a fake engine whose `listTorrents` throws `EngineUnavailableError` → caller gets `TRPCError` code `PRECONDITION_FAILED`, message `engine_unavailable`.
- [ ] **Step 2: Run** `bun test src/engine` — Expected: FAIL.
- [ ] **Step 3: Implement**; the poller keeps its 2000 ms cadence and polls `engine.listTorrents()`; a poll that throws `EngineUnavailableError` emits an empty list instead of crashing the subscription.
- [ ] **Step 4: Run** `bun test src/engine && bun check` — Expected: PASS.
- [ ] **Step 5: Smoke test locally** (if `rqbit` is installed on the dev machine): `RQBIT_BIN=$(which rqbit) DOWNLOADS_DIR=/tmp/bt RQBIT_STATE_DIR=/tmp/bt-state bun run --cwd apps/backend dev`; Expected log: `rqbit ready`. Without the binary, expected: backend serves, log shows `rqbit binary not found`, retries with growing delays.
- [ ] **Step 6: Commit** `feat(engine): wire engine router, poller and supervisor`

---

### Task 8: Rewire title, watch and home through the port; delete qB code

**Files:**

- Modify: `title/topic-tag.ts`, `title/title.types.ts`, `title/title.ts`, `title/waiting-search.ts`, `title/watchlist.ts`, `title/index.ts`, `title/watch/index.ts`, `title/watch/check-topic-now.ts`, `home/index.ts`, `home/transfer-history.ts`, `settings/settings.router.ts` (drop `providers.qbittorrent.set/test`; keep `get` until Task 12 removes it)
- Rename: `title/watch/replace-torrent-in-qb.ts` → `replace-torrent.ts`, `title/watch/sync-watches-from-qb.ts` → `sync-watches-from-engine.ts` (+ tests)
- Delete: `qbittorent/` except `qbittorent.client.ts` + `qbittorent.types.ts`, which are moved to `qb-migration/qb.client.ts` / `qb-migration/qb.types.ts` in this task (only the functions Task 11 needs: `getTorrents`, torrent files, export, pause, delete without files; `loadQbittorrentConfig` stays in settings)
- Tests: every `*.test.ts` under `title/` and `home/` that fakes qB torrents

**Interfaces:**

- Consumes: `engine` + `addFromTracker` from `engine/index.ts`, `LiveTorrent`, `Engine`.
- Changes:
  - `TaggedLiveTorrent` / `TaggedQbTorrent` → `TopicLiveTorrent = { hash; progress; stateKind: EngineStateKind; stateLabel; downloadSpeed; etaSeconds: number | null; topicId: string | null }`; `TopicTransfer.etaSeconds: number | null`.
  - `findTransferForTopic(topicId, torrents)` matches on `torrent.topicId === normalizeTopicId(topicId)`. `normalizeTopicId` turns legacy bare rutracker digits into `formatTorrentId("rutracker", digits)`; the migration stores normalized ids.
  - `topicTag`, `extractTopicIdFromTags`, `TOPIC_TAG_PREFIX` move to `qb-migration/` (only the migration reads tags now).
  - `TitleDeps`: `listTaggedTorrents` → `listTopicTorrents(): Promise<TopicLiveTorrent[]>`; `addFromTracker(url, kind, topicId: string | null)`; `listQbTorrents` → `listEngineTorrents(): Promise<EngineTorrentSummary[]>` where `EngineTorrentSummary = { hash; name; savePath; topicId: string | null; size }`.
  - `title/index.ts` wraps engine calls: `EngineUnavailableError` → `[]` (as `QbittorrentNotConfiguredError` today).
  - `transferLinks` in `title.ts`: `topicId` comes from `torrent.topicId`; link keys `qb:${hash}` and `topic:${id}` stay unchanged (persisted data).
  - `replace-torrent.ts`: `createReplaceTorrent({ listTorrents, removeKeepFiles, addTorrent, seriesFolder })`. Finds the existing torrent by `topicId`, removes it keeping files, re-adds with `target: { outputFolder: existing.savePath }` (rqbit then re-checks and only fetches new episodes); with no existing torrent, `target: { presetKind: "tv" }`. Input: `{ topicId, torrentBytes }` (no `tags`).
  - `sync-watches-from-engine.ts`: only torrents whose `savePath` is under `presetPath(root, presetForKind(cfg, "tv"))`; topic id from `torrent.topicId`.
  - Watch deps: `replaceInQb` → `replaceTorrent`, `syncFromQb` → `syncFromEngine`. `title_watch.qb_hash` and `qbHash` field names stay.
  - `home/index.ts` and `transfer-history.ts`: `engine.getTransferStats()`; skip the sample on `EngineUnavailableError` (same as the old not-configured skip).
  - `waiting-search.ts`: `addToQb` → `addToEngine(url, kind, topicId)`.

- [ ] **Step 1: Update the tests first**: replace `tags: "brotracker:topic:rutracker:123"` fixtures with `topicId: "rutracker:123"` (use the real `formatTorrentId` output), rename deps. Add: `findTransferForTopic("123", [{ topicId: "rutracker:123", … }])` matches (legacy digits); replace-torrent re-adds into the existing torrent's `savePath` and calls `removeKeepFiles` first; sync ignores torrents outside the series folder; `listTopicTorrents` returns `[]` when the engine throws `EngineUnavailableError`.
- [ ] **Step 2: Run** `cd apps/backend && bun test src/title src/home` — Expected: FAIL (types and imports).
- [ ] **Step 3: Implement** the changes above; delete the old qB folder.
- [ ] **Step 4: Verify nothing still imports it:** `grep -rn "qbittorent" apps/backend/src` — Expected: no matches. `grep -rn "QbittorrentNotConfiguredError" apps/backend/src` — matches only in `qb-migration/`.
- [ ] **Step 5: Run** `bun test src && bun check` (backend) — Expected: PASS.
- [ ] **Step 6: Commit** `refactor: route title, watch and home through the engine port`

---

### Task 9: Frontend parity on the engine

**Files:**

- Modify: `apps/frontend/src/features/torrents/transfers-page.tsx`, `features/search/download-torrent-dialog.tsx`, `features/home/home-page.tsx`, `features/home/transfer-stats-widget.tsx`, `shared/lib/trpc-subscription.ts`, `shared/lib/transfer-status.ts`, `shared/i18n/locales/ru.json`, `shared/i18n/locales/en.json`, `features/settings/downloads-settings.tsx`, `routes/settings.tsx`
- Create: `features/torrents/engine-banner.tsx`, `features/torrents/global-limit-control.tsx`
- Test: `apps/frontend/src/shared/lib/transfer-status.test.ts`

**Interfaces:**

- Consumes: tRPC `engine.*` (7), `settings.downloads.get/set` (4).
- Changes:
  - `trpc.qbittorent.*` → `trpc.engine.*` at every call site; `trpc.settings.providers.qbittorrent.get` "is configured" checks → `trpc.engine.status` (`ready`).
  - `transfer-status.ts` works on the new enum: bucket `error` ← `error`; `paused` ← `paused`, `completed`; `seeding` ← `seeding`; `downloading` ← `downloading`, `stalled`, `checking`, `metadata`. "Ready to watch" ← `seeding`, `completed`. Animated status dot ← `downloading`, `metadata`, `checking`. i18n `states.*` keys = the 8 kinds with the Russian labels from Task 2 (English: Checking, Downloading, Stalled, Seeding, Paused, Completed, Error, Fetching metadata).
  - `etaSeconds: null` renders «—».
  - **Banner** (`engine-banner.tsx`) on the transfers page and Home when `engine.status` is not `ready`: «Торрент-движок недоступен. Пробуем перезапустить…» plus the error text in muted type. Astryx `Banner`/`Alert` (check `bunx astryx search alert`).
  - **Global limit control** in the transfers page header: live «↓ X/s ↑ Y/s» from `listUpdates` totals, and a popover with two number inputs in МБ/с (empty = «без лимита»), «Сохранить» → `engine.limits.set` (MB/s × 1 048 576).
  - **Downloads settings**: read-only root and BitTorrent port (from `settings.downloads.get`); editable preset list (name, relative path, kind select Фильмы/Сериалы/Другое; add/remove; at least one preset); limits (same inputs as the popover). The old qB URL/API key form is removed (the wizard in Task 12 reads the saved qB settings directly).
- [ ] **Step 1: Write the failing test** `transfer-status.test.ts`: each of the 8 kinds maps to the bucket above; `completed` and `seeding` are "ready".
- [ ] **Step 2: Run** `bun run --cwd apps/frontend test` — Expected: FAIL.
- [ ] **Step 3: Implement**, following the Astryx workflow (read props with `bunx astryx component <Name>` before using one).
- [ ] **Step 4: Verify:** `bun run --cwd apps/frontend test && bun check && bun run --cwd apps/frontend build && bunx astryx doctor --built apps/frontend/dist/client` — Expected: all pass. `grep -rn "qbittorent" apps/frontend/src` — Expected: no matches.
- [ ] **Step 5: Run the app** with rqbit (Task 7 Step 5 env) and check by hand: add a release from search, see it in the list, pause/resume/delete, limit popover saves and survives a backend restart, banner appears when rqbit is killed (`pkill rqbit`) and disappears after restart.
- [ ] **Step 6: Commit** `feat(torrents): run the transfers UI on the built-in engine`

---

### Task 10: Docker image, compose, release note

**Files:**

- Modify: `Dockerfile`, `docker/docker-compose.yml`, `.env.example` (if present), deploy docs that list env vars (find with `grep -rln "BYPARR_URL" docs README.md`)
- Create: `changes/unreleased/<YYYYMMDD-HHMMSS>-rqbit-engine.md`

**Interfaces:**

- Dockerfile: new stage `FROM alpine:3 AS rqbit` with `ARG RQBIT_VERSION=9.1.0` and `ARG RQBIT_SHA256=<value>`; `wget -O /rqbit https://github.com/ikatson/rqbit/releases/download/v${RQBIT_VERSION}/rqbit-linux-amd64 && echo "${RQBIT_SHA256}  /rqbit" | sha256sum -c - && chmod +x /rqbit`. Runtime: `COPY --from=rqbit /rqbit /usr/local/bin/rqbit`, `EXPOSE 6881/tcp 6881/udp`. Get the sha256 by downloading the asset once and running `shasum -a 256`; check the release page in case it publishes checksums. Add a `# renovate: datasource=github-releases depName=ikatson/rqbit` comment on the version ARG.
- Compose (`app` service): `ports: ["6881:6881/tcp", "6881:6881/udp"]`; volumes `${DOWNLOADS_HOST_DIR:-./downloads}:/downloads` and `rqbit-state:/data/rqbit`; env `DOWNLOADS_DIR=/downloads`.
- Release note (`type: feature`, Russian, user-facing): the torrent client is built in; qBittorrent is no longer needed after the migration in Settings → Загрузки; **compose change required**: publish 6881 TCP/UDP and mount the library root (the same host folder qB uses) at `/downloads`, plus the `rqbit-state` volume.
- Prod values (look up, don't guess): on `brofrong`, read qB's compose project in Arcane (see memory `prod-deploy-brofrong.md`) for the host path of the RAID library root and qB's in-container save paths. Record them in the PR description: `DOWNLOADS_HOST_DIR` = that host path, and the qB prefix → `/downloads/...` mappings the wizard will need. If there is no access to Arcane/the host, stop and ask the user for these two facts.

- [ ] **Step 1: Build** `docker build --platform linux/amd64 -t brotracker:rqbit .` — Expected: success; the sha256 check passes.
- [ ] **Step 2: Check the binary** `docker run --rm --platform linux/amd64 --entrypoint rqbit brotracker:rqbit --version` — Expected: `rqbit 9.1.0`.
- [ ] **Step 3: Run the compose stack locally** (`docker compose -f docker/docker-compose.yml up`) and open the transfers page — Expected: status `ready`; adding a magnet of a small legal torrent (e.g. a Debian netinst) starts downloading into `./downloads`.
- [ ] **Step 4: Commit** `build: bundle rqbit 9.1.0 in the image` (Dockerfile, compose, docs, release note)

---

### Task 11: qBittorrent migration backend

**Files:**

- Create: `apps/backend/src/qb-migration/plan-migration.ts`, `migration-runner.ts`, `qb-migration.router.ts`, `index.ts`
- Modify: `qb-migration/qb.client.ts` (from Task 8): add `getTorrentFiles(hash)` → `/api/v2/torrents/files?hash=` (index, priority), `exportTorrent(hash): Promise<Uint8Array>` → `/api/v2/torrents/export?hash=`; the app router (mount `qbMigration`); `settings/provider-config.ts` (`deleteQbittorrent()`)
- Test: `apps/backend/src/qb-migration/plan-migration.test.ts`, `apps/backend/src/qb-migration/migration-runner.test.ts`

**Interfaces:**

- Consumes: `Engine` (6) — `addTorrent` with `target: { outputFolder }`, `paused: true`, `topicId`, `addedAt`, `onlyFiles`; `torrentStats`, `resume`, `remove`; `extractTopicIdFromTags` (moved in Task 8); `DownloadsConfig` (4).
- Produces (`plan-migration.ts`):
  ```ts
  export type PathMapping = { from: string; to: string }; // qB path prefix → absolute path under DOWNLOADS_DIR
  export type QbItem = {
  	hash: string;
  	name: string;
  	savePath: string;
  	contentPath: string;
  	isMultiFile: boolean;
  	addedOn: number;
  	tags: string;
  	skippedFiles: number[];
  	fileCount: number;
  };
  export type PlannedItem = QbItem & {
  	topicId: string | null;
  	outputFolder: string | null;
  	checkPath: string | null;
  	status: "ready" | "no_mapping" | "already_in_engine";
  };
  export function defaultMappings(
  	qb: { filmsPath: string; seriesPath: string },
  	root: string,
  	cfg: DownloadsConfig,
  ): PathMapping[]; // filmsPath → films preset path, seriesPath → tv preset path
  export function mapPath(p: string, mappings: PathMapping[]): string | null; // longest matching prefix, compared by path segments, trailing "/" ignored
  export function planMigration(
  	items: QbItem[],
  	mappings: PathMapping[],
  	engineHashes: Set<string>,
  ): PlannedItem[];
  ```
  `outputFolder` = mapped `contentPath` for multi-file torrents, mapped `dirname(contentPath)` for single-file (rqbit writes `output_folder/<components>` without the torrent name; qB's `content_path` is the real root folder). `checkPath` = mapped `contentPath`. `onlyFiles` = all indices minus `skippedFiles` (qB priority 0); omitted when nothing is skipped.
- Produces (`migration-runner.ts`): `createMigrationRunner(deps: { qb: QbClient; engine: Engine; pathExists: (p: string) => Promise<boolean>; sleep; now })` with `run(items: PlannedItem[]): void` (one job at a time; a second `run` while running throws), `status(): MigrationStatus`, `removeFromQb(hashes: string[]): Promise<void>` (deletes keeping files).

  ```ts
  export type MigrationItemResult = {
  	hash: string;
  	name: string;
  	status:
  		| "pending"
  		| "running"
  		| "done"
  		| "partial"
  		| "missing"
  		| "failed"
  		| "skipped";
  	foundPercent: number | null;
  	error: string | null;
  };
  export type MigrationStatus = {
  	running: boolean;
  	items: MigrationItemResult[];
  };
  ```

  Per item, sequentially:
  1. skip `no_mapping` / `already_in_engine` → `skipped`;
  2. `pathExists(checkPath)` false → `missing` (**not added**);
  3. `exportTorrent`;
  4. `qb.pause(hash)`;
  5. `engine.addTorrent({ source: bytes, target: { outputFolder }, topicId, onlyFiles, paused: true, addedAt })`;
  6. poll `engine.torrentStats` every 2 s until state ≠ `initializing` (timeout 6 h);
  7. `progressBytes === totalBytes` → `engine.resume([hash])`, `done`; otherwise `partial` with `foundPercent = floor(progress/total·100)`, left paused.

  Any thrown error → `failed` with the message; the run continues with the next item.

- Produces (router `qbMigration`): `scan` (query → `{ configured: boolean; mappings: PathMapping[]; items: PlannedItem[] }`; `configured: false` when no qB settings), `plan({ mappings })` (re-plan with edited mappings), `run({ mappings, hashes })`, `status`, `removeFromQb({ hashes })`, `finish` (deletes the `qbittorrent` provider row). Scan maps qB `NotConfigured`/network errors to `BAD_GATEWAY` with the message.

- [ ] **Step 1: Write the failing tests**
  - `mapPath("/data/torrents/Films/X", [{ from: "/data/torrents", to: "/downloads" }, { from: "/data/torrents/Films", to: "/downloads/films" }]) === "/downloads/films/X"` (longest wins); `"/data/torrentsX/a"` does not match `/data/torrents` (segment compare); trailing slash on `from` is ignored; unmapped → `null`.
  - `planMigration`: multi-file → `outputFolder` = mapped contentPath; single-file → its dirname; tags `"brotracker:topic:12345"` → `topicId` = `formatTorrentId("rutracker","12345")`; hash already in the engine → `already_in_engine`; skipped file 1 of 3 → `onlyFiles [0, 2]`.
  - Runner, with a fake qb, engine and fs:
    - order for a found torrent is `exportTorrent → qb.pause → engine.addTorrent(paused) → … → engine.resume`, and the item is `done`;
    - `pathExists = false` → `missing`, and `engine.addTorrent` is never called;
    - 40 % found → `partial` with `foundPercent: 40`, no `resume`;
    - export throws → `failed`, the next item still runs;
    - a second `run` while one is running throws.
- [ ] **Step 2: Run** `bun test src/qb-migration` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test src && bun check` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(migration): import qBittorrent torrents into the engine`

---

### Task 12: Migration wizard UI

**Files:**

- Create: `apps/frontend/src/features/settings/qb-migration-wizard.tsx`
- Modify: `features/settings/downloads-settings.tsx` (show the wizard section while `qbMigration.scan` says `configured: true`), i18n `ru.json`/`en.json`; backend `settings.router.ts` (remove the leftover `providers.qbittorrent` routes and their `provider-config` getters/setters, except `loadQbittorrentConfig` and `deleteQbittorrent` used by `qb-migration`)

**Interfaces:**

- Consumes: tRPC `qbMigration.*` (11), `engine.resume/delete` (7).
- Copy and steps (section title «Перенос из qBittorrent»):
  1. «Найдено N торрентов в qBittorrent». Mapping table «Путь в qBittorrent → Папка в brotracker» (prefilled, editable, «＋ Добавить сопоставление»); the item list shows per-row plan status (`no_mapping` «нет сопоставления пути», `already_in_engine` «уже перенесён»). Checkboxes to include items (ready ones checked by default). Button «Перенести (N)».
  2. Progress list from `qbMigration.status` (poll every 2 s while `running`): «Проверка данных…», «Готово», «Найдено N %», «Данные не найдены», «Ошибка: …».
  3. Results: per `partial`/`missing` row, «Запустить» (`engine.resume`) and «Убрать» (`engine.delete` with `deleteFiles: false`). Then «Удалить из qBittorrent (файлы останутся)» → `removeFromQb` for `done` + `partial` items, after a confirm dialog. Then «Завершить перенос» → `finish`; the section disappears.
- [ ] **Step 1: Implement** the section with Astryx components (Table for the item list per the "dense data = rows" rule).
- [ ] **Step 2: Verify:** `bun check && bun run --cwd apps/frontend build && bunx astryx doctor --built apps/frontend/dist/client` — Expected: pass.
- [ ] **Step 3: Rehearse by hand** against a local qBittorrent in Docker (`linuxserver/qbittorrent`) sharing a folder with brotracker's `/downloads`: add one complete and one half-downloaded torrent in qB, plus one with a skipped file, and tag one with `brotracker:topic:<id>`. Run the wizard. Expected:
  - the complete one is seeding in rqbit and paused in qB;
  - the half one shows «Найдено ~50 %»;
  - the one with a skipped file has that file excluded;
  - the tagged one links to its title;
  - nothing gets re-downloaded (check disk activity and progress).
- [ ] **Step 4: Commit** `feat(settings): add the qBittorrent migration wizard`

---

### Task 13: Final sweep

- [ ] **Step 1:** `grep -rni "qbittor" apps/ --include=*.ts --include=*.tsx | grep -v qb-migration` — Expected: only `qbHash` / `qb_hash` / `qb:` link keys and the wizard's i18n.
- [ ] **Step 2:** Run the full CI set from the repo root: `bun lint && bun fmt --check && bun check && bun run test && bun run --cwd apps/frontend test` — Expected: all pass.
- [ ] **Step 3:** Update `CONTEXT.md` (engine / engine torrent / folder preset vocabulary) and `docs/adr/0001-module-boundaries.md` (module list: `engine` adapter, `qb-migration`), plus the project memory `rqbit-engine-migration.md` (status: implemented, prod mapping facts by name only).
- [ ] **Step 4:** Use superpowers:requesting-code-review for the whole branch, then superpowers:finishing-a-development-branch. The PR description spells out the compose change and the prod path mappings from Task 10.

---

## Self-review notes

- Spec coverage (phases 1–2):
  - engine module, supervisor, port, state enum: Tasks 1, 2, 5, 6, 7;
  - metadata table and counters: Task 3;
  - folders and presets: Task 4 (the subfolder template belongs to the phase-3 add dialog, so it is not here);
  - Docker/compose: Task 10;
  - rewire title/watch/home: Task 8;
  - live updates and the current page on rqbit: Tasks 7 and 9;
  - global limit in the header: Task 9;
  - qB code removal: Tasks 8 and 12;
  - migration wizard: Tasks 11 and 12;
  - storage on the same host folder: Task 10.
- Deviations from the spec, all driven by rqbit facts found in source:
  - "add paused" is add followed by an immediate pause, because the HTTP add has no `paused` field.
  - Migration checks that each folder exists before adding, so a wrong mapping can't trigger a full download.
  - Orphan rows are deleted conservatively, after several missed lists, so an rqbit restart can't wipe topic links.
  - There is no `tracker` column; the tracker is derived from `topic_id`.
- Answers to the spec's "left to builder" items:
  - Counters reset on restart, so they are accumulated (Task 3).
  - Stats come from `/stats` (Task 6).
  - `qb_hash` is not renamed.
  - The flag spelling gets one check against `rqbit --help` (Task 5).
