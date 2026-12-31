## MODIFIED Requirements

### Requirement: Shortened text can be read in full
Wherever a title, artist or album may be shortened, activating it SHALL open a dialog with the full title, the stream title, all artists, the album, the length and the cover of the track. Its address SHALL be shown only when the title is no more than the last part of it. It SHALL work by touch, mouse and keyboard.

#### Scenario: Tapping a shortened title shows it in full
- **GIVEN** a current track whose title, artists and album are too long to fit
- **WHEN** the user taps the title
- **THEN** a dialog shows all of them in full

#### Scenario: Tapping a queue entry shows its details
- **WHEN** the user taps the text of a queue entry
- **THEN** a dialog shows the details of that entry

#### Scenario: Closing the details keeps the user's place in the queue
- **GIVEN** the details of a queue entry are open
- **WHEN** the track changes and the details are closed
- **THEN** the focus is on that entry and the queue has not moved
- **AND** when the entry has left the queue, the focus is on the queue's heading

#### Scenario: The details stay open when the track changes
- **GIVEN** the details of the current track are open
- **WHEN** the next track starts
- **THEN** the dialog still shows the track it was opened for

#### Scenario: The details have no technical data
- **GIVEN** a song with a title of its own
- **WHEN** its details are opened
- **THEN** they show its cover, title, length, artists and album, and not its address

### Requirement: The queue is shown in order
Every template SHALL show all queue entries in their order with title, artists and known length. The current entry SHALL be marked for eyes and for screen readers, and entries before it SHALL be recognisable as played. In random mode no entry SHALL be called played or next, because the order does not tell. A changed entry SHALL be shown with its new data, whatever its id is.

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
