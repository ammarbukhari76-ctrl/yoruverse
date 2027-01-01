# YoruVerse Prism — Final Upgrade
This release updates the existing original-style Prism project, not a new layout.

## Homepage
- On a first visit, the featured area shows **Tuning in…**, a real loading state, with hidden carousel controls until metadata is available.
- A bounded 18-response catalogue cache returns fresh metadata for up to 5 minutes without another request and can reuse up to 24 hours of cached data if the network cannot respond. Stale homepage data can render immediately and refresh in the background. Metadata requests time out after 10 seconds and identical concurrent requests share a single promise.
- The moonlit YoruVerse artwork from the screenshot is the original bundled clean wallpaper, used across the full homepage. Slow mist, light, and drift effects pause while the page is hidden, and respect the motion preference.
- Settings also includes a manual metadata-cache clear action that preserves saved lists and history.
- The last panel ranks 12 titles using AniList popularity. Existing homepage shelves, carousel, watchlist, Discovery Orbit, and navigation remain in their original order.

## Search and details
- Search defaults to best match. A related-anime sidebar uses the first matching result's AniList relationships and recommendations; the displayed title identifies the anchor. On mobile it stacks beneath the results. A trailer shortcut jumps to the search-specific trailer shelf.
- Homepage and search trailer links open the relevant detail page at the official trailer section. This defers the YouTube iframe until the viewer presses Play; the external official trailer link remains available. Missing trailers are labelled as such.
- The missing-related-seasons bug was caused by filtering on a field the old GraphQL query did not request. The query now includes media type and adult classification. The detail page displays direct linked anime with relationship labels (prequel, sequel, side story, and others), and excludes manga and adult entries. It does not invent seasons or promise a complete franchise graph when metadata is absent.
- Corrected seasonal calendar month boundaries and added retry controls. Anime details and posters use existing metadata, not generated title matches.

## Player
- The player now shows clear preparing, buffering, paused, ready, and unavailable states; a stream is only confirmed when the video actually emits a playing event.
- Source resolution and provider integrations remain the same. HD selectors stay outside the player. No new playback providers, API routes, credentials, authentication workarounds, or changes to stream extraction have been introduced.
- The controls include accessible play/pause, seek, volume, episode, theatre, fullscreen, speed, captions/audio/quality settings where available. Keyboard shortcuts while the video region is focused: Space/K play/pause, left/right seek 10 seconds, up/down volume, M mute, F fullscreen. Volume, mute, and speed preferences are saved locally.
- Native direct video is supported by the existing player. For provider-controlled iframes, the website cannot confirm playback or control their internal UI; availability still depends on the provider. Browser autoplay restrictions are respected; an autoplay preference is available in Settings and used by the player.
- Reused HLS library loading, source attempt cleanup, track refresh, and bounded buffering state. No permanent spinner is treated as confirmed streaming.

## Start on Windows
Stop the previous YoruVerse server, extract the complete archive into a separate folder, then double-click Start-YoruVerse.bat. Node.js 24 is recommended. Visit http://localhost:8080 if it does not open. Missing dependencies may install on first startup. Refresh (Ctrl+F5) if the older interface is cached.

## Test scope
Run `npm run check` and `npm test` from the extracted project. Desktop/mobile browser tests use mocked catalogue responses, official trailer placeholder iframes, and an original locally generated silent test-pattern WebM for actual video playback. No commercial anime episode or remote provider was tested. Live metadata/provider services and Windows launcher operation need verification on the target computer.

### Completed verification

- JavaScript syntax validation and 25 automated tests passed.
- Chromium browser checks: first-visit loading; warm-cache navigation; popularity list; trailer hash navigation and related anime; searching, pagination and trailer shelf; local WebM playback, pause, rate setting, theatre and keyboard controls; mocked SUB/DUB and HD switching; mobile layout and center play button; reduced motion; failed catalogue response and retry. Settings autoplay toggle and cache clear passed. Remaining pages opened without uncaught browser errors.
