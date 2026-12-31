## ADDED Requirements

### Requirement: A song that breaks off is left
When Mopidy says that a song with a length plays, but its position has gone back to 0 and stays there for 15 seconds, the server SHALL go on to the next song, also while no page is open. Without one, playback SHALL end.

#### Scenario: A song that breaks off is left
- **GIVEN** two songs, and the stream of the first has broken
- **WHEN** 15 seconds have passed, with a page open, without one, or after the last one was closed
- **THEN** the second song plays
- **AND** when that one has broken too, the music ends after 15 more seconds

#### Scenario: A song is not left without a reason
- **WHEN** a song is heard, still loads, is paused, is a live stream, or the audio does not answer
- **THEN** it stays the current one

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
