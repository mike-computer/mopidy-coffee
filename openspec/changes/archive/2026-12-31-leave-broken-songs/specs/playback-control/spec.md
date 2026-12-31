## ADDED Requirements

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
