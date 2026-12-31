# Roadmap

Owned by the lead session (see "Multi-agent workflow" in `CLAUDE.md`). It is the single source of truth for what is built and in which order. Only the lead edits it.

**Feature list confirmed by the user on 2026-12-29.** Features change only when the user says so.

Status values: `todo`, `spec`, `approved`, `impl`, `review`, `merged`, `on hold`, `blocked` (see Open questions).

## Wave 1: foundation (sequential)

| Change | Scope | Status |
| --- | --- | --- |
| `bootstrap` | Extension and `web/` scaffolding, `make check`, git hooks, CI, wheel content check, Claude format and Stop hooks. Dev Mopidy with test tones and YouTube, runnable per git worktree on its own port so parallel agents do not collide | merged |
| `add-quality-standards` | Written standards in `.claude/rules/`, lint and test tools that enforce them at medium strictness, and automatic recording of mistakes | merged |
| `add-app-foundation` | Configurable web path (`coffee/path`, default `/`) that leaves other web clients reachable. Worker-thread bridge to Mopidy, server push of state with reconnect, and the shared frontend core: state, actions and hooks with no visual design | merged |
| `add-templates` | Template registry, lazy loading, switcher, choice remembered per device, default from `mopidy.conf` (`pour`). Shells for the first two templates, **Pour** and **Line**, with a drawing in place of covers. Contract test suite and layout checks that every template must pass, including the "Odd music" set below | merged |
| `add-covers` | Covers served through the extension so the browser can read their pixels, contrast-checked palettes derived from them, Pour's moving ink, and tracks whose cover is missing or broken. After `add-templates`; can run beside Wave 2 | merged |

### Odd music

A user requirement: unusual tracks and playlists must never break a layout. `add-templates` creates one shared set of fixtures, and every later change that shows music uses and extends it. It covers at least:

- **Titles, artists, albums and playlist names:** one character, very long (200+ characters), very long without spaces (file names, URLs), Vietnamese with stacked diacritics, Chinese, Japanese and Korean, right-to-left, emoji, line breaks and HTML-like text.
- **Missing data:** no title (only a URI), no artist, no album, no cover, no length; many artists on one track.
- **Lengths:** a few seconds, over an hour, over ten hours, and live streams without an end.
- **Covers:** wide video thumbnails, tall, tiny, broken links, almost white and almost black.
- **Queues and playlists:** empty, one track, the same track several times, 1000+ tracks.

Real-browser tests (Playwright, not jsdom, which has no layout) run every shipped template with this set at 320 and 360 px, phone landscape and desktop width. They check that the page does not scroll sideways, text and controls do not overlap or leave their container, controls stay visible and at least 44 px on touch, and changing track does not move the controls. Shortened text must be readable in full somewhere, also on touch. Screenshots are looked at in review.

## Wave 2: core features (parallel)

Each change delivers the shared logic once and its UI in both Pour and Line.

| Change | Scope | Status |
| --- | --- | --- |
| `add-player-controls` | Now playing with artwork and progress; play, pause, next, previous, seek. Volume and mute, in sync across clients | merged |
| `add-queue` | View the queue; play an entry, remove, reorder, clear, shuffle; repeat, single and consume modes (random only to switch it off). Undo after removing, clearing, moving or shuffling. Waiting time per upcoming song ("in 7 min"), hidden when it cannot be known (random on, unknown length) | merged |
| `add-search-engine` | Server side of search, see "Search" below. Needs only `add-app-foundation`, so it can run alongside `add-templates` | merged |
| `add-search-ui` | Shared search session in the frontend core and the search popup in Pour and Line, see "Search" below. After `add-search-engine` and `add-templates` | merged |
| `add-keyboard-shortcuts` | See "Keyboard shortcuts" below. After the other Wave 2 changes | merged |

### Search

Search is the feature users touch most and the main reason for replacing mopidy-party, so it gets the most care.

**Engine (server, `add-search-engine`)**

- One request searches tracks, artists and albums in every source. Results stream per source as they arrive, with a status for each: searching, done, failed, timed out, not supported.
- Sessions never delay each other, playback or volume. A newer search from the same session replaces the older one; closing or cancelling drops queued work.
- Artist and album search work on every source, including those that ignore these fields or return only tracks (see "Artist and album search differs per backend" in `CLAUDE.md`).
- One predictable order: exact and prefix matches first, accents and case ignored (`mua` finds `Mưa`), duplicates within a source merged.
- A pasted link or URI is looked up directly in the source that owns it.
- Repeated searches answer from a short-lived cache; one failing source can be retried alone.

**Search session (shared frontend core, `add-search-ui`)**

- Search runs only on submit (Enter, the search button, or choosing a recent search), never while typing. Late results of an old query never appear.
- Results open in a modal popup above the current screen, so the layout underneath never moves or reflows. It fills the screen on a phone and is a large dialog on desktop, with its own scrolling.
- The popup holds the search field too, so a new search does not need closing it. Esc, the close button or the phone's back button closes it and returns focus to where it was. Reopening shows the last results.
- Results already on screen do not jump while other sources are still arriving.
- Filter by type (all, tracks, artists, albums) and by source without searching again.
- Track actions: play now, play next, add to end. Add several songs in a row without losing the place. Songs already in the queue are marked, live.
- Open an artist or album inside search, and go back to the same results and scroll position.
- Recent searches, stored on the device and clearable.
- The query, results and filters survive switching template, visiting the queue and reconnecting.
- Designed states: nothing searched yet, searching, partial, no results, one source failed, all failed, offline.

**Templates** render this session in their own style and hold no search logic. The contract tests run every item above against each template.

### Keyboard shortcuts

One shortcut registry in the shared core, identical in every template; templates only display it. No shortcut is a letter (decided by the user on 2026-12-30), so next, previous, mute, shuffle, repeat, undo and going to the queue have no key.

- Everywhere: Space play/pause, Left and Right seek 5 seconds, `-` and `+` volume, `/` open search, Esc close or go back, and `?` for a help sheet listing them all.
- In search: Down and Up move through results, Enter adds to the end or opens an artist or album, Shift+Enter plays next, Ctrl or Cmd+Enter plays now, 1 to 4 switch the type filter, all without the mouse.
- In the queue: Down and Up move through entries, Enter plays, Delete (Backspace on a Mac) removes, Alt+Up and Alt+Down reorder.
- Playback and volume shortcuts keep working while the search popup is open. It is a modal dialog with key handling of its own.
- Never fire while typing in a field or on a focused control that uses the same key, and never override browser or screen-reader shortcuts.
- Shortcuts made of a sign or a digit can be turned off (WCAG 2.1.4). Button tooltips show the shortcut on devices with a keyboard.

## Wave 3: library (after search)

These pages use one shared layout that takes each template's colours and type.

| Change | Scope | Status |
| --- | --- | --- |
| `add-library-pages` | Artist and album pages; add a whole album to the queue; browse each source's folders | merged |
| `add-playlists` | View stored playlists, add one to the queue, save the queue as a playlist | merged |

## Wave 4: release 0.1.0

| Item | Scope | Status |
| --- | --- | --- |
| End-to-end suite | Playwright against the dev Mopidy, including several sessions searching at once | merged |
| Release | README with screenshots, changelog, PyPI publishing from CI | merged |

## After 0.1.0

| Change | Scope | Status |
| --- | --- | --- |
| `add-to-queue-first` | Adding to the queue comes before "Play now" and "Play next", which can be switched off; calmer search popup and song details; Pour's queue fills its column | merged |
| `fix-finished-queue` | After the last song, the queue goes on behind what was heard instead of from the start | merged |
| `keep-place-in-queue` | One place in the queue for the page and all commands; removed songs are passed over | merged |
| `fix-review-findings` | What a review of the core found: undo, covers, albums, slow folders, old pages | merged |
| `shorten-queue` | A long queue shows only what matters now; what was played can be cleared on its own | merged |
| `add-played-again` | A played song is added to the end of the queue alone; a setting brings back the old way | merged |
| `start-added-songs` | An added song plays when the music has ended; a chosen song leaves the others waiting; no "Random" button | merged |
| `remember-heard` | What was heard survives a restart of Mopidy | merged |
| `fix-queue-review` | The smaller findings of the review of the queue: a page that jumps in consume mode, drags when the song changes, undo out of order, focus, words | merged |
| `leave-broken-songs` | The music goes on when the stream of a song breaks, in every mode, but never past a song that only loads slowly | merged |

## On hold: more templates

The user wants only Pour and Line for now. Do not start any of these, not even a spec, until the user asks.

| Change | Scope | Status |
| --- | --- | --- |
| `add-template-sleeves` | Sleeves | on hold |
| `add-template-order-rail` | Order rail | on hold |
| `add-template-deck` | Deck, including dithered covers | on hold |

## Later

Rare cases left out on purpose. They end in the generic message or in Mopidy's own behaviour.

- Queue: two people clear the played songs, and the older step is undone first: the songs come back in another order.
- Queue: a waiting move is dropped without a word if the song it goes behind is removed; a shuffle within a second of a move is shown wrongly for that second; two quick presses on "Remove" can remove two songs; Previous restarts the song in repeat and consume mode; Line says "Last song" also in repeat mode.
- Queue: somebody's "Play next" pushes the song that is being dragged out of the ten shown, which ends the drag.
- Player: while a broken song is in the queue in random mode, songs that were heard may come again, and the music does not end by itself; somebody who presses next just as a song breaks may skip one more; five broken songs with only very short ones between them stop the music; the song before a broken one loses its last seconds; a stop by another client just as a song breaks is undone; a broken song that another client chooses during a pause, or a missing last one that it plays by itself, or one that Mopidy resumes at its start, stands still; behind a missing file, Mopidy itself sometimes refuses the next song too (2 of 40 tries without this extension); music that another client pauses while a song loads starts again if that one breaks; after a stop in single mode, play tries the broken song again; when the same missing file also stands last, "next" ends the music instead of waiting for a slow song between the two.
- Player: seeking on a backend that cannot seek, or at the moment a song ends.
- Player: a mixer that is slow or refuses a change.
- Player: "previous" restarting a song after some seconds, or going back past a song that cannot be played.
- Player: a song that needs more than 5 s to start, when next is pressed again: one more is skipped.
- Player: when another client removes the playing song, it may sound on until its end while the page says that nothing is playing.
- Queue: a change in the last seconds of a song, when Mopidy has already chosen the next one. Seeking to the current position made it choose again.
- Queue: undoing the removal of the playing song starts it from the beginning; a command that timed out but still happened has no undo; two people who remove neighbouring songs and undo in the same order get them back in swapped places.
- Queue: after the last song, a new one that needs more than 5 s to start loses to the first of the queue; one song that ended in random and single mode counts the whole queue as heard.
- Queue: "To the front" pressed just as the song changes in consume mode does nothing; a song added in the last seconds of the music, and then moved or removed in them, is not started by itself; neither is one that was added too late for Mopidy, if somebody then pauses and plays on, or if the last song has no known length and another is put before it.
- Queue: with a GStreamer that reports the end of the stream on "stop", as only the test fakes do so far, a song that was added behind the last one starts after another client's stop in consume mode.
- Queue: a song that another client stops counts as heard after a restart, so an added one starts by itself; a plugin that fills the queue at the start with the same first song makes that count as heard.
- Queue: undo when the queue has become full; another client that changes the queue between our read and write; a dragged song that starts to play; redo.
- Search: highlighting the matching letters; removing one recent search; the browser's forward button after a new search; a reload with an album open needs one more Esc; a double click on "Try again" also presses "Stop"; a retry that fails without rows drops the earlier ones.
- Adding: after a last song that cannot be played, added songs wait until somebody presses play; an addition while the first song of a finished queue is still loading again plays at once; a queue that is full; "play next" while a slow song has not started yet, in single mode, or right after the next song was moved in the last seconds; asking before a playlist of hundreds of songs is added.
- Sliders: lifting a second finger ends the drag early.
- Covers: a YouTube video without a large thumbnail after a restart of Mopidy; another size when one is broken; black bars at the sides or with writing in them, and transparent parts; covers for artists without one.
- Covers: after a restart of Mopidy or an error of a proxy in front of it, a cover that was not loaded yet stays a drawing until a reload.
- Covers: stopping the ink while the queue or the search covers it on a phone.
- Keys: a digit on a French keyboard without Shift; Alt+Up and Alt+Down on ChromeOS; a dead accent key in the place of `=` or `-`, which changes the volume.
- Keys: one for a whole opened album, the filter by source, "Show all" and "Undo"; going back to the chosen result after closing and opening the popup; a row clicked with the mouse, which ignores Enter and Delete until Down or Up.
- Keys: `-` while muted turns the sound on; what a key did is not announced while a small dialog is open.
- Folders: opening the popup again at the folder where one was; jumping to a letter in a long one; artists and lengths in folders with more than 100 songs; entries beyond the first 2,000; adding a folder with everything below it, or all songs of an artist.
- Folders: a reload deep in folders shows the start page, and each step then needs its own Back; one that is open for more than 5 minutes is read again when it is added; "My Youtube artists" of a channel with very many playlists may need "Try again".
- Song details: if the queue row that opened them is removed while its album is open, closing leaves the focus on the page body.
- Playlists: songs beyond the first 500; a filter or natural order for hundreds of them; deleting, renaming or changing one; saving when `m3u` is disabled; entries that are albums or folders; names with control characters.
- Playlists: on a disk that ignores case, an existing `Friday.M3U8` is not listed and could be replaced; another program that creates the same name in the same milliseconds; an empty playlist that stays after the disk was full; a save that runs out of time while the queue is read says "It may still happen".
- Playlists: a damaged `songs.db` is not repaired; a song whose tags changed keeps the remembered ones.
- Looks: on a phone, Line shows no song to come until the queue is scrolled; Pour's search rows on a phone say "In queue" in place of the length.
- Release: instructions for Arch Linux and Fedora once they ship the final Mopidy 4; new README pictures when a look changes.

## Not planned

Voting, accounts and roles, per-user limits, Mopidy 3, controlling several Mopidy servers, UI translations (English only), a global dark/light mode (each template has its own colours), a listener count.

## Open questions for the user

None.
