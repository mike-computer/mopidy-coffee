## ADDED Requirements

### Requirement: Only what was played can be cleared
The server SHALL accept `{"only": "played"}` for `POST <path>/api/queue/clear`, and then remove only the entries that are recognisable as played. It SHALL be answered and undone like every other clear. Any other value of `only` SHALL be answered 400 with the code `invalid_request`. In random mode nothing counts as played.

#### Scenario: Clearing what was played keeps the rest
- **GIVEN** a queue of songs a, b, c, d, and c is playing at 0:07
- **WHEN** clear is sent with `{"only": "played"}`
- **THEN** the queue is c, d, and c plays on from 0:07
- **AND** a second such clear is answered 204 and removes nothing
- **AND** after an undo the queue is a, b, c, d

#### Scenario: Clearing what was played in random mode does nothing
- **GIVEN** random mode is on, and the third of four songs is playing
- **WHEN** clear is sent with `{"only": "played"}`
- **THEN** the answer is 204 and the queue is unchanged

#### Scenario: Clearing a finished queue keeps what was added since
- **GIVEN** a queue that was heard to its end, and a song that was added since
- **WHEN** clear is sent with `{"only": "played"}`, and then play
- **THEN** only the added song is left, and it plays

#### Scenario: Invalid parts are rejected
- **WHEN** clear is sent with `only` as another text, `true` or null
- **THEN** the answer is 400 with the code `invalid_request`, and nothing changes

### Requirement: Every template offers to clear what was played
Where the queue shows played songs, every template SHALL offer "Clear played" beside them. It SHALL behave like the other buttons of the queue, and the page SHALL offer to undo it. When it goes while it has the focus, the focus SHALL move to the queue's heading.

#### Scenario: Played songs are cleared from the page
- **GIVEN** a queue of four songs of which the third is current
- **WHEN** the user presses "Clear played"
- **THEN** one clear command with `{"only": "played"}` is sent, and a message says "Played songs cleared" and offers "Undo"
- **AND** once the songs are gone, the focus is on the queue's heading

#### Scenario: Nothing was played
- **WHEN** the first song is current, or random mode is on
- **THEN** there is no "Clear played"
