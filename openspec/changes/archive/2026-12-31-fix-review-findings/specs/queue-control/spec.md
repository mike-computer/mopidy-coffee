## MODIFIED Requirements

### Requirement: The page offers to undo the user's own steps
After the user has removed, cleared, moved or shuffled, the place for messages SHALL say what was done and offer "Undo" for 20 seconds after the last step, and longer while the pointer or the focus is on it. After an undo, the step before it SHALL be offered. The steps of other people SHALL NOT be offered.

#### Scenario: A step can be undone from the message
- **WHEN** the user removes a song and it is done
- **THEN** a message says "Song removed" and has a button "Undo", which sends the name of that step
- **AND** after the answer the message is gone

#### Scenario: Several steps are undone in turn
- **GIVEN** the user has removed a song and then cleared the queue
- **WHEN** they press "Undo"
- **THEN** the clearing is undone, and "Song removed" is offered

#### Scenario: An offer to undo goes by itself
- **WHEN** 20 seconds have passed since the last step
- **THEN** no offer is shown
- **AND** while the pointer or the focus was on "Undo", the 20 seconds begin when it leaves

#### Scenario: A step that changed nothing is not offered
- **WHEN** a remove command is answered 204
- **THEN** no offer appears

#### Scenario: A step that can no longer be undone is explained
- **WHEN** the server refuses an undo
- **THEN** a message says that it did not work, and that step is not offered again

#### Scenario: An undo that may still work is offered again
- **GIVEN** the queue was cleared
- **WHEN** an undo is not done because Mopidy is busy, or gets no answer
- **THEN** a message says so, and after it the step is offered again
