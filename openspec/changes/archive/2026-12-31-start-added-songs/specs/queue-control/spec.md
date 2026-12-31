## MODIFIED Requirements

### Requirement: The queue can be changed over the API
The server SHALL accept `POST <path>/api/queue/play`, `remove`, `move`, `clear` and `shuffle`. Entries SHALL be named by their `tlid`. A command that names an entry that is gone SHALL change nothing and still succeed. A command that changed the queue SHALL be answered 200 with `{"undo": "<name>"}`, except `play`, which is answered 204; one that changed nothing 204. Invalid values SHALL be answered 400 with the code `invalid_request`.

#### Scenario: A queue entry is played by its id
- **GIVEN** a queue of songs a, b, c, d, and a is playing
- **WHEN** play is sent for c
- **THEN** the answer is 204, c plays, and the queue is a, c, b, d
- **AND** for a current song that is paused, play goes on from where it was

#### Scenario: A command for an entry that is gone does nothing
- **GIVEN** a song is playing at 0:07, and somebody has removed another entry
- **WHEN** play, remove and move are sent for the removed entry, and a move behind the removed entry
- **THEN** each is answered 204, the queue is unchanged and the song plays on from 0:07

#### Scenario: Removing the current song plays the next one
- **GIVEN** a queue of songs a, b, c, and b is playing
- **WHEN** remove is sent for b
- **THEN** the queue is a, c, and c plays

#### Scenario: Removing the current song keeps a pause
- **GIVEN** a queue of songs a, b, c, and b is paused
- **WHEN** remove is sent for b
- **THEN** the queue is a, c, and c is current and paused

#### Scenario: Removing the current song in random mode plays another one
- **GIVEN** random mode is on, a is playing in a queue of songs a, b, c, d, and Mopidy's new random order begins with a
- **WHEN** remove is sent for a
- **THEN** a is gone and one of the other songs plays

#### Scenario: Removing the last song stops playback
- **GIVEN** a queue of songs a, b, and b is playing
- **WHEN** remove is sent for b
- **THEN** the queue is a, playback is stopped and no song is current

#### Scenario: Clear keeps the song that plays
- **GIVEN** a queue of songs a, b, c, and b is playing
- **WHEN** clear is sent
- **THEN** the queue is b, which plays on
- **AND** a second clear is answered 204 and removes nothing
- **AND** without a current song, clear empties the queue

#### Scenario: An entry is moved behind another one
- **GIVEN** a queue of songs a, b, c, d, e, and b is playing
- **WHEN** move is sent for e with `after` c
- **THEN** the queue is a, b, c, e, d

#### Scenario: A song to come is never moved among the played ones
- **GIVEN** a queue of songs a, b, c, d, and b is playing
- **WHEN** move is sent for d with `after` null
- **THEN** the queue is a, b, d, c
- **AND** a move of a or b changes nothing

#### Scenario: Shuffle leaves the played songs and the current one
- **GIVEN** a queue of 20 songs of which the second is playing
- **WHEN** shuffle is sent
- **THEN** the first two songs are unchanged, the others are the same songs in another order, and the second plays on

#### Scenario: Invalid queue commands are rejected
- **WHEN** play, remove or move is sent without a `tlid` or with a text, `true` or 0; or move without `after`, or with `after` equal to `tlid`; or undo without a name
- **THEN** the answer is 400 with the code `invalid_request`, and nothing changes

### Requirement: Every template lets the user change the queue
Every template SHALL offer, for each entry except the current one, a button that plays it or adds it again (unless `coffee/play_now` takes it away), and for every entry one that removes it; and once for the queue Shuffle, Clear and mode buttons that show whether they are on. No command SHALL ask for confirmation. A button SHALL show that its command is pending and ignore further presses until the answer. It SHALL be marked as disabled when it can do nothing.

#### Scenario: A control that goes gives the focus to its song
- **GIVEN** the focus is on "Play" or on a move button of a song
- **WHEN** the button goes, because this song starts or songs to come may not be played now
- **THEN** the focus is on the song's row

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

### Requirement: A finished queue goes on behind what was heard
When the last song has ended, Mopidy has no current song. The server SHALL then remember which entry was heard last. Play SHALL start the song after it, or the first of the queue when nothing comes after it. Every command that depends on the current song SHALL take the remembered entry in its place. When that entry is removed, the nearest one before it that is still there SHALL take over. In random mode it SHALL say nothing.

#### Scenario: A song added to a finished queue is the one that plays
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** another client adds a third song, and somebody presses play
- **THEN** the third song plays, and the queue has the three songs in this order

#### Scenario: Play now and play next go behind a finished queue
- **GIVEN** a queue that was heard to its end
- **WHEN** a song is added at `now` or at `next`
- **THEN** it is the last of the queue and plays, and no song that was heard is played after it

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

#### Scenario: Play is answered before a slow song is given up
- **GIVEN** a song behind a finished queue takes long to load
- **WHEN** somebody presses play
- **THEN** the command is answered without waiting for that, so that pause works as soon as the song plays

#### Scenario: Play does not start over after somebody has acted
- **GIVEN** a song that was added to a finished queue is still loading after play was pressed
- **WHEN** somebody presses play in its row meanwhile
- **THEN** that song plays, and not the first of the queue

#### Scenario: A queue that ended in random mode was heard as a whole
- **GIVEN** a queue that was heard to its end in random mode, which was switched off since
- **WHEN** another client adds a song, and somebody presses play
- **THEN** the added song plays

### Requirement: A song of the queue can be added again
The server SHALL accept `POST <path>/api/queue/again` with a `tlid`, add the song of this entry to the end of the queue without asking its source, and answer like every other command that changes the queue. When the music has ended, the added song SHALL play, as for every addition. An undo SHALL remove the added entry, unless it is already the current one.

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
- **WHEN** again is sent for the first
- **THEN** the added song plays, and nothing comes after it

## ADDED Requirements

### Requirement: Random mode is only there to be switched off
The mode buttons SHALL be Repeat, Single and Consume. Random SHALL be added to them only while random mode is on.

#### Scenario: Random mode can only be switched off
- **WHEN** random mode is off
- **THEN** there is no "Random"
- **AND** when another client switches it on, "Random" is there, and a press sends `{"random": false}`
- **AND** when it has gone, the focus is on the queue's heading

### Requirement: A chosen song leaves the others waiting
Before a song to come is played, it SHALL be moved behind the current one, or behind what was heard, so that the songs before it still wait. In random mode it SHALL stay where it is.

#### Scenario: The songs that a chosen one passes still wait
- **GIVEN** a queue of songs a, b, c, d, e, and a is playing
- **WHEN** play is sent for d
- **THEN** the queue is a, d, b, c, e, and only a counts as played

#### Scenario: Going back to a played song moves nothing
- **GIVEN** a queue of songs a, b, c, d, and c is playing
- **WHEN** play is sent for a
- **THEN** a plays, and the queue is unchanged

#### Scenario: Undo after another song was chosen puts nobody first
- **GIVEN** a queue of songs a, b, c, d, e, a is playing, and e was removed or moved
- **WHEN** play is sent for d, and the step is undone
- **THEN** the queue is a, d, b, c, e
