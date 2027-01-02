# Original YoruVerse — enhanced

The layout is restored from the earlier **YoruVerse_Dub_HD_Failover_Corrected** project archive, not from the later Afterglow, Nova, or Eclipse redesigns. The original HTML and initial page renderers provide the baseline, while the later startup/server and playback code are retained.

## Preserved

- Horizontal navigation with original crescent logo, search box, site map, and My List.
- Centered full-width featured carousel with arrows and dot selector.
- Original genre strip, trailer gallery, On Air Now, Trending Tonight, All-Time Top Rated, Feature Films, and catalogue link, in their original order.
- Original discovery grid and filters, detail hero with poster and synopsis, two-column watch page, episode guide, saved list, history, schedule, profile, community and information pages.
- Existing browser storage keys, existing API routes, current SUB and DUB adapter and episode/player logic, startup launcher and package files. The playback code is unchanged.

## Improvements

- Original violet, teal and amber accents refined with dark glass surfaces, balanced gradients, local variable fonts and brighter typography.
- Crossfade and bounded pointer parallax for the hero, manual pause and accessible carousel state, independent home shelf loading, fallback artwork and a truthful unavailable state.
- Pointer-driven 3D tilt and lighting on posters, staggered viewport reveals, image fade-in, native same-origin page transitions where available, press ripples and shared transition timings.
- Motion settings: Full, Subtle, Off; preferences persist locally, the OS reduced-motion preference overrides automatic motion, and manual carousel controls remain usable.
- A sticky original top bar, improved menu keyboard behavior and stale search result handling, synchronized rail controls, and cleaner card/section focus styles.
- Mobile retains the original compact top navigation and horizontal shelves. No sidebar or alternative home layout was introduced.

## Launch

Stop your existing YoruVerse terminal (Ctrl+C); extract into a new folder and double-click Start-YoruVerse.bat. Use Node.js 24 with npm installed. Open http://localhost:8080 if the browser doesn't open automatically. The first startup may install missing dependencies; keep the terminal open. Same origin/browser preserves local watchlist and history.

## Validation

JavaScript syntax and 19 automated tests passed; Chromium tests used local mock data to exercise the original layout and ordering, carousel, 3D card tilt, discovery search, title details, favorites, secondary pages, SUB/DUB episode UI, mobile sizes and reduced motion. No actual provider streams were fetched. Windows startup and live provider playback require testing in the user's environment; DUB is not fixed by this presentation upgrade.
