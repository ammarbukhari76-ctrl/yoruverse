# Original Prism release notes (historical)

See `FINAL_UPGRADE.md` for the current release, which adds playback presentation, cache, metadata, and navigation fixes. The following describes the previous Prism release.

# YoruVerse Prism

Prism takes the original site's horizontal navigation, full-width centered hero, genre shortcuts, trailer gallery and four catalogue shelves to a more refined and interactive version. It builds directly on Original Enhanced, rather than replacing the layout with a sidebar or a different homepage.

## How to use the new features

- **Featured reel:** select any thumbnail; the scene crossfades and its cover colour subtly affects the atmosphere. Previous/Next remain available on desktop. A progress bar and pause button show carousel state. Autoplay pauses while the hero is hovered/focused and when the page is hidden; Subtle/Off disables autoplay.
- **Discovery Orbit:** open the button beside the homepage genre strip, choose a genre, and select one of six posters around the interactive orbit. The detail panel updates with real catalogue metadata. New picks takes the next six from the same successful request. The orbit does not play media or invent titles.
- **Quick preview and saves:** on each poster, the bookmark adds/removes a title and the lens opens a native dialog with the existing anime metadata. Quick preview has Watch, Full details, and My List controls. On hover/focus or touch-sized screens, the lens is accessible.
- **Command search:** Ctrl+K (or Cmd+K) opens a search and page-navigation dialog. It displays pages, saved/recent titles and catalogue search results. Arrow keys and Enter operate selection; Escape closes. The original navigation search remains.
- **Discover:** new genre/status filters, a comfortable or compact persistent grid, and explicit pagination with retry. Data remains the existing metadata API.
- **My List:** filter your local collection and sort by saved order, title or score. Save controls share the existing local list keys and update their state.
- **Cinema lighting:** optional decorative lighting behind the existing player column. It does not alter the video player, media source, network requests, language selection or playback.
- **Appearance:** full, subtle and off motion preferences remain available in Settings. The operating-system reduced-motion preference is respected. All 15 pages share the same styling and locally bundled fonts.

## Scope

The original layout order, original shared navigation, original logo and brand colours remain. The new visual design uses original existing YoruVerse fallback artwork and the catalogue's own poster and banner fields. The tested local mock catalogue uses original illustrative assets, not protected episode streams. The site does not promise that a particular commercial anime title or provider is available.

The backend files, launcher, SUB/DUB adapter, episode selection and existing stream playback code were verified byte-for-byte against Original Enhanced. New features use the existing catalogue metadata requests, with requests on explicit search, orbit genre selection and pagination. They do not change the playback APIs or fix remote DUB connection problems. No credentials or private environment files are included.

## Start on Windows

1. Stop the running YoruVerse server with Ctrl+C.
2. Extract this ZIP in a separate directory. Install Node.js 24 if needed.
3. Double-click Start-YoruVerse.bat. The first run may install missing dependencies.
4. Open http://localhost:8080 if the browser does not open automatically. Keep the launcher terminal open.

The original project is untouched. The same localhost origin and browser retain saved lists and history. The service worker cache version has been bumped; after replacing a running older version, reload if necessary.

## Testing

JavaScript syntax, original page order, the existing playback/startup tests and additional presentation invariants are included. Desktop/mobile Chromium smoke testing uses mocked catalogue and episode responses, not live media. A test of real Windows startup and real provider availability is still needed on the target computer. Effects and animation performance depend on browser and hardware; use Subtle or Off if necessary.
