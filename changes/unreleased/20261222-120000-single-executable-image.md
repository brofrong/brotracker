---
type: feature
---

The Docker image no longer contains Bun, `node_modules` or a shell: the app is a single executable compiled with Bun 1.5, with the torrent engine next to it. Settings, volumes and ports stay the same, but `docker exec` no longer gives you a shell in the app container.
