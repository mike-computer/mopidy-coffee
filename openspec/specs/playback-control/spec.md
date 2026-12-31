# playback-control Specification

## Purpose

Lets everyone on the page play, pause, skip, go back and seek from their own device, and see the result of what others do.

## Requirements

### Requirement: Playback can be controlled over the API
The server SHALL accept `POST <path>/api/playback/play`, `pause`, `next`, `previous` and `seek`, and answer 204 when Mopidy has carried the command out. Next and previous SHALL start playing the song they go to. In random mode, next SHALL go to another song than the current one while the queue has one. Invalid values SHALL be answered with 400, and a command that Mopidy refuses with 502 and the code `mopidy_error`.

#### Scenario: Play and pause
- **GIVEN** a queue of three songs, stopped
- **WHEN** play, pause and play are sent
- **THEN** the first song plays, pauses, and goes on from where it was

#### Scenario: Two people press play together
- **GIVEN** a song that is playing at 0:07
- **WHEN** a play command arrives
- **THEN** it is answered 204 and the song plays on from 0:07

#### Scenario: Play works after a pause without a song
- **GIVEN** the last song has ended, and a pause has arrived after it
- **WHEN** play is sent
- **THEN** the first song plays

#### Scenario: Next and previous play the neighbouring song
- **GIVEN** the second of three songs is paused
- **WHEN** next is sent, and then previous twice
- **THEN** the third, the second and the first song play in turn

#### Scenario: Next in random mode goes to another song
- **GIVEN** random mode is on, the first song is playing, and Mopidy's new random order begins with it
- **WHEN** next is sent
- **THEN** another song of the queue plays

#### Scenario: Next at the last song ends playback
- **GIVEN** the last song is playing
- **WHEN** next is sent
- **THEN** playback stops, no song is current and the queue is unchanged
- **AND** play starts the first song

#### Scenario: Previous at the first song starts it again
- **GIVEN** the first song is playing at 0:09
- **WHEN** previous is sent
- **THEN** it plays from the start

#### Scenario: Previous keeps the song when consume is on
- **GIVEN** consume is on and the first of three songs is paused at 0:09
- **WHEN** previous is sent
- **THEN** the song plays from the start and all three songs are still in the queue

#### Scenario: Next ends playback when the last song cannot be played
- **GIVEN** next was sent, the last song cannot be played, and Mopidy still reports the song before it
- **WHEN** next is sent again for the same song more than 5 seconds after the answer
- **THEN** playback stops, no song is current, and play starts the first song

#### Scenario: Commands wait for a slow song
- **GIVEN** a next command that is waiting for a slow backend
- **WHEN** a second next for the same song and a volume command arrive meanwhile
- **THEN** all three are answered 204 and one song is skipped

#### Scenario: Seeking moves the position
- **GIVEN** a song of 100 seconds is playing
- **WHEN** seek is sent with `positionMs` 70000
- **THEN** it plays on from 1:10

#### Scenario: Invalid playback commands are rejected
- **WHEN** next is sent without a `tlid`, or seek with a negative number, a text or `true`
- **THEN** the answer is 400 with the code `invalid_request`, and nothing changes

### Requirement: Two people who press next together skip one song
A next or previous command SHALL name the queue entry it leaves. It SHALL do nothing, and still succeed, when that entry is no longer current.

#### Scenario: Two people press next together
- **GIVEN** the first of three songs is playing, and songs start slowly
- **WHEN** two next commands that name the first song arrive before the second song starts
- **THEN** both are answered 204 and the second song plays

#### Scenario: A late next does nothing
- **GIVEN** the second song is playing
- **WHEN** a next command that names the first song arrives
- **THEN** it is answered 204 and the second song plays on

### Requirement: Every template has the playback buttons
Every template SHALL show previous, play or pause, and next as labelled buttons; while the queue covers the player on a small screen, a template MAY leave out previous. A button SHALL show that its command is pending and ignore further presses until the answer. It SHALL be marked as disabled when it can do nothing: next and previous without a current song, play also with an empty queue.

#### Scenario: The play button follows the player
- **WHEN** the player is stopped, playing or paused
- **THEN** the button is called "Play", "Pause" and "Play", and a press sends that command

#### Scenario: Next and previous name the current song
- **GIVEN** the queue entry 7 is current
- **WHEN** the user presses "Next song"
- **THEN** a next command with the `tlid` 7 is sent

#### Scenario: Impatient presses send one command
- **GIVEN** a next command is pending
- **WHEN** the user presses "Next song" four more times
- **THEN** no other command is sent, the button is marked as busy, and it can be used again after the answer

#### Scenario: A button that can do nothing is disabled
- **GIVEN** an empty queue and no current song
- **WHEN** the user presses each of the three buttons
- **THEN** nothing is sent, and each is announced as unavailable but keeps the focus

#### Scenario: A failed press is explained
- **WHEN** a next command fails
- **THEN** the page's message says so in words, and the button can be used again

### Requirement: Every template shows the progress and lets the user seek
Every template SHALL show the elapsed time, the length and a slider called "Song position" that can be moved by touch, mouse and keyboard; while the queue covers the player on a small screen, a template MAY leave them out. A drag SHALL send one seek, on release. The slider SHALL keep the user's position while it is dragged and until the server shows it, but no longer than one second after the answer.

#### Scenario: A drag seeks once
- **WHEN** the user drags the slider over several positions and lets go
- **THEN** the elapsed time follows the finger, and one seek with the last position is sent

#### Scenario: The progress does not jump back after a seek
- **GIVEN** the user has let go at 1:10 and the seek is pending
- **WHEN** an update with the old position arrives
- **THEN** the slider stays at 1:10
- **AND** it follows the server again once the server has reported the new position, or when the seek fails

#### Scenario: A song that ends during a drag is not sought
- **GIVEN** the user is dragging the slider
- **WHEN** the next song starts, and the user lets go
- **THEN** no seek is sent and the slider shows the new song's position

#### Scenario: The arrow keys seek
- **GIVEN** the slider has the focus at 0:20
- **WHEN** the user presses the right arrow key three times quickly
- **THEN** it shows 0:23 and the last seek that is sent is to 0:23

#### Scenario: One arrow key step stays
- **GIVEN** a paused song at 0:20
- **WHEN** the user presses the right arrow key once, and Mopidy reports 0:21
- **THEN** the slider shows 0:21, also after two seconds

#### Scenario: Screen readers hear the position in words
- **GIVEN** a song of 3:48 at 1:35
- **WHEN** the slider is read
- **THEN** its value is "1 minute 35 of 3 minutes 48"

#### Scenario: A stream without a length cannot be sought
- **GIVEN** a stream without a length is playing
- **WHEN** the page shows it
- **THEN** the elapsed time is shown without a length, the slider is disabled in its place, and the buttons work

### Requirement: Play starts a single song in every mode
Play SHALL start the first song of the queue when Mopidy names none to follow.

#### Scenario: A single song plays with repeat and consume
- **GIVEN** repeat and consume are on, and the queue has one song
- **WHEN** play is sent
- **THEN** the song plays

### Requirement: The page says when play begins anew
When every song of the queue was heard, every template SHALL say "All songs were played", and the play button SHALL be named "Play all again".

#### Scenario: After the last song the page says that play begins anew
- **GIVEN** a queue that was heard to its end
- **THEN** the page says "All songs were played", and the button is named "Play all again"
- **AND** with a song that is still to come, the page says "Nothing is playing", and the button is named "Play"

### Requirement: A song whose stream breaks is left
When the stream of a song breaks, or cannot be opened, the server SHALL go on with the next song, whatever the mode and also while no page is open. Without a next song, playback SHALL end. In single mode, playback SHALL stop.

#### Scenario: A song that breaks off is left
- **GIVEN** two songs, with no mode on, or consume, repeat or random mode
- **WHEN** the stream of the first one breaks
- **THEN** the second song plays

#### Scenario: Songs that cannot be heard are passed over
- **GIVEN** two songs in a row whose streams cannot be opened, and a good one after them
- **WHEN** their turn comes
- **THEN** the good song plays, also when nothing was heard before

#### Scenario: A broken song at the very start is passed over
- **GIVEN** a stopped player, and a queue whose first song is broken, in any mode
- **WHEN** somebody presses play
- **THEN** the song after it plays, and the others stay in the queue

#### Scenario: A broken song that is chosen during a pause is passed over
- **GIVEN** a paused song
- **WHEN** somebody presses next or chooses a song, and that one is broken
- **THEN** the song after it plays

#### Scenario: Random mode does not choose a broken song for ever
- **GIVEN** random mode, in which Mopidy names a broken song again until it was heard
- **WHEN** it has broken twice
- **THEN** another song plays

#### Scenario: The music ends after a broken last song
- **WHEN** the stream of the last song breaks
- **THEN** the music has ended

#### Scenario: Single mode stops at a broken song
- **GIVEN** single mode is on
- **WHEN** the stream of the current song breaks
- **THEN** playback stops

#### Scenario: A song is not left because of a pause
- **WHEN** the connection of a paused song is lost
- **THEN** it stays the current one

#### Scenario: The music ends after a last song that is refused
- **GIVEN** the last song is a file that is missing, and the one before it plays or is paused, also in random mode
- **WHEN** somebody presses next
- **THEN** the music has ended

#### Scenario: Music that was paused while a song loads does not start again
- **GIVEN** somebody has pressed next and then pause, before the next song was heard
- **WHEN** the stream of that song breaks
- **THEN** the player stays paused

#### Scenario: A slow song behind a missing one is not left
- **GIVEN** a file that is missing, from which Mopidy goes on by itself, and a song behind it that loads slowly
- **WHEN** their turn comes
- **THEN** the slow song plays

### Requirement: The music stops when many songs are broken
When five songs break, each within a minute of the one before, playback SHALL stop, so that a source or network that has failed does not use up the queue.

#### Scenario: The music stops when many songs in a row are broken
- **GIVEN** twenty songs that are broken, also in repeat or random mode
- **WHEN** five of them have been tried
- **THEN** playback stops, and the others stay in the queue

#### Scenario: Broken songs with music between them do not stop it
- **GIVEN** six broken songs, each more than a minute after the one before
- **WHEN** their turn comes
- **THEN** the music goes on after each
