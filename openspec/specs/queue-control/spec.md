# queue-control Specification

## Purpose

Lets everyone on the page arrange the shared queue from their own device: play, remove, move, clear and shuffle songs, undo their own mistakes without losing what others did, and see how long a song still has to wait.

## Requirements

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

### Requirement: A step can be undone without losing anything
The server SHALL accept `POST <path>/api/queue/undo` with the name of a step. It SHALL bring back every song that the step removed, and SHALL NOT remove or reorder songs that were added since. A restored song that had not been played yet SHALL come after the song that is current now. Undo SHALL NOT wait for a music source, except to play again when the step had ended the music. A step SHALL be undone once; an unknown name SHALL be answered 404 with the code `unknown_undo`.

#### Scenario: Undo brings a removed song back to its place
- **GIVEN** a queue of songs a, b, c, d, a is playing, and c was removed
- **WHEN** somebody adds x to the end, and the step is undone
- **THEN** the queue is a, b, c, d, x

#### Scenario: Undo of clear keeps what others have added
- **GIVEN** a queue of songs a, b, c, d, b is playing, and the queue was cleared
- **WHEN** somebody adds x and y, x starts to play, and the step is undone
- **THEN** the queue is a, b, x, c, d, y, and x plays on

#### Scenario: A removed current song comes back as the next one
- **GIVEN** a queue of songs a, b, c, and b was removed while it was playing
- **WHEN** the step is undone
- **THEN** the queue is a, c, b, and c plays on

#### Scenario: Undo starts the music that removing had stopped
- **GIVEN** a queue of one song, which was removed while it was playing
- **WHEN** the step is undone
- **THEN** the song is in the queue and plays

#### Scenario: Undo moves an entry back
- **GIVEN** a queue of songs a, b, c, d, a is playing, and d was moved behind a
- **WHEN** somebody adds x to the end, and the step is undone
- **THEN** the queue is a, b, c, d, x

#### Scenario: Undo of shuffle restores the order
- **GIVEN** a queue of 10 songs of which the second is playing, and it was shuffled
- **WHEN** somebody adds x to the end, and the step is undone
- **THEN** the 10 songs have their old order, x is still the last, and the second song plays on without a gap

#### Scenario: Steps are undone one after the other
- **GIVEN** a queue of songs a, b, c, d, a is playing, and d was moved behind a, then d removed and then b removed
- **WHEN** the three steps are undone, the last one first
- **THEN** the queue is a, b, c, d

#### Scenario: A step is undone only once
- **GIVEN** a step that was undone
- **WHEN** it is undone again
- **THEN** the answer is 404 with the code `unknown_undo`, and nothing changes

#### Scenario: Undo does not ask a music source
- **GIVEN** the source of a removed song does not answer
- **WHEN** the step is undone
- **THEN** the song is back in the queue, with its title, within a second

### Requirement: The playback modes can be set over the API
The server SHALL accept `POST <path>/api/options` with one or more of `repeat`, `random`, `single` and `consume` as `true` or `false`, set only those, and answer 204. Every client SHALL receive the new modes.

#### Scenario: A mode is set for everybody
- **GIVEN** two clients
- **WHEN** one sends `{"repeat": true}`
- **THEN** both receive the modes with repeat on and the other three unchanged

#### Scenario: Invalid modes are rejected
- **WHEN** options is sent with an empty object, with an unknown name, or with 1 or a text as value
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

### Requirement: An entry can be moved by dragging
Every template SHALL let the user drag a song that is still to come by its "Move" button, with a finger and with a mouse. The other entries SHALL make room while it is dragged, and the queue SHALL scroll near its edges. One command SHALL be sent, on release, and the entry SHALL stay in its new place until the server shows it. No move SHALL be lost when several songs are moved while Mopidy is busy. A finger anywhere else on an entry SHALL scroll the page.

#### Scenario: A drag moves a song and sends one command
- **GIVEN** a queue of 30 songs of which the second is current
- **WHEN** the user drags the third song below the fifth and lets go
- **THEN** the order changes while dragging, one move command with `after` the fifth is sent on release, and the song does not jump back before the answer

#### Scenario: A drag goes where the pointer is in a grid
- **GIVEN** a desktop where the queue runs in rows from left to right
- **WHEN** the user drags a song two places to the right, or to the row below
- **THEN** it takes the place under the pointer

#### Scenario: A drag near the edge scrolls the queue
- **GIVEN** a queue of 1,000 songs
- **WHEN** a dragged song is held at the lower edge of the visible queue
- **THEN** the queue scrolls on, and the song lands where it is let go

#### Scenario: Scrolling does not move a song
- **WHEN** a finger that starts on the text or the drawing of an entry moves up
- **THEN** the queue scrolls and no command is sent

#### Scenario: Others change the queue during a drag
- **GIVEN** the user is dragging a song
- **WHEN** another song is removed, and the next song starts
- **THEN** the drag goes on
- **AND** when the dragged song itself is removed, the drag ends and nothing is sent

#### Scenario: Two songs moved while the first command is pending are both sent
- **GIVEN** a move command for song b that is pending
- **WHEN** the user moves song c and then song d
- **THEN** all three are shown in their new places, and the commands for c and d are sent in this order, each after the answer to the one before
- **AND** when the command for b fails, only b goes back

#### Scenario: A failed move puts the song back
- **WHEN** a move command fails
- **THEN** the song is shown where the server has it, and the message says that it did not work

### Requirement: An entry can be moved without dragging
A press on an entry's "Move" button SHALL replace the entry's buttons by "to the front", "earlier", "later" and "Done". They SHALL work by touch, keyboard and screen reader, the new place SHALL be announced, and the entry SHALL stay in view. Several quick presses SHALL end in the last place and SHALL be one step for undo.

#### Scenario: The move buttons move a song
- **GIVEN** a queue of six songs a to f of which the first is current
- **WHEN** the user presses "Move" of d, then "earlier", "later" and "to the front"
- **THEN** the page shows b d c e f, b c d e f and d b c e f after the current song, and a screen reader hears "2 of 5", "3 of 5" and "1 of 5"

#### Scenario: The focus follows a song that is moved
- **WHEN** "Move" is pressed, "earlier" twice, and "Done"
- **THEN** the focus is on "earlier" while the song moves, and then on "Move" of the same song

#### Scenario: Quick presses end in the last place
- **GIVEN** a move command that is pending
- **WHEN** the user presses "earlier" twice more
- **THEN** one more command is sent after the answer, with the last place
- **AND** one press on "Undo" brings the song back to where it was at first

#### Scenario: Played songs cannot be moved
- **GIVEN** a queue of four songs of which the second is current
- **THEN** only the third and the fourth have a "Move" button
- **AND** in random mode, every song but the current one has it

### Requirement: Every song to come shows its waiting time
Every template SHALL show for each entry after the current one how long it takes until it starts, in minutes, and in hours above 90 minutes. It SHALL be left out when it cannot be known: while nothing plays, in random or single mode, when the current song has no length, and behind a song without a length.

#### Scenario: Songs to come show how long they wait
- **GIVEN** a song of 4:00 is playing at 1:00, and two songs of 5:00 and one more follow
- **THEN** they show "in 3 min", "in 8 min" and "in 13 min"
- **AND** the current and the played songs show none

#### Scenario: The waiting time counts down
- **GIVEN** a song is shown with "in 3 min"
- **WHEN** a minute passes without a message from the server
- **THEN** it shows "in 2 min"
- **AND** a song that starts in less than a minute shows "in 1 min"

#### Scenario: A waiting time that cannot be known is left out
- **WHEN** playback is paused or stopped, random or single is on, or the current song has no length
- **THEN** no entry shows a waiting time

#### Scenario: A song without a length hides the times behind it
- **GIVEN** the second of three songs to come has no length
- **THEN** the first and the second show a waiting time, and the third shows none

#### Scenario: Long waits are shown in hours
- **WHEN** a song starts in 90 minutes, in 91 minutes and in 10 hours
- **THEN** it shows "in 90 min", "in 2 h" and "in 10 h"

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

#### Scenario: A song that starts again in consume mode plays on
- **GIVEN** consume mode, which takes a song out of the queue when it is started again
- **WHEN** the current song is repeated or started again
- **THEN** it plays on

#### Scenario: Queue commands work while a removed song plays
- **WHEN** a song plays that is no longer in the queue
- **THEN** songs can be added, moved, removed and cleared, around the place where the queue stands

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

### Requirement: What was heard survives a restart
When Mopidy restores its queue after a restart, the entry that was heard last SHALL still be remembered. A queue that is not the restored one SHALL count as not heard. A file that cannot be read or written SHALL stop nothing.

#### Scenario: A restored queue is still heard
- **GIVEN** a queue that was heard to its end, and a song that another client has added since
- **WHEN** Mopidy restarts and restores it, and somebody presses play
- **THEN** the added song plays

#### Scenario: A song added to a restored queue plays
- **GIVEN** a queue that was heard to its end before the restart
- **WHEN** a song is added
- **THEN** it plays, as in every queue whose music has ended

#### Scenario: Songs that were heard stay played after a restart
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** Mopidy restarts and restores it, and a page is opened
- **THEN** both songs are shown as played

#### Scenario: A new queue is not taken for the old one
- **GIVEN** a queue that was heard to its end, and a Mopidy that does not restore it
- **WHEN** after the restart songs are added that get the same ids, also the same songs
- **THEN** none of them counts as heard

#### Scenario: A damaged file is as if nothing was heard
- **WHEN** the file is empty, holds something else, or cannot be read or written
- **THEN** the page and all commands work, and what is heard from then on is remembered until the next restart

### Requirement: A moved song stays among those to come
While a move is not done yet, the page SHALL show the song behind the current one or what was heard, also when that changes meanwhile. A song that has started SHALL NOT be moved.

#### Scenario: A song that is dragged to the front stays in front of the others
- **GIVEN** the user drags a song to the front, or has pressed "to the front"
- **WHEN** the next song starts before the move is done
- **THEN** the song stands right behind the new current one, and the drag goes on

#### Scenario: A dragged song that starts to play is not moved
- **WHEN** the song under the finger becomes the current one
- **THEN** the queue is shown as the server has it, and nothing is sent when it is let go

### Requirement: Undo in any order keeps heard songs heard
In a queue whose music has ended, songs that come back by an undo SHALL count as heard if they were, whatever the order in which steps are undone.

#### Scenario: Steps undone in another order keep heard songs heard
- **GIVEN** a queue of two songs that was heard to its end, a song that was added since, and the two were removed, or cleared after the first was removed
- **WHEN** only the first step is undone, and somebody presses play
- **THEN** the added song plays
