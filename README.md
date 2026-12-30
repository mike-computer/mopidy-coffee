# mopidy-coffee

A shared jukebox web client for [Mopidy](https://mopidy.com) 4: several people control one queue from their phones.

> Early development. You can control playback, volume and the queue, search your sources and add music; see the [roadmap](https://github.com/mike-computer/mopidy-coffee/blob/main/openspec/ROADMAP.md).

On every device that has the page open:

- play, pause, previous and next; skipping is a plain action, and two people who press "next" together skip one song
- drag the progress slider to seek
- set the volume or mute, and everybody sees it
- play any song in the queue, or remove it
- move a song: drag its handle, or press it for buttons that move it to the front, earlier or later
- shuffle the songs to come, or clear the queue but for the song that plays
- undo your own removing, clearing, moving and shuffling, for 20 seconds after the last step
- switch repeat, random, single and consume
- see in about how many minutes each song starts
- see the covers of songs, albums and artists where your sources have them; the others get a drawing
- browse the folders of your sources, and add an album or a whole folder of songs
- go from a song to its artists and its album, and back with the browser's back button
- save the queue as a playlist, and open or add the playlists that your sources have

Saved playlists are the files of Mopidy's own `m3u` extension, in its `playlists_dir` or, when that is not set, in the `m3u` folder of Mopidy's data folder: `~/.local/share/mopidy/m3u` for a user, `/var/lib/mopidy/m3u` for the system service. A playlist that exists is never overwritten.

It has two looks, and each user picks one on their own device while everyone shares the same queue:

- **Pour** (the default): marbled ink that takes its colours from the cover and drifts while music plays, with the queue on a sheet, or always open on a large screen.
- **Line**: transit signage, with the queue as a metro line in the colours of the sources and the songs as its stations.

At a computer, the keyboard works too:

- Space plays or pauses, Left and Right seek 5 seconds, `-` and `+` change the volume
- `/` opens the search, Down and Up move through the results, Enter adds a song or opens an artist, album, folder or playlist, Shift+Enter plays next, Ctrl or Cmd+Enter plays now
- in the queue, Down and Up move, Enter plays, Delete removes, and Alt or Option with Up and Down moves a song

Press `?`, or choose "Keyboard shortcuts" under "Change look", for the whole list. The same sheet turns the signs and digits off on a device, for speech input or a screen reader.

Everyone who can open the page has full control. There are no accounts, so run it only on a network you trust.

## Configuration

The extension is enabled by default, and its page is at the root of Mopidy's web server: `http://<your Mopidy>:6680/`. These are the defaults:

```ini
[coffee]
enabled = true
path = /
template = pour
```

`template` is the look of the page on devices where nobody has chosen one: `pour` or `line`. Each user can choose another look on their own device. Any other value disables the extension, and Mopidy logs the valid names.

`path` moves the page. Each part of it may contain letters, digits and `. _ ~ -`, and it must not be `/mopidy` or below it:

| `coffee/path` | The page is at |
| --- | --- |
| `/` | `/` |
| `/coffee` | `/coffee/` |
| `/party/box` | `/party/box/` |

`/coffee/`, the address in Mopidy's list of web clients, always leads to the page.

Mopidy's `[proxy]` settings are used to fetch covers from other servers, with the schemes `http`, `https` and, where the `socksio` package is installed, `socks5`.

### Other web clients

- Other web clients, such as `/iris/`, stay reachable at their own addresses, and so does `/mopidy/`.
- While the path is `/`, Mopidy's `http/default_app` setting has no effect. Set `path = /coffee` to let it decide about `/` again.
- Do not choose the name of another web client as the path. At `/`, an extension named `assets` or `api` would be hidden.

### Behind a reverse proxy

The page works below any prefix. Commands are accepted only from the page's own address, so the proxy must pass the original `Host` header on, port included. For nginx:

```nginx
location /music/ {
    proxy_pass http://127.0.0.1:6680/;
    proxy_set_header Host $http_host;
}
```

If the proxy cannot do that, list the public address in Mopidy's configuration instead:

```ini
[http]
allowed_origins = music.example.com
```

## Development

You need [uv](https://docs.astral.sh/uv/), Node.js 24, [pnpm](https://pnpm.io), `jq`, Docker, and the system packages listed under "Environment" in [CLAUDE.md](https://github.com/mike-computer/mopidy-coffee/blob/main/CLAUDE.md).

```bash
make setup   # dependencies and git hooks
make check   # format, lint, types, tests, unused code
make layout  # check both looks' layouts in a real browser, without Mopidy
make wheel   # build the wheel and check that it contains the frontend
make e2e     # use the page in real browsers against a real Mopidy, needs Docker
```

To try it in a real Mopidy with test tones and YouTube:

```bash
docker compose -f dev/mopidy/compose.yaml up -d --build --wait
# then open http://localhost:6690/
```

`pnpm -C web dev` serves the frontend with hot reload against that Mopidy.

## License

[Apache-2.0](LICENSE). The wheel also ships the fonts Commissioner and Geologica under the [SIL Open Font License 1.1](licenses/), so its license is `Apache-2.0 AND OFL-1.1`.
