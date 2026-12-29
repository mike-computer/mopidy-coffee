# Proposal

## Why

Search is the main reason this project exists: the old client was slow, blocked everybody and could not be cancelled. This change builds the server side.

## What Changes

- `POST <path>/api/search`: one request asks every source for tracks, artists and albums. The answer is a stream with one message per source as it finishes, and a status for each.
- `POST <path>/api/open`: the songs and albums of an artist, or the songs of an album, in the same stream format.
- A queue per backend that holds waiting searches in the extension, where they can still be dropped. Sessions take turns, a session's newer search replaces its older one, and identical searches share one call. Waiting searches give way to playback.
- Results in one shape and one order whatever the backend returns: artists and albums derived from tracks, accents and case ignored, duplicates merged.
- Pasted links and URIs are looked up only in the source that owns them.
- Answers are kept for 5 minutes. Failures and empty answers are not.

## Capabilities

### New Capabilities

- `search-engine`: searching, opening artists and albums, and looking up links across all sources, without delaying anyone who does not wait for them.

### Modified Capabilities

- `mopidy-bridge`: a call may wait for an actor without a timeout if its caller enforces a limit of its own.

The rules of `api-requests` apply unchanged.

## Out of scope

- The search popup, its state, filters, recent searches, and marking songs that are in the queue: `add-search-ui`. This change has no UI.
- Cover images: `add-templates`. The design only says how they will share a backend with search.
- Adding songs or albums to the queue: `add-queue`.
- Pages for artists and albums, browsing folders, stored playlists: `add-library-pages`, `add-playlists`.
- Paging through results.
- Web links to hosts other than YouTube and Spotify, and YouTube's `/@name` links, which contain no channel ID. URIs and direct stream addresses work.

## Impact

- **Builds on** the merged foundation: `ActorLane`, `ApiHandler`, `EventsHandler`, `state.py`, and the test helpers `tests/fakes.py` and `tests/mopidy_http.py`.
- **Python**: new modules `sources.py`, `results.py`, `search.py`, `links.py` and `search_api.py`; additions to `bridge.py`; small refactorings in `api.py` and `state.py`; two routes in `web.py`.
- **Dev Mopidy**: gets mopidy-local 4.0.1 with the test tones, because a source that returns only tracks needs a real example.
- **Existing APIs used** (versions from `uv.lock`):
  - Mopidy 4.0.5: `mopidy.backend` (`Backend`, `BackendProxy.ping`, `LibraryProvider.search`, `browse`, `lookup_many`, `get_distinct`), `mopidy.models` (`SearchResult`, `Track`, `Artist`, `Album`, `Ref`)
  - Pykka 4.6.0: `ActorRegistry.get_by_class`, `Future.map`, `Future.join`, `pykka.messages.ProxyGetAttr` (all public)
  - Tornado 6.6.2: `RequestHandler`
- **New dependency** (Python): `cachetools` 8.0.5 (MIT, no dependencies of its own), declared as `>= 5.3.3` like mopidy-youtube does.
