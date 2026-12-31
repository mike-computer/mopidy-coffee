## ADDED Requirements

### Requirement: Long parts of the queue are shortened
Every template SHALL show only the last played song and the next 10, with a button beside a shortened group that shows all of it, and then fewer again. In random mode it SHALL show the current song and 10 around it. A group SHALL be shortened only if that hides two songs or more. The page SHALL say how many songs are to come.

#### Scenario: A long queue shows what matters now
- **GIVEN** a queue of 40 songs of which the 15th is current
- **WHEN** the queue is shown
- **THEN** it shows the songs 14 to 25, and buttons "Show all 14" and "Show all 25"
- **AND** it says that 25 songs are to come

#### Scenario: A group is unfolded and folded
- **GIVEN** a queue of 40 songs of which the 15th is current
- **WHEN** the user presses "Show all 14"
- **THEN** the songs 1 to 25 are shown, also after the next song has started
- **AND** "Show fewer" hides them again

#### Scenario: One hidden song is shown instead of a button
- **GIVEN** a queue in which two songs were played and 11 are to come
- **WHEN** the queue is shown
- **THEN** all are shown, and there is no button to show more

#### Scenario: A long queue in random mode
- **GIVEN** random mode is on, and the 15th of 40 songs is current
- **WHEN** the queue is shown
- **THEN** it shows the songs 15 to 25 and one button "Show all 40"

#### Scenario: A song that is moved out of the shown part stays in sight
- **GIVEN** 25 songs are to come, of which 10 are shown
- **WHEN** the user moves the tenth one place later without dragging
- **THEN** all songs to come are shown, and the moved one is the eleventh

#### Scenario: An unfolded group that has become short is folded again
- **GIVEN** the user has unfolded the played songs
- **WHEN** they are cleared, and later others have been played
- **THEN** only the last of them is shown

#### Scenario: A song is dragged before the current one in random mode
- **GIVEN** random mode is on, and the shown part begins with the current song
- **WHEN** the user drags the song after it before it and lets go
- **THEN** the song stays in sight, and one move command is sent

#### Scenario: Removing the last shown song hands the focus to the one that follows
- **GIVEN** the focus is on "Remove" of the last shown song, and others are hidden after it
- **WHEN** the song leaves the queue
- **THEN** the focus is on "Remove" of the song that has taken its place

## MODIFIED Requirements

### Requirement: The queue is shown in order
Every template SHALL show the queue entries in their order with title, artists and known length: all of them, unless a long part is shortened. The current entry SHALL be marked for eyes and for screen readers, and entries before it SHALL be recognisable as played. In random mode no entry SHALL be called played or next, because the order does not tell. A changed entry SHALL be shown with its new data, whatever its id is.

#### Scenario: The queue shows what was played and what comes next
- **GIVEN** a queue of four songs of which the second is current
- **WHEN** the queue is shown
- **THEN** the first is shown as played, the second as current and the others as next, in this order

#### Scenario: The same track can be queued several times
- **GIVEN** the same track three times in the queue, and the second one is current
- **WHEN** the queue is shown
- **THEN** all three are listed and only the second is marked as current

#### Scenario: A current track that has left the queue
- **GIVEN** a current track that is not in the queue
- **WHEN** the queue is shown
- **THEN** no entry is marked as current or played, and the current track is still shown

#### Scenario: Random mode claims no order
- **GIVEN** random mode is on, and the second of four songs is current
- **WHEN** the queue is shown
- **THEN** all four are in one group "In the queue", only the second is marked as current, and none is shown as played

#### Scenario: A restarted Mopidy reuses queue ids
- **GIVEN** the queue shows an entry with id 1
- **WHEN** Mopidy restarts and a new state has another song with id 1
- **THEN** the title, artists and length of the new song are shown

#### Scenario: The queue and the playback change in two steps
- **GIVEN** a queue with a focused entry
- **WHEN** a new queue arrives first and the new playback in a second message
- **THEN** the entries that stay are the same elements, and the focus stays

#### Scenario: An empty queue is explained
- **GIVEN** an empty queue
- **WHEN** the queue is shown
- **THEN** it says "The queue is empty"

#### Scenario: Pour's queue fills the whole column
- **GIVEN** Pour on a desktop, with a current song
- **WHEN** the queue is shown
- **THEN** every row, with the background of the current one, reaches from the wavy edge of the column to the edge of the screen
