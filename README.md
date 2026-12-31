# mopidy-coffee

A shared jukebox for [Mopidy](https://mopidy.com) 4: a web client that several people use at once from their phones.

- **Everyone controls one queue.** No accounts, no host, no turns.
- **Fast search that never blocks others.** Results arrive source by source, and a slow source holds up neither playback nor anybody else.
- **No voting.** Skip is a button.

![The Pour look on a computer: the cover's colours as marbled ink, the player below and the queue at the side](https://raw.githubusercontent.com/mike-computer/mopidy-coffee/main/docs/images/pour-desktop.webp)

![Four phone screens: the player and the search results in Pour, the queue and the search results in Line](https://raw.githubusercontent.com/mike-computer/mopidy-coffee/main/docs/images/phones.webp)

## Installation

You need Mopidy 4 and Python 3.13 or newer. Install the extension into the same Python environment as Mopidy. That depends on how you [installed Mopidy](https://docs.mopidy.com/latest/installation/):

- **Debian, Ubuntu or Raspberry Pi OS**, with Mopidy from [apt.mopidy.com](https://apt.mopidy.com/):

  ```bash
  sudo apt install python3-pip
  sudo python3 -m pip install --break-system-packages mopidy-coffee
  ```

- **macOS with Homebrew.** You may have to repeat this after an upgrade of Mopidy.

  ```bash
  $(brew --prefix mopidy)/libexec/bin/python -m pip install mopidy-coffee
  ```

- **Mopidy installed with pip.** In its virtual environment:

  ```bash
  python3 -m pip install mopidy-coffee
  ```

  Without a virtual environment, use `sudo python3 -m pip install --break-system-packages mopidy-coffee`.

The packages of Arch Linux and Fedora were still pre-releases of Mopidy 4 when this was written. There, [install Mopidy with pip](https://docs.mopidy.com/latest/installation/manual/) first.

Then check that Mopidy has found it: the output of `mopidy config`, or of `sudo mopidyctl config` when Mopidy runs as a system service, has a `[coffee]` section.

### Let phones in

Out of the box, Mopidy's web server answers only the computer it runs on (`hostname = 127.0.0.1`), so no phone can open the page. Add this to `mopidy.conf`, which is in `/etc/mopidy/` for the system service and in `~/.config/mopidy/` otherwise:

```ini
[http]
hostname = ::
```

`::` means every network interface. **Do this only on a network you trust.** Anyone who can reach port 6680 has full control of the player, through this page and through Mopidy's own interfaces. Never forward the port to the internet.

Restart Mopidy (`sudo systemctl restart mopidy` for the system service) and open `http://<address of that computer>:6680/` on your phones, for example `http://192.168.1.20:6680/`.

## Features

On every device that has the page open:

- play, pause, previous and next; skipping is a plain action, and two people who press "next" together skip one song
- drag the progress slider to seek
- set the volume or mute, and everybody sees it
- play any song in the queue, or remove it; the songs before it keep waiting
- add a song when the music has ended, and it plays at once
- move a song: drag its handle, or press it for buttons that move it to the front, earlier or later
- shuffle the songs to come, or clear the queue but for the song that plays
- undo your own removing, clearing, moving and shuffling, for 20 seconds after the last step
- switch repeat, single and consume
- see in about how many minutes each song starts
- see the covers of songs, albums and artists where your sources have them; the others get a drawing
- browse the folders of your sources, and add an album or a whole folder of songs
- go from a song to its artists and its album, and back with the browser's back button
- save the queue as a playlist, and open or add the playlists that your sources have

Saved playlists are the files of Mopidy's own `m3u` extension, in its `playlists_dir` or, when that is not set, in the `m3u` folder of Mopidy's data folder: `~/.local/share/mopidy/m3u` for a user, `/var/lib/mopidy/m3u` for the system service. A playlist that exists is never overwritten.

It has two looks, and each user picks one on their own device while everyone shares the same queue:

- **Pour** (the default): marbled ink that takes its colours from the cover and drifts while music plays, with the queue on a sheet, or always open on a large screen.
- **Line**: transit signage, with the queue as a metro line in the colours of the sources and the songs as its stations.

![The Line look on a computer: the player above, and the queue as a metro line whose stations are the songs](https://raw.githubusercontent.com/mike-computer/mopidy-coffee/main/docs/images/line-desktop.webp)

At a computer, the keyboard works too:

- Space plays or pauses, Left and Right seek 5 seconds, `-` and `+` change the volume
- `/` opens the search, Down and Up move through the results, Enter adds a song or opens an artist, album, folder or playlist, Shift+Enter plays next, Ctrl or Cmd+Enter plays now
- in the queue, Down and Up move, Enter plays a song or adds a played one again, Delete removes, and Alt or Option with Up and Down moves a song

Press `?`, or choose "Keyboard shortcuts" under "Change look", for the whole list. The same sheet turns the signs and digits off on a device, for speech input or a screen reader.

## Configuration

The extension is enabled by default, and its page is at the root of Mopidy's web server: `http://<your Mopidy>:6680/`. These are the defaults:

```ini
[coffee]
enabled = true
path = /
template = pour
play_now = true
play_next = true
play_again = add
```

`template` is the look of the page on devices where nobody has chosen one: `pour` or `line`. Each user can choose another look on their own device. Any other value disables the extension, and Mopidy logs the valid names.

`play_now` and `play_next` offer "Play now" and "Play next" for songs in the search. Set one to `false` to switch it off for everyone. With both off, songs from the search can only be added to the end of the queue. With `play_now = false`, a song in the queue cannot be played either while another one is on.

`play_again` is what the button of a song in "Played" does. With `add`, it puts this song alone at the end of the queue. With `jump`, it goes back to the song at once: what is playing is cut off, and the songs after it are played again.

After a restart, Mopidy begins with an empty queue. Set `restore_state = true` in its own `[core]` section to keep the queue; the page then also remembers which songs were heard.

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

### Releases

1. In a pull request, give what is under "Unreleased" in [CHANGELOG.md](https://github.com/mike-computer/mopidy-coffee/blob/main/CHANGELOG.md) a heading with the version and the date, such as `## [0.2.0] - 2026-12-31`, and merge it.
2. When CI has passed on `main`, tag that commit and push the tag:

   ```bash
   git switch main && git pull
   git tag v0.1.0
   git push origin v0.1.0
   ```

The [release workflow](https://github.com/mike-computer/mopidy-coffee/blob/main/.github/workflows/release.yml) takes the version from the tag, publishes to PyPI and makes the GitHub release. A tag such as `v0.1.0rc1` publishes a pre-release, which `pip` installs only with `--pre`.

## License

[Apache-2.0](https://github.com/mike-computer/mopidy-coffee/blob/main/LICENSE). The wheel also ships the fonts Commissioner and Geologica under the [SIL Open Font License 1.1](https://github.com/mike-computer/mopidy-coffee/tree/main/licenses), so its license is `Apache-2.0 AND OFL-1.1`.
