# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - unreleased

The first release: a shared jukebox page for Mopidy 4, made for several people on their phones.

### Added

- One queue for everyone. What one person does shows on every device. There are no accounts and no voting: skipping is a plain action, and two people who press "next" together skip one song.
- Player controls: play, pause, previous, next, seeking, volume and mute, and the modes repeat, random, single and consume.
- A queue you can edit: play or remove any song, move songs by dragging or by buttons, shuffle what is to come, clear it, and undo your own changes for 20 seconds.
- An estimate of when each queued song starts.
- Search across your sources that shows each source's results as they arrive, can be cancelled, and never holds up playback or other people.
- Artists and albums in the results, pages for both, and pasted links.
- Play now, play next or add to the end, for songs, albums, folders and playlists.
- Browsing of your sources' folders, and the way from a song to its artists and its album.
- Playlists: save the queue as one, and open or add the playlists of your sources.
- Covers of songs, albums and artists where your sources have them, and a drawing where they do not.
- Two looks, chosen on each device: Pour, marbled ink in the colours of the cover, and Line, a queue drawn as a metro line. The `coffee/template` setting chooses the look of new devices.
- Keyboard shortcuts, and a setting that turns single-key shortcuts off.
- The `coffee/path` setting, to serve the page somewhere else than at the root of Mopidy's web server.

[0.1.0]: https://github.com/mike-computer/mopidy-coffee/releases/tag/v0.1.0
