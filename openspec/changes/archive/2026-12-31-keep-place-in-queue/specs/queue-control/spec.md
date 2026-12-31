## MODIFIED Requirements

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

#### Scenario: Play right after a removal knows what was heard
- **GIVEN** a queue that was heard to its end, and a song that was added since
- **WHEN** the song heard last is removed, and play is pressed before any page has been told
- **THEN** the added song plays

#### Scenario: Undo brings heard songs back as heard
- **GIVEN** a queue that was heard to its end, and a song that was added since
- **WHEN** the song heard last is removed or the queue is cleared, that is undone, and somebody presses play
- **THEN** the order is the old one, and the added song plays

#### Scenario: Play starts over when nothing behind the end can be played
- **GIVEN** a queue that was heard to its end, and only songs that cannot be played were added since
- **WHEN** somebody presses play
- **THEN** after some seconds the first song of the queue plays

#### Scenario: Play does not start over after somebody has acted
- **GIVEN** a song that was added to a finished queue is still loading after play was pressed
- **WHEN** somebody presses play in its row meanwhile
- **THEN** that song plays, and not the first of the queue

#### Scenario: A queue that ended in random mode was heard as a whole
- **GIVEN** a queue that was heard to its end in random mode, which was switched off since
- **WHEN** a song is added, and somebody presses play
- **THEN** the added song plays

## ADDED Requirements

### Requirement: A removed song is not played
Mopidy can start a song that was removed after it had been chosen. The server SHALL then go on at once to the song after its place. Without one, playback SHALL end, or start over in repeat mode. Every command of the queue SHALL work meanwhile.

#### Scenario: A song removed before it was heard is passed over
- **GIVEN** the queue 1, 2, 3, 4, and next was pressed in 2
- **WHEN** 3 is removed while it is still loading
- **THEN** 4 plays

#### Scenario: Playback ends when the cleared queue had chosen a song
- **GIVEN** next was pressed, and the next song is still loading
- **WHEN** the queue is cleared
- **THEN** playback stops, and that song is not heard to its end

#### Scenario: Queue commands work while a removed song plays
- **WHEN** a song plays that is no longer in the queue
- **THEN** songs can be added, moved, removed and cleared, around the place where the queue stands
