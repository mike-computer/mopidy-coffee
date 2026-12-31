# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-31

### Added

- "Clear played" takes the songs that were heard out of the queue, and leaves the rest. It can be undone.
- Songs that were heard stay in "Played" after a restart of Mopidy, if Mopidy restores its queue (`restore_state = true` in its `[core]` section).
- The setting `coffee/play_again`. With `jump`, the button of a played song goes back to it, as before.

### Changed

- A song that is added when the music has ended, or to an empty queue, plays at once. During a pause it waits.
- Playing a song further down the queue leaves the songs before it in "Next". They used to count as played.
- `coffee/play_now = false` also keeps people from playing a song of the queue while another one is on.
- The button "Random" is gone, because Mopidy then plays some songs again while others wait. "Shuffle" mixes the songs to come. If another app switches random mode on, the button is there to switch it off.
- The button of a played song adds this song alone to the end of the queue, and can be undone. It used to cut off the current song and play everything after the chosen one again.
- A long queue shows the song heard last, the current one and the next 10. "Show all" shows the others. In Pour, the queue also says how many songs are to come.

### Fixed

- When a song breaks off or cannot be loaded, the music goes on with the next one, also while no page is open. After five such songs in a row it stops.
- In consume mode, the queue no longer jumps back to its beginning whenever a song ends.
- A song that is dragged or moved to the front stays in front of the others when the next song starts meanwhile.
- Heard songs stay heard when removals are undone in another order.
- "Play" works with repeat and consume on and only one song in the queue.
- A paused song stands below "Paused", not "Playing now". After the last song, the page says that all songs were played, and that "Play" begins anew.

## [0.2.0] - 2026-12-31

### Added

- The settings `coffee/play_now` and `coffee/play_next`. Set one to `false`, and songs can only be added to the queue, not played now or next.

### Changed

- Adding to the queue comes first: a search result has one button, "+". "Play next" and "Play now" appear when a song is unfolded, or behind "More" for a whole album, playlist or folder, so they are hard to press by mistake.
- The search is calmer and shows results higher up: one row of types, the sources in a list beside the state of the search, square covers that can be recognised, and clear buttons to search and to close.
- In Pour on a large screen, the songs of the queue fill the whole column, up to its wavy edge.
- The details of a song show its cover, title, length, artists and album as one piece, without technical data.

### Fixed

- A song that is removed while it loads is passed over. It used to play anyway, the queue's buttons failed meanwhile, and the queue then started from the front.
- "Undo" stays when it could not be done because Mopidy was busy or the connection was lost, and waits while a message hides it.
- One album without a cover no longer hides the covers of others that were asked for with it.
- Opening a folder on a slow disk holds up the controls for one song at most, not for 25.
- An album whose songs all have the same title and length, such as an audio book, is listed and added as a whole; an artist's page lists all albums, not only 50.
- A page that the browser kept from before an upgrade loads itself again.
- After the last song of the queue, songs that were heard stay marked as played. A song that is added then is the one that plays, instead of the old songs from the start.
- Videos from YouTube no longer say that they are from an album named "YouTube Playlist".

## [0.1.0] - 2026-12-30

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

[Unreleased]: https://github.com/mike-computer/mopidy-coffee/compare/v0.3.0...main
[0.3.0]: https://github.com/mike-computer/mopidy-coffee/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mike-computer/mopidy-coffee/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/mike-computer/mopidy-coffee/releases/tag/v0.1.0
