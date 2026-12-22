---
type: breaking
---

Docker compose change required: publish `RQBIT_LISTEN_PORT` (default 6881, TCP+UDP; use a free port like 6882 if qBittorrent still runs on the same host), mount your library root at `/downloads`, and add the `rqbit-state` volume. Then set the folder presets in Settings → Downloads to the subfolders your media server already reads (defaults are `films`/`series`).
