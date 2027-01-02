# YoruVerse — Prism Cinema: full-bleed artwork correction

This release continues the previous Prism Cinema build, with the requested background correction limited to the homepage hero and anime detail artwork.

- Removed the additional Latest releases row. The original discovery strip, trailers, airing, trending, top-rated, films and popular sections return to their earlier order.
- Kept the left-hand title, details and action buttons, and the synchronized rotating poster cards on the right.
- The hero's latest-airing selection now requires a known valid release date within the last 180 days and excludes future and finished entries. If the recent catalogue is unavailable or empty, the existing trending catalogue supplies featured anime instead. Old undated entries are no longer mistaken for new releases.
- The hero first uses the selected title's own banner, then its own portrait cover if a banner is missing or fails. All successfully loaded title images now cover the entire hero and the detail backgrounds, without fitted-width limits, feathered edges, or empty side panels. Aspect ratio is preserved through cropping. Portrait covers and small images may be enlarged and cropped; actual image resolution is still limited by the original artwork.
- When opening a title through a card or featured hero, the tab remembers its selected artwork by the exact anime ID. The detail page retains that cover and background even if a fresh metadata response contains different artwork. Direct detail links use the returned title's own images. Both its header and the full detail-page background use the same selected artwork, with readable dark overlays.
- The original homepage wallpaper remains behind the site's sections and is used in the hero only while loading or when no artwork can be loaded. Native resolution still depends on the artwork returned by AniList.
- Existing playback APIs and server code, the search layout, related seasons, player controls, favourites and history are unchanged. The offline shell cache version advances to v6.

## Launch on Windows
Close the old YoruVerse server window. Extract the entire ZIP, open the extracted project folder, and double-click Start-YoruVerse.bat. Open http://localhost:8080 and press Ctrl+F5 if the old interface is cached. Node.js must remain installed.

## Verification
JavaScript syntax checks and automated tests are included. The browser checks use local mock metadata and synthetic original test artwork, including high-resolution banners, missing/broken banners, a portrait-only title, and a deliberately changed artwork response on the details page. No actual anime streams or external media providers are tested.

Changed files in this update: assets/app.js, assets/artwork.css, sw.js, tests/cinema-home.test.cjs, tests/prism-layout.test.cjs, and this note. All other project files remain unchanged.

Full-bleed verification: all 32 automated tests pass. Chromium checks use test images to confirm that the background image element matches all four host bounds, uses cover fitting, and has no edge mask for native landscape art and small portrait art, including the 1365 × 599 desktop viewport. The same fitting also applies to the detail header and fixed detail background. Live source resolution and provider playback are not tested.
