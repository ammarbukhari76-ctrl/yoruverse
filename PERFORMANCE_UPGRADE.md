# YoruVerse Prism — Performance upgrade

Starting point: the previous Prism Viewer edition. The existing visual layout, animations, features, episode navigation, language selection and media provider configuration are retained. No new video providers, stream retrieval methods, or restriction workarounds are included.

## Optimizations

- Public HTML, CSS and JS are precompressed once per server startup using Brotli/gzip. Encodings are negotiated normally; ETags and conditional HTTP requests prevent retransmitting unchanged assets. Images/fonts retain a browser cache lifetime. Restart after changing a precompressed source file.
- Browser metadata requests are deduplicated, limited to three running and twelve queued, and cached within a bounded local budget. Search input is debounced and upstream rate-limit pauses are respected. Duplicate trailer gallery renders are avoided, and saved-title membership checks reuse parsed list data.
- Browser metadata now uses the same existing AniList query shapes through a same-origin `/api/catalogue` route. It accepts only the known public metadata operations, caps response size and concurrent outbound work, and combines identical in-flight requests. Public non-search metadata can be cached for up to 120 seconds, only if upstream cache restrictions permit. Searches are not retained by the server, and explicit upstream Retry-After is honored. No provider URLs, tokens, cookies, video segments or authentication responses are retained in this shared cache. It does not substitute an alternate upstream if rate-limited.
- Episode-list caching on the device stores bounded normalized episode identifiers and list labels only (up to 12 lists, ten minutes). The legacy raw listing cache is removed when opening the watch page; no video URL is persistently cached. Existing SUB/DUB resolution and failover logic stays in place.
- Offscreen loading-placeholder animations pause until visible; background-tab animation/clock work is reduced. Existing movement preferences remain available.
- API traffic admission limits bursts and simultaneous requests, returning a friendly retry message rather than indefinitely queueing. The static website remains available during API overload. Connections to the existing local companion service are reused and cancelled if visitors disconnect. No media proxy was added.
- Owner terminal logs summarize request counts, pressure, memory and cache effectiveness once per minute when requests change. No visitor identity, search text, or sensitive stream URLs are logged by the new performance code.
- Offline shell cache is bounded to known public routes/assets if an existing service worker is active; the cache version is updated. No new service worker registration is forced.

## Hosting and tuning

The defaults protect a small single-process Node host; they are NOT provider capacity claims. There is a 180 requests/minute per-client token rate, 45 burst tokens and a 48 active API request cap. The catalogue cache permits six distinct outbound requests at a time, stores at most 160 entries and 8 MiB, and respects upstream rate limiting. Responses may return HTTP 429 or 503 during peak load. Actual provider, host, bandwidth and authorization limits still apply.

The environment-variable options are documented in .env.example. Do not increase them merely to circumvent an upstream limit. For deployment behind a verified same-machine reverse proxy, configure the trusted proxy setting only after confirming it strips/replaces untrusted forwarded headers; otherwise leave it unset. Without correctly configured proxy trust, clients behind one proxy may share the same rate bucket. Set PORT as provided by your host. All added browser calls are same-origin relative paths. No extra npm dependencies were added.

## Verification

- JavaScript syntax validation passed.
- All 43 automated tests passed, including previous UI and mocked playback routing tests.
- An actual local Node server successfully returned 100 simultaneous homepage HTTP requests (215 ms in this run). This measures only local page requests, not complete browser page loads, connected viewers, internet throughput or live streaming.
- Twenty-five simultaneous identical metadata requests to the real local server used one simulated upstream fetch; one hundred identical calls to the catalogue cache unit also used one simulated upstream fetch. No external provider was called.
- On this project's homepage, the local HTML/CSS/JS bytes total 277,676 uncompressed and 78,153 when served with negotiated Brotli where applicable, about 72% smaller. This excludes images, videos, fonts and network overhead and is not a measured page-load speedup.
- Compression, 304/ETag/HEAD behavior, bounded caches, overload rejection, explicit rate-limit cooldown, server startup, protected paths and playback regression tests all passed.

No real browser/video-provider playback or hosted capacity test was run in this environment. CDN/provider failures, access restrictions, local internet speeds and hosting constraints can still cause buffering. DUB still requires the existing authorized catalogue or provider configuration.

## Windows startup

Close the previous YoruVerse terminal, extract the entire new ZIP into a new folder and double-click Start-YoruVerse.bat with Node.js/npm installed. Open http://localhost:8080 and hard-refresh (Ctrl+F5) if necessary. Keep the terminal open. Your existing browser watchlist and saved activity at the same localhost origin stay intact.
