# YoruVerse — Viewer presentation update

Based on the existing Prism Full Bleed project. The existing page design, artwork, animations, browsing, saved list, episode navigation, SUB/DUB selection, HD options, media integrations and startup workflow are retained.

## Changes
- Removed developer-oriented wording and service names from the site's own footer, homepage, release schedule, detail pages, local profile, settings, privacy and terms, and watch interface.
- Replaced technical playback and catalogue failures with helpful viewer-facing messages; playback retries, selected language, and HD switching are unchanged.
- The web server's health and connection-error responses no longer include local service names, addresses or setup instructions. DUB error responses preserve HTTP status and expired-list retry behavior.
- The service-worker cache version is updated so existing installations fetch the revised copy.
- Public file access remains restricted to the site's pages and assets. Operator files remain in this download, not publicly served.

## Start on Windows
1. Close the old YoruVerse terminal (Ctrl+C).
2. Extract the entire ZIP into a new folder.
3. Open the extracted YoruVerse folder and double-click Start-YoruVerse.bat. Node.js and npm must already be installed. A first-time installation can still take time.
4. Open http://localhost:8080, then press Ctrl+F5 if your browser still shows older text.
5. Keep your private, authorized media-service configuration server-side. Do not share secrets or place them in the public assets directory.

## Verification
JavaScript syntax checks and 35 automated tests passed. Tests include static page copy, dynamic error wording, application startup, restricted public file access, and simulated SUB/DUB HD failover and manual switching. A full browser run could not start because the runtime's Chromium executable is missing. No live anime playback was tested.

## Scope
This update makes the site's own visitor interface free of implementation-specific text. It is not a way to hide client-side requests, browser source code, network destinations, or third-party content/branding. Accurate privacy and content-rights disclosures remain. Required attribution, third-party usage restrictions and authorization requirements still apply. The configuration file example, developer documentation and licenses remain in the project for the operator.
