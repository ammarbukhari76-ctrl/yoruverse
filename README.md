# YoruVerse Prism — Final Upgrade

See [FINAL_UPGRADE.md](FINAL_UPGRADE.md) for the current features, test scope and Windows startup. The older notes below describe the previous versions.

# YoruVerse — Prism

See [Prism features and controls](PRISM_UI.md) for the frontend design and its validation.

YoruVerse is an anime discovery and playback interface with AniList metadata, Anivexa for SUB, and an anime-sdk adapter for authorized English DUB sources. See [DUB setup](DUB_PLAYBACK_DIAGNOSTICS.md) for source configuration and current limitations.

## Windows one-window startup

1. Install Node.js 24 (npm is included).
2. Extract the ZIP to a writable folder.
3. Double-click `Start-YoruVerse.bat`.
4. The launcher checks and installs only missing website dependencies before opening the homepage.
5. The browser opens as soon as the website starts listening. The API dependencies and readiness check run afterward in the same terminal. Episode controls may not be available until the API finishes starting.
6. On subsequent launches, installed dependencies are reused. npm prefers cached packages when a first-time or repair install is needed.

Keep the terminal open while using YoruVerse. Press Ctrl+C to stop both services.

- Website: http://localhost:8080
- Website health: http://localhost:8080/health
- API health: http://localhost:8080/api/health
- API upstream port: 4000

## Configuration

The website reads its public API paths from `assets/config.js`. `PORT`, `ANIVEXA_PORT`, `YORUVERSE_API_DIR`, `YORUVERSE_START_API`, and `YORUVERSE_NO_BROWSER` can be supplied as environment variables for advanced/manual launches. Do not place private API keys in frontend files.

## Troubleshooting

- **Node/npm missing:** install Node.js 24 and reopen the terminal.
- **First startup:** npm still needs to download missing website packages. The terminal logs elapsed installation time every 10 seconds. Reuse this extracted folder for later launches.
- **Dependency installation failed:** check connectivity and the .startup.log file, then retry.
- **API start script missing:** inspect the API package's `scripts.start`; the launcher intentionally does not guess an entry file.
- **Port in use:** stop the other process using port 8080 or 4000, then retry.
- **API health is unavailable:** check the API startup output in the same terminal. The website can still load, but episode endpoints may be unavailable.

## Episode loading and playback optimizations

- Requests the AniHQ and ReAnime episode catalogs first instead of waiting for every configured provider.
- Stores successful episode-list responses in the browser for 10 minutes.
- Enables Anivexa's built-in cache for repeat requests.
- Fetches metadata and episode data concurrently.
- Looks up alternative SUB sources from the existing provider list. SDK DUB lookups happen only when DUB is selected.
- Uses a 12-second client request timeout instead of waiting 30 seconds.

The under-five-second target is a performance goal, not a guarantee: first-time provider lookups, AniList, provider blocks, regional network latency, and stream hosts can still take longer or fail. The included package has not been live-tested against every upstream provider or stream.

## Streaming and data

AniList supplies catalogue metadata. SUB episode availability depends on Anivexa. DUB availability depends on an authorized catalogue or provider configured on the server. The adapter needs no AnimeDoc key; without a source, DUB is unavailable. The project does not guarantee that a particular episode source is online, compatible, or authorized. Use only sources you have permission to access. Playback features such as HLS, subtitles, and embedded players depend on the returned stream metadata and browser support.

## Validation notes

The included website JavaScript and server JavaScript are syntax-checkable with Node.js. Runtime API compatibility and actual stream playback require the upstream API to be downloaded and tested in the target environment.

## English DUB playback

See [DUB_PLAYBACK_DIAGNOSTICS.md](DUB_PLAYBACK_DIAGNOSTICS.md) for SDK provider configuration, source switching and validation notes.
