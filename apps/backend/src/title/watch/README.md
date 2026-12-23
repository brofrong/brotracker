# title/watch

Watch pipeline for TV TitleWatches: sync from the engine, nightly WatchTasks, and
manual check-now. Composition lives in `index.ts`; core interface is
`createWatch` in `watch.ts`.

## Who calls what

| Caller                             | Entry                                               | Notes                                                                 |
| ---------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------- |
| App (`src/index.ts`)               | `nightlyWorker` (re-exported from `title/`)         | Hourly tick → sync → enqueue → drain                                  |
| Title router / `createTitleModule` | `watch.processTask`, store load/save, `enqueueTask` | `setWatch` / `checkNow` stay on Title; they enqueue + drain via Watch |
| Home                               | `getTitleWatchFeed` (re-exported from `title/`)     | Read-model of recent TitleWatchEvents                                 |
| Explicit / future UI               | `watch.syncFromEngine`                              | Not called from `Title.get` (the read path writes nothing)            |

## Internal flow

```
nightlyWorker.tick
  → watch.syncFromEngine      (sync-watches-from-engine)
  → watch.enqueueNightly      (enqueue-nightly-tasks)
  → watch.processTask*        (process-watch-task → check-topic-now)

Title.checkNow
  → watch.enqueueTask(manual)
  → watch.processTask         (same check path as nightly)
```

## Completion

`completion.ts` is the only place that decides a series is over, and it runs in
the nightly sync before tasks are queued. A tracking or paused series becomes
`completed` when all of this holds:

- TMDB status is `Ended` or `Canceled`, with no announced episode, and the
  schedule is less than a week old (`title-schedule.ts`);
- the attached pack was seen whole on disk (`pack-progress.ts`): episode files
  cover the season(s) by TMDB's count, or the tracker marker says "N из N" and
  that many episodes are really there;
- the person has not brought the series back (`keepWatching`).

No TMDB data means no decision. Rows completed before this rule existed
(`completedBy` is null) are judged once: an ongoing series goes back to
`tracking`, the rest stay completed. A film is completed by
`../waiting-search.ts` when its Transfer reaches 100%.

## Vocabulary

TitleWatch, WatchTask, Transfer — not “follow”.
