# Design

## Context

Everything below was tried in a throwaway prototype: on fakes, on the dev Mopidy 4.0.5 with YouTube and local music, and in Chromium. Keep it to normal use. What is left out is under "Later"; do not add it.

| Fact | Evidence |
| --- | --- |
| `LibraryProvider.get_images(uris)` returns `dict[Uri, list[Image]]`; an address without images may be missing. The default is `{}`. `Image` has `uri`, `width`, `height`; the last two are often `None` | Mopidy 4.0.5 source |
| YouTube 4.0.4: 1 to 8 ms for songs, 0.3 s for a playlist it has not seen. Nothing for channels. One image per song: mostly `hq720.jpg`, reported as 720 x 404, really 1280 x 720 and 60 to 270 KB. About one in eight is `hqdefault.jpg`, reported as 480 x 270, really 480 x 360, often with black bars above and below | calls, 90 songs |
| Local 4.0.1: 2 to 7 ms, addresses such as `/local/<hash>-1280x720.jpeg`. Nothing for artists | calls |
| Spotify 5.0.1: three sizes, also for artists. Up to 10 songs cost one web request, which may take 10 s when Spotify is down | source only, not tried |
| `mopidy-file` and streams have no images | source |

## 1. Finding covers: `POST <path>/api/covers`

`{"uris": ["youtube:video:1", ...]}` is answered with `{"covers": {"youtube:video:1": "<id>", "file:///a.ogg": null}}`. An address that is left out takes longer; the page asks again. It shares the checks of `api-requests` (403, 413, 415); an invalid list is 400 `invalid_request`. There is no other failure: a source that fails gives null.

**`Source.ask(key, send, *, background=False)`** gets a second `OrderedDict`, `_background`. `_work` runs while either has calls and takes from `_background` only when `_waiting` is empty. A background answer is not cached there (it would push out search results), and `MAX_WAITING` does not count it: a page has one request at a time, and an address is asked for once at a time. Add `"get_images"` to `METHODS` in `bridge.py`, so that `source.can("get_images")` works.

**`covers.py`** has the class `Covers(sources, make_client)`, one for all pages:

| Field | Kind | Holds |
| --- | --- | --- |
| `_found` | `TTLCache(10_000, 600)` | song -> address of its image, or `None` |
| `_asking` | dict | song -> the task that asks its source |
| `_addresses` | `LRUCache(10_000)` | ID -> address of the image |
| `_broken` | `TTLCache(10_000, 600)` | IDs that could not be loaded |
| `_loaded` | `LRUCache(32 MB, getsizeof=len(data))` | ID -> type and bytes |
| `_loading` | dict | ID -> the task that downloads it |
| `_slots` | `asyncio.Semaphore(12)` | downloads that may run at once |
| `_client` | `httpx.AsyncClient` or `None` | made by the first download |

```python
async def find(self, uris: list[str]) -> dict[str, str | None]:
    ids: dict[str, str | None] = {}
    batches: dict[str, tuple[Source, list[str]]] = {}
    waiting: set[asyncio.Task[None]] = set()
    sources = await self._sources.ready()
    for uri in dict.fromkeys(uris):
        if uri in self._found:
            continue
        if uri in self._asking:
            waiting.add(self._asking[uri])
            continue
        owner = find_owner(sources, uri)
        if owner and owner.can("get_images"):
            batches.setdefault(owner.id, (owner, []))[1].append(uri)
        else:
            ids[uri] = None
    for owner, batch in batches.values():
        task = asyncio.create_task(self._ask(owner, tuple(batch)))
        waiting.add(task)
        self._asking.update(dict.fromkeys(batch, task))
    if waiting:
        # Not cancelled afterwards: a slow answer is there for the next request.
        await asyncio.wait(waiting, timeout=FIND_LIMIT)  # 2 s
    for uri in uris:
        if uri in self._found:
            address = self._found[uri]
            ids[uri] = self._register(address) if address else None
    return ids
```

- `_ask` calls `source.ask(("images", uris), ..., background=True)`, stores one entry in `_found` for **every** address of the batch, `None` after an error (logged at debug), and removes them from `_asking` in `finally`.
- `choose(images)`: only addresses that begin with `/`, `http://` or `https://`. Of those at least 300 px wide the smallest, else the widest; an unknown width counts as 0. The largest place is 180 px at two dots per px.
- `_register(address)`: the ID is `sha256(address).hexdigest()[:32]`. It returns `None` for an ID in `_broken`, and else notes the address. It starts the download of a remote image early, because the page asks for it next, but only while `len(_loading) < EARLY` (10): someone who scrolls fast asks for hundreds of covers and looks at few. The others start when a page loads them.
- An address that no source owns, or whose source has no images, gives null.

*Alternatives:* one `GET api/cover?uri=` per song: no batches, and a busy source would hold the page's only cover connection. Addresses in the queue's JSON: covers for 1,000 songs that nobody looks at.

## 2. Delivering covers: `GET <path>/api/cover/<id>`

The route takes `[0-9a-f]{32}`.

| Case | Answer |
| --- | --- |
| The address begins with `/` | 302 to `"../" * (base.count("/") + 2) + address.lstrip("/")`. Relative, for proxies that add a prefix |
| A remote image | 200 with the type found, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` |
| Unknown ID, or the image could not be loaded | 404 `not_found`. Not 502, which Tornado logs as an error, once per broken cover |

The first two get `Cache-Control: private, max-age=86400`, errors keep `no-store`.

**Download.** `make_routes` passes `make_client`, a `partial` of `httpx.AsyncClient` with `timeout=None`, `proxy=format_proxy(config["proxy"])`, and the headers `Accept-Encoding: identity` and `User-Agent: format_user_agent("Mopidy-Coffee/<version>")` (both functions from `mopidy.httpclient`). It is called by the first download, not in `make_routes`: httpx raises for a proxy it cannot use, such as `socks4`, and that would take the whole page away. The tests' config in `mopidy_http.py` needs `"proxy": {}`.

```python
async def load(self, id: str) -> Loaded | None:
    if loaded := self._loaded.get(id):
        return loaded
    address = self._addresses.get(id)
    if not address or id in self._broken:
        return None
    # Shielded: a page that leaves does not cancel it for the others.
    return await asyncio.shield(self._start(id, address))

def _start(self, id: str, address: str) -> asyncio.Task[Loaded | None]:
    if id not in self._loading:
        self._loading[id] = asyncio.create_task(self._load(id, address))
    return self._loading[id]

async def _load(self, id: str, address: str) -> Loaded | None:
    try:
        # In this order: waiting for a slot must not use up the time.
        async with self._slots, asyncio.timeout(LOAD_LIMIT):  # 10 s
            data = await self._download(address)
        type = find_type(data)
        if not type:
            raise ValueError("not an image of a known type")
    except Exception as error:  # httpx.InvalidURL is not an HTTPError.
        logger.debug("Could not load the cover %s: %r", address, error)
        self._broken[id] = None
        return None
    finally:
        del self._loading[id]
    self._loaded[id] = loaded = Loaded(type, data)
    return loaded

async def _download(self, address: str) -> bytes:
    if not self._client:
        self._client = self._make_client()
    request = self._client.build_request("GET", address)
    for _ in range(4):  # The address and 3 redirects.
        # Not `follow_redirects`: httpx would read and unpack the body of each.
        response = await self._client.send(request, stream=True)
        try:
            if not response.next_request:
                response.raise_for_status()
                data = bytearray()
                # Raw: a small compressed answer could unpack to gigabytes.
                async for part in response.aiter_raw():
                    data += part
                    if len(data) > MAX_BYTES:  # 5 MB
                        raise ValueError("too large")
                return bytes(data)
        finally:
            await response.aclose()
        request = response.next_request
    raise ValueError("too many redirects")
```

A redirect with 1 MB of gzip that unpacks to 1 GB took the process to 2 GB with `follow_redirects`; with this loop it stayed at 34 MB, also for a redirect whose body never ends.

There are two more slots than early downloads, so that a cover on the screen need not wait for those that nobody looks at any more. Tried with 670 addresses asked for in 2 s and then 10 on the screen:

| Slots, early | Early ones hang | Every image takes 0.6 s: first on the screen | 30 covers of 0.6 s without scrolling |
| --- | --- | --- | --- |
| 8, 10 | the first waits 7.9 s | 1.0 s | 3.8 s |
| 8, 6 | no wait | 0.6 s | 9.2 s |
| **12, 10** | no wait | 0.6 s | 1.9 s |

None of the images that answered was marked as broken. Types by first bytes: `ff d8 ff`; `89 PNG 0d 0a 1a 0a`; `GIF8`; `WEBP` at 8; `ftypavif` at 4.

**Security.** A page names music and IDs, never the address of an image: the web address of one belongs to no source with images and gives null. The image address comes from an installed backend. Where a backend takes it from a page or feed on the web, someone could still choose it. That is accepted: `api/open` already lets a backend open any address, and Mopidy plays any that is added to the queue. From here only files that begin like an image come back. For the same reason private network addresses are allowed, because media servers live there. SVG is refused, because it can run scripts when opened.

*Alternatives:* `requests` needs threads. Tornado's client knows no proxy. Pillow, to shrink images on the server, would be a new compiled dependency on small devices; the page does it.

**Waiting.** Mopidy is waited for only in the source's own lane, as for searches, so neither the IOLoop nor core waits. A source that is answering for covers finishes that call first: a few ms, or one web request. Downloads are asynchronous and touch no Mopidy actor. Making the client holds the IOLoop once, for 7 to 15 ms here.

## 3. Loading in the page: `core/covers.ts`

A browser opens six connections: the push stream takes one, search at most three, covers one. A command with a hanging search and a hanging cover took 3 ms.

- `covers`: a zustand store `Record<uri, Cover | null>`, `null` for none. `useCover(uri)` returns `{ref, cover}`; one `IntersectionObserver` for all covers counts in `shown: Map<uri, number>` how often an address is in sight. Rows that `content-visibility` skips, and drawings that a look hides, are not in sight. An address that is empty or longer than 2000 characters is never wanted, neither in sight nor in `first`: one of them would turn the whole request into a 400 and hold back all others.
- `startCovers()`, called in `main.tsx` after `startConnection()`, keeps `first` up to date: the current song, and the first of `splitQueue(...).next` when the order is known. So the next song usually starts in its own colours. Not at import: tests would send requests.
- One loop makes one request at a time and decides anew before each:

```ts
async function work(): Promise<void> {
  if (working) return;
  working = true;
  // Without a result, not put off; first those in `first`, then in order of appearance.
  for (let uris = wanted(); uris.length > 0; uris = wanted()) {
    const [uri] = uris as [string];
    const id = ids.get(uri);
    try {
      if (id) {
        const file = await loadCover(id); // null when the answer is not ok
        keep(uri, file && (await prepare(file).catch(() => null)));
      } else {
        await ask(uris.filter((other) => !ids.has(other)).slice(0, 10));
      }
    } catch {
      putOff(uris); // No connection: for 5 s, then work() again.
    }
  }
  working = false;
}
```

`ask` stores IDs in `ids`, `null` in `covers`, and puts off what the answer leaves out. Both requests in `api/covers.ts` use `AbortSignal.timeout(20_000)`, and `findCovers` throws when the answer is not ok. `keep` removes the oldest covers above 300 that are neither in `shown` nor in `first`, and revokes their object URLs.

**`core/image.ts`**: `prepare(file)` gives `{url, pixels}`. `createImageBitmap(file)`; draw the middle square with `imageSmoothingQuality = "high"` on white, into a canvas of `min(360, square)` px that becomes a JPEG (`toBlob`, 0.9) with an object URL, and into one of 32 x 32 px for the colours; `image.close()`. This is needed: 30 scans of 3000 px from a local library would take 1 GB.

**Black bars.** Before that, when `Math.abs(width / height - 4 / 3) < 0.01`, draw the top and the bottom eighth of the image into 32 x 4 px each. If no r, g or b in them is 32 or more, use only the middle three quarters of the height, and of that the middle square. Tried in Chromium with 90 `hqdefault.jpg` of YouTube: the brightest value in the eighths was at most 11 in 80 of them, which were cut, and 80 to 255 in the other 10, which were left whole.

Decoding runs beside the page: no long task with a 4 MB file and a six times slower processor. Chromium refuses images of 30,000 px, which gives `null`.

## 4. Showing covers

`shared/CoverPicture.tsx`: `<span ref aria-hidden="true" className={"cover " + className} style>` with the drawing as child and, when loaded, `<img key={url} src={url} alt="" draggable={false} />`. `Cover.tsx` of both looks wraps its drawing in it, and the classes and Pour's `clipPath` move to the span. The popup needs no change: its rows already pass the address of the song, artist or album.

`shared/cover.css`, imported in `index.css` **before** the looks, in `@layer components`. In `line.css`, `.line-find .search-song > .line-thumb` from 560 px up must say `display: grid` instead of `block`, or the cover lies below the drawing and is cut off. `.cover` itself is `display: grid; flex: none; overflow: hidden`; its children have `grid-area: 1 / 1; width: 100%; height: 100%; min-height: 0`; the second one fades in for 0.3 s. Do not place the children absolutely: Pour's open queue makes `.pour-cover` static, and the cover would fill the whole slab.

| | Pour | Line |
| --- | --- | --- |
| Player | in the drop's outline: 112 px, landscape 72 or 56 px, open queue 48 px, desktop 180 px | 76 px, desktop 180 px, radius 6 |
| Queue row | 48 px in the outline | 44 px, desktop 48 px |
| Search row | 48 px | 44 px; songs on phones have none, as today |
| Edge | none | `.line-thumb`: `outline: 1px solid rgb(18 21 29 / 0.15); outline-offset: -1px`, for white covers on the white queue |
| Colours | section 5 | unchanged: they name the source |

| State | What both looks show |
| --- | --- |
| Loading, no cover, broken, offline | the drawing, without a sign of waiting |
| Connecting | as today |
| Busy, reconnecting | covers that are there stay; others follow when the server answers |

Covers cannot be focused and have no text; keyboard and screen readers notice nothing.

## 5. Pour's colours: `palette.ts`

`paletteOf(pixels)` gives the fields `inks`, `ink`, `paper`, `tint` and `accent` of a recipe. Hue and strength come from the cover, the lightness is ours. All in OKLab, with `toOklab` and `fromOklab` exported from `schemes.ts`.

1. Group the pixels by the upper three bits of r, g and b; use each group's mean colour and count.
2. Add up `count * max(chroma - 0.03, 0)` as arrows in 24 sectors of hue. For each sector take the sum with its two neighbours. The longest arrow gives the hue `main`. The longest one more than 1 rad away gives `second`, if it has over 10% of that length; else `second = main`.
3. `strength = min(length(main) / 1024 / 0.02, 1)`: 0 for a grey cover.

| Colour | Lightness | Chroma, times `strength` | Hue |
| --- | --- | --- | --- |
| ink | 0.31 | 0.075 | main |
| paper | 0.945 | 0.03 | main |
| tint | 0.885 | 0.06 | main |
| accent | 0.82 | 0.15 | second |

4. Where a screen cannot show the colour, lower the chroma in steps of 0.004 until `toOklab(fromOklab(x))` is within 0.006 of `x`. Without this, cutting off changes the lightness.
5. `inks` are colours of the cover itself, from the groups of at least 10 pixels (about 1%; stray pixels stay out), or from all when there is none. With `w = 0.04 + chroma` of a group, so that a colourful part counts for more than a grey one of its size: first the one with the greatest `count * w`, then up to three times, of those at least 0.1 away from every ink taken, the one with the greatest `sqrt(count) * w * distance to the nearest ink taken`. Fill up from tint, accent, ink and paper, skipping any within 0.05 of an ink taken, and then with ink. So a white cover still gives a drawing. Weighing by size alone gave grey, brown, black and white for a cover with large pink and blue parts; with `sqrt(w)` in the score, black and white still took two of the four places. Tried on 42 covers from YouTube: grey ones stay grey. The cost: a thin rainbow on black, no colour of which reaches 1%, is not in the drawing. No text stands on the inks, only on plates of ink, paper, tint and accent, so contrast does not depend on them.

In `schemes.ts`, split `variablesOf(colours)` and `pairsOf(colours)` out of the tables, so that covers pass the same pairs. Result over 800 covers (512 of one colour, 288 of two): none too low; the tightest is the rail on ink, 3.28 of 3. It takes 0.4 ms.

`marbling.ts`: `ink(index, inks = recipe's)`, and `poolOf(index, inks)` for the background. It keeps the last object URL with its index and inks, returns the same URL for the same ones, and revokes it only when they change. `StrictMode` runs `useMemo` twice and keeps the first result, so a second URL would revoke the one in use. The pattern stays that of the drawing. `index.tsx` gets `useColours()`, memoised on the recipe and `useCurrentCover()`. The existing fade of the pool covers the change.

## 6. The drifting ink: `Pool.tsx` and `drift.ts`

The concept computes 36 drops for each pixel. We draw the still picture once into a texture and only bend it, on a grid of 40 x 40 cells whose corners the vertex shader moves. Measured on a phone-sized page, all graphics in software, script six times slower:

| | Cores above a still page | Script per picture |
| --- | --- | --- |
| Concept, 15 pictures/s | 2.6 | 0.26 ms |
| Ours, 15 pictures/s, 1 million pixels | 0.4 to 0.5 | 0.04 ms |
| Paused, reduced motion, no WebGL | 0 | none |

The review measured 0.8 cores in software on 360 x 740 with three dots per px. A phone's graphics chip does this kind of work far faster, but no real phone was tried. That is part of the smoke run. If a phone gets warm, task 8 can be reverted alone; nothing else depends on it.

`Pool` replaces the `div` of the background, with the picture's URL as `key`, and has a `<canvas hidden>` that fills it. `startDrift(canvas, picture)` returns `{setPlaying, stop}`.

```glsl
attribute vec2 corner; uniform vec2 size; uniform float time; varying vec2 at;
vec2 turn(vec2 p, vec2 centre, float angle, float reach) {
  vec2 v = p - centre;
  float a = angle * exp(-dot(v, v) / (reach * reach));
  return centre + vec2(cos(a) * v.x - sin(a) * v.y, sin(a) * v.x + cos(a) * v.y);
}
void main() {
  vec2 p = corner * size;  // size = (width, height) / the longer of them
  p = turn(p, vec2(-.22, -.46), 1.0 * sin(time * .130), .36);
  p = turn(p, vec2( .27, -.12), 1.1 * sin(time * .097), .33);
  p = turn(p, vec2(-.30,  .20), 0.9 * sin(time * .113), .38);
  p = turn(p, vec2( .55,  .42), 1.0 * sin(time * .089), .40);
  p = turn(p, vec2(-.72, -.10), 1.0 * sin(time * .105), .36);
  at = vec2(.5 + .5 * p.x, .5 - .5 * p.y);
  gl_Position = vec4(corner, 0., 1.);
}
```

- At `time` 0 nothing is bent, so the canvas replaces the still picture without a jump. A new picture starts at 0 again.
- Step: `setTimeout(1000 / 15)`, then `requestAnimationFrame`. `speed += (playing - speed) * 0.08; time += speed / 15`; draw; `canvas.hidden = false`. The loop ends when not playing and `speed < 0.01`, after about 4 s, and the last picture stays.
- Check `document.hidden`, reduced motion and a lost context **at the start of each step** as well as before planning one, or a planned step shows the canvas again. On `visibilitychange` and a change of the motion setting, go on. Reduced motion also hides the canvas.
- Create WebGL (version 1, `alpha`, `antialias` and `depth` off, `powerPreference: "low-power"`) only when first needed: `new Image(1024, 1024)`, `decode()`, `texImage2D`, mipmaps, and `texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR_MIPMAP_LINEAR)`: without it WebGL takes the nearest texel, and the edges are jagged wherever the canvas is smaller than the picture. For that, give the SVG in `drawingSvg` `width="1024" height="1024"`; not every browser draws one without a size, and only Chromium was tried.
- Canvas size: device pixels, at most 1 million, set by a `ResizeObserver`, which draws again at once if the canvas shows.
- `webglcontextlost`, a missing WebGL and any error hide the canvas until the next picture. `stop()` calls `loseContext()`, because browsers keep only a few contexts.

*Alternative:* moving the still picture with CSS: it slides instead of flowing, and took 0.4 cores too.

## 7. Failure modes

| Case | Outcome |
| --- | --- |
| Source slow or busy | The page gets the other covers after 2 s and asks again every 5 s. Searches go first |
| Source fails, is missing or has no images | Drawings, for 10 minutes on the server and until a reload on the page |
| Core busy | Covers do not use core; they arrive as usual |
| Image server slow, down, or sends something else | At most 10 s, then the drawing; not fetched again for 10 minutes |
| Someone scrolls past hundreds of covers | At most 10 downloads start early; those on the screen come first |
| A proxy in `mopidy.conf` that httpx cannot use | No covers from other servers; the page and local covers work |
| Client leaves during a request | Lookup and download end by themselves and serve the next page |
| Push connection lost | Covers that are there stay; missing ones are asked for every 5 s |
| Many pages change song at once | One lookup and one download, shared |
| Mopidy restarted between the ID and the file | 404: the drawing, until a reload |
| Empty or partial data | No image, no width, no address: sections 1 and 3 |

## 8. Test support

- A fake library with `get_images` and a gate, through `running_mopidy(libraries=...)`.
- An image server: `ThreadingHTTPServer` on 127.0.0.1 that counts requests and has one path for each case of section 2. Patch `covers.LOAD_LIMIT` and `covers.FIND_LIMIT` only where a test waits for them.
- jsdom has no `IntersectionObserver` and `ResizeObserver`: inert ones go into `web/src/test/setup.ts`, and `URL.revokeObjectURL = () => {}` beside its `createObjectURL`. In `covers.test.ts` a fake observer reports what is in sight, and `core/image` is mocked.
- `installPlayer` in `web/layout/player.ts` answers `**/api/covers` with `{"covers": {}}`, so that the existing checks do not ask the preview server. A route added later goes first.
- `web/layout/covers.ts` answers `**/api/covers` and `**/api/cover/*` with PNG files of one colour and any size, if wanted with black bars, made with `node:zlib` (`deflateSync`, `crc32`).
- WebGL in headless Chromium: Playwright's own, which CI uses, has it without flags (tried in the review, on arm64). Debian's needs `--use-angle=gl-egl --ignore-gpu-blocklist`. In `drift.spec.ts` add these `args` to `launchOptions` only when it has an `executablePath`. Let the tests fail without WebGL rather than skip.

## Later

Left out on purpose; each keeps the drawing: a YouTube video without a large thumbnail after a restart of Mopidy, when its backend guesses an address that does not exist; trying another size when one is broken; a failed cover before a reload; black bars at the sides, in other shapes or with writing in them, and transparent parts; covers for artists without one; stopping the ink while the queue or the search covers it on a phone.
