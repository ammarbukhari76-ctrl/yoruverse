# English DUB — anime-sdk adapter

This release replaces AnimeDoc in the website with a DUB-only adapter using
anime-sdk 1.1.0. SUB still uses the existing Anivexa route and configuration.

**Important:** anime-sdk is a library, not a licensed anime catalogue. This
release does not bundle a third-party scraper as a video source, and does not
contain any episode media. Without configuring an authorized source, DUB will
show "No authorized English DUB source is configured." The SDK itself needs no
AnimeDoc subscription or key; any external authorized service can have its own
limits and requirements.

## Startup

Extract the entire ZIP into a new folder and open Start-YoruVerse.bat.
Dependencies install automatically. No AnimeDoc prompt or second batch file
is needed. Leave the server terminal open.

## Providing authorized DUB sources

For a catalogue of videos you own or have permission to stream, copy
`dub-catalog.example.json` to `dub-catalog.json` in the project root. The file
is server-side only and is not served publicly. Populate it with exact AniList
ID mappings, episode numbers and authorized direct HTTPS streams. Example
schema (illustrative placeholder URLs only; these do not host videos):

```json
{
  "titles": [
    {
      "animeId": 123,
      "title": "Example owned animation",
      "year": 2026,
      "authorized": true,
      "episodes": [{
        "number": 1,
        "title": "Episode 1",
        "audio": "dub",
        "streams": [{
          "sourceUrl": "https://media.example.invalid/owned-video.m3u8",
          "isHLS": true,
          "quality": "720p",
          "language": "dub"
        }]
      }]
    }
  ]
}
```

Alternatively a trusted local provider module can be configured with the
server environment variable `DUB_PROVIDER_MODULE`. Its factory receives the
installed anime-sdk package and returns a provider implementing the SDK
`search`, `fetchContentUnits` and `resolveStream` methods; exact
`lookupByMapping` support is preferred. The adapter uses only explicit DUB
language metadata and requests exact episodes. Use your own or licensed
provider, not a source you lack permission to stream.

Providers requiring special access headers or an official embedded player
are not proxied or bypassed by this adapter. It accepts only compatible
direct HTTPS HLS/MP4 sources. Their host must permit normal browser playback.

## Behavior and limitations

- DUB is fetched separately, only when needed. SUB does not query this adapter.
- Exact AniList mapping or unambiguous title/year matching.
- DUB episode lists cached for ten minutes; video URLs are resolved afresh.
- Concurrent identical requests are combined; provider calls are bounded.
- Up to two distinct sources, sorted by resolution. HD-1/HD-2 appear below
  the video only when corresponding sources are available.
- On fatal error, the player tries the other source at most once in a round.
  Manual retry or Refresh DUB links starts a new round. The active status is
  confirmed only by the video's playing event; validity cannot be inferred
  from a returned URL.
- No AnimeDoc API key is used. The previous key is not included in this ZIP.

## Validation

Run `npm run check` and `npm test` after installing the root dependencies.
Tests exercise the actual SDK's BaseProvider with an isolated synthetic
catalogue, DUB-only routing, exact episode IDs, metadata caching, rejected
SUB fallback, two-source failover and safe errors. Mock player tests do not
establish real provider availability or real browser playback. The archived
project has not been tested against copyrighted episode streams.
