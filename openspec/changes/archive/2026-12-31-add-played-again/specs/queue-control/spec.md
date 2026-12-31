## ADDED Requirements

### Requirement: A song of the queue can be added again
The server SHALL accept `POST <path>/api/queue/again` with a `tlid`, add the song of this entry to the end of the queue without asking its source, and answer like every other command that changes the queue. An undo SHALL remove the added entry, unless it is already the current one.

#### Scenario: A played song is added again on its own
- **GIVEN** a queue of songs a, b, c, d, and c is playing at 0:07
- **WHEN** again is sent for a
- **THEN** the queue is a, b, c, d, a, and c plays on from 0:07
- **AND** after an undo the queue is a, b, c, d

#### Scenario: Adding again does not ask a music source
- **GIVEN** the source of a played song does not answer
- **WHEN** again is sent for it
- **THEN** it is in the queue a second time within a second

#### Scenario: Adding an entry again that is gone does nothing
- **WHEN** again is sent for an entry that somebody has removed
- **THEN** the answer is 204 and the queue is unchanged

#### Scenario: Undo leaves an added song that already plays
- **GIVEN** a song was added again and is playing now
- **WHEN** the step is undone
- **THEN** the song plays on

#### Scenario: Only the song added again plays after a finished queue
- **GIVEN** a queue of three songs that was heard to its end
- **WHEN** again is sent for the first, and then play
- **THEN** the added song plays, and nothing comes after it

### Requirement: The button of a played song follows the setting
With `coffee/play_again` set to `add`, the button of a played song SHALL show a plus, be named "Add to queue again", and add this song alone. The page SHALL offer to undo it. A second press within half a second SHALL add nothing. With `jump` it SHALL be named "Play" and go back to the song, and what follows it is played again.

#### Scenario: The button of a played song adds it alone
- **GIVEN** the default setting, and a queue of four songs of which the third is current
- **WHEN** the user presses the button of the first
- **THEN** one again command is sent and no play command, and a message says "Song added again" and offers "Undo"
- **AND** the button of the fourth is still named "Play"

#### Scenario: A double press adds one copy
- **WHEN** the button of a played song is pressed twice in quick succession, also with the answer in between
- **THEN** one again command is sent

#### Scenario: The button of a played song goes back to it
- **GIVEN** `coffee/play_again` is `jump`
- **WHEN** the user presses the button of a played song
- **THEN** a play command is sent for it

## MODIFIED Requirements

### Requirement: Every template lets the user change the queue
Every template SHALL offer, for each entry except the current one, a button that plays it or adds it again, and for every entry one that removes it; and once for the queue Shuffle, Clear and four mode buttons that show whether they are on. No command SHALL ask for confirmation. A button SHALL show that its command is pending and ignore further presses until the answer. It SHALL be marked as disabled when it can do nothing.

#### Scenario: Each entry can be played and removed
- **GIVEN** a queue of four songs of which the second is current
- **WHEN** the user presses "Play" and then "Remove" of the fourth
- **THEN** a play and a remove command with its `tlid` are sent
- **AND** the current entry has "Remove" but no "Play"

#### Scenario: Impatient presses change the queue once
- **GIVEN** a remove command that is pending
- **WHEN** the user presses the same button again
- **THEN** no other command is sent, and the button is marked as busy

#### Scenario: Shuffle and Clear are offered when they can do something
- **WHEN** the queue is empty or has only the current song
- **THEN** both are announced as unavailable, and a press sends nothing
- **AND** Shuffle is also unavailable in random mode and with fewer than two songs after the current one

#### Scenario: The mode buttons follow the player
- **GIVEN** repeat is on
- **WHEN** the user presses "Repeat"
- **THEN** `{"repeat": false}` is sent, and the button shows "on" until the player reports the change

#### Scenario: A failed change of the queue is explained
- **WHEN** a remove command fails
- **THEN** the entry is still there, the page's message says that it did not work, and nothing is offered to undo

#### Scenario: Removing with the keyboard keeps the place
- **GIVEN** the focus is on "Remove" of an entry
- **WHEN** the entry leaves the queue
- **THEN** the focus is on "Remove" of the entry after it, or before it when it was the last one, or on the queue's heading when none is left
