# YoruVerse — Vercel deployment

This package keeps the Prism Turbo design and Windows startup files. It adds a Vercel Services configuration for the public Express website. Hosted streaming is not preconfigured: only use a media backend you are authorized to distribute content through. The bundled local companion service is not deployed to Vercel.

## GitHub and Vercel
1. Extract the archive and copy the contents of its YoruVerse directory into your existing repository root (the directory with package.json). Keep the existing .git directory.
2. Commit the new and changed files using GitHub Desktop or Git. Never commit .env, private catalogs, tokens, node_modules or logs. If a secret was previously shared or committed, revoke and rotate it.
3. Push to main.
4. Return to the Vercel import screen and refresh after the commit is on GitHub.
5. Keep root directory ./ and the Services preset. The new vercel.json declares the public app service at /, using framework express, server.js, and npm run build:vercel. No second service is declared.
6. In Environment Variables set YORUVERSE_HOSTED to 1. Do not set PORT or a localhost backend address.
7. Deploy, and open the deployment URL. Check /health (should return {"ok":true}), then the home, discovery, detail and other pages.

## Hosted media
The existing website UI and its episode/quality controls are preserved. In cloud mode there is no background process or local media proxy. /api/health returns 503 when no authorized media backend is configured, and the episode interface shows an unavailable message. A compatible operator-authorized HTTPS backend can be configured later through the server-side YORUVERSE_AUTHORIZED_API_URL environment variable. The bundled local companion is not a supported hosted service. No video segments are relayed through the Vercel app.

## Local development
The original Windows Start-YoruVerse.bat remains available for local development. Do not set YORUVERSE_HOSTED for the Windows launcher. Running npm run build:vercel refreshes the generated public directory before deployment.

## Tests
Run npm run build:vercel, npm run check and npm test. Hosted-server and authorized backend tests use local HTTP and mock JSON. No live Vercel deployment or real provider playback was tested.
