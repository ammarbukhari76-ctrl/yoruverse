# Prism Final — UI fixes
This build continues YoruVerse_Prism_Final. The original site's layout, existing metadata and playback provider integrations are preserved.

- **Related seasons:** Responsive card and poster widths now match. Season titles wrap fully so connected titles with similar names can be distinguished. The labels and metadata remain intact.
- **Search results:** Search-specific trailers appear in the first content section below the filters. Search results and the related panel appear underneath. Ordinary Discover browsing still hides search-only sections.
- **Related panel:** Recommendations occupy a height-limited, keyboard-focusable region with its own vertical scrolling. Short lists do not take unnecessary space.
- **Native player:** While playing, the custom controls, title overlay and cursor hide after 2.8 seconds without interaction. Mouse movement and a first touch restore them. Pointer-clicked button focus no longer blocks the inactivity timer, including after entering fullscreen. Paused, loading, buffering and error states remain accessible. A settings menu or active keyboard navigation keeps controls visible until the interaction ends.
- Cache shell version advanced to v3 to refresh the presentation assets.

## Windows
Stop the old instance, extract the full ZIP into a new folder and run Start-YoruVerse.bat. Open http://localhost:8080 and press Ctrl+F5 if the old interface is still cached.

## Verification
The browser checks use mock catalogue entries and an original generated test-pattern WebM; no external video provider or commercial episode is tested. Provider-controlled iframes have their own controls and are not affected by this custom-player UI fix.

**Results:** JavaScript syntax checks, 27 automated tests and desktop/mobile Chromium browser checks passed. Real browser fullscreen was entered and exited with the local test video. The idle bar, title and cursor disappeared after pointer-click focus, mouse movements restored them, touch woke the controls without pausing, and paused/settings/keyboard interactions remained accessible. Related card bounds and independent panel scrolling passed. The ZIP integrity was verified.
