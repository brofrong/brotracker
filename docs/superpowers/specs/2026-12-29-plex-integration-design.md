# Plex integration

Date: 2026-12-29
Status: approved in chat (the user picked the approach and asked to build it right away)

## Intent

The user deletes what they have watched in Plex to free the disk (3.6 TB, about 340 GB free), and
wants the torrent gone too. Deleting right away is wrong: they often rewatch something, or the
family watches it later from another Plex profile. Every part is an option in Settings → Plex.

## What the user decided

- Watched things go **when the disk is short**, not on a plain timer: below 300 GB free, the ones
  nobody has opened for the longest time go first, never sooner than 14 days after the last view.
  Both numbers are settings.
- A view from any profile starts the term again. Started and unfinished things stay.
- Every item has "Keep". The list shows what goes next. Out of the box BroTracker only suggests;
  deleting by itself is switched on by the person.
- Everything deleted in Plex: the torrent goes and its series watch is switched off. One episode
  deleted: the rest stays, that episode is not downloaded again.
- Also: Plex watchlist → «Жду» (own account only), next season → «Жду», "Watch in Plex" button.
- Not now: "already in Plex" marks in search, holding a series update while someone watches.

## Approaches

Noticing a deletion:

1. **Look at the disk (chosen).** BroTracker and Plex share the folder. Works without Plex Pass,
   for deletions made while BroTracker was down, and for Jellyfin or a file manager too.
2. Plex notifications (websocket). Instant, but undocumented and lost during a restart.
3. Compare with the Plex library. Slower, and a library rescan looks like a deletion.

Cleaning up: by need (chosen), a plain timer, or by hand only.

## How deletions are followed

Checked against rqbit 9.1.0: a file deleted outside keeps its disk space while rqbit holds it open;
after a restart rqbit creates it again and downloads it; a deselected file comes back empty.

- `engine_torrent.seen_files` lists files once seen complete on disk. Only such a file can be
  "deleted"; a file that never finished is just missing.
- A file has to be absent in two checks a minute apart. Before rqbit starts, the list is compared
  with the disk, because rqbit would create the absent files again.
- Nothing is done when the torrent's folder looks unmounted (no non-empty folder below the
  downloads root) or when more than half of the torrents lost files at once.
- Partly deleted: the files are deselected and remembered in `gone_files`. Empty leftovers rqbit
  makes are removed. At night the torrent is added again, which closes the deleted files and
  frees their space (it re-checks the hashes, so not while people watch). A newer version of the
  torrent does not bring them back.

## Cleanup rules

The unit is a torrent: a film, a season, or a pack. It is offered when:

- it finished downloading and no series watch is tracking it;
- Plex knows its video files (up to 10% of the size may be extras Plex ignores);
- every one of them was watched by somebody.

It becomes ready at the latest of: last activity + N days; 30 days after the last view of a profile
that started it and has not finished. Pauses over 30 days are 5% of all pauses in the user's history.

## Watchlist and next season

- Titles already in the Plex watchlist when the option is switched on are not added: otherwise the
  whole backlog would start downloading at once. Each title is added once.
- The next season is added once one profile has watched every episode TMDB lists for a season, and
  only for views made after the option was switched on.

## Anti-goals

- Deleting anything because of a missing disk, an unreachable Plex or an unclear match.
- Touching files that do not belong to a torrent in BroTracker.
