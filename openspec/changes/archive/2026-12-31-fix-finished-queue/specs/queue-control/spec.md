## ADDED Requirements

### Requirement: A finished queue goes on behind what was heard
When the last song has ended, Mopidy has no current song. The server SHALL then remember which entry was heard last. Play SHALL start the song after it, or the first of the queue when nothing comes after it. Every command that depends on the current song SHALL take the remembered entry in its place. When that entry is removed, the nearest one before it that is still there SHALL take over. In random mode it SHALL say nothing.

#### Scenario: A song added to a finished queue is the one that plays
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** a third song is added, and somebody presses play
- **THEN** the third song plays, and the queue has the three songs in this order

#### Scenario: Play now and play next go behind a finished queue
- **GIVEN** a queue that was heard to its end
- **WHEN** a song is added at `now` or at `next`
- **THEN** it is the last of the queue, and no song that was heard is played after it

#### Scenario: Play starts a finished queue again when nothing was added
- **GIVEN** a queue that was heard to its end
- **WHEN** somebody presses play
- **THEN** its first song plays

#### Scenario: Removing the song heard last keeps the others heard
- **GIVEN** a queue of three songs that was heard to its end, and a fourth that was added since
- **WHEN** the third is removed, and somebody presses play
- **THEN** the fourth song plays

#### Scenario: Only the songs behind a finished queue are shuffled
- **GIVEN** a queue that was heard to its end, and songs that were added since
- **WHEN** the queue is shuffled
- **THEN** the songs that were heard stay where they are

#### Scenario: A cleared queue was not heard
- **WHEN** a queue that was heard to its end is cleared
- **THEN** no entry is remembered

#### Scenario: Random mode starts a finished queue with any song
- **GIVEN** a queue that was heard to its end, and random mode was switched on since
- **WHEN** somebody presses play
- **THEN** any of its songs plays
