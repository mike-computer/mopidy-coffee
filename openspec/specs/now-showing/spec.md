# now-showing Specification

## Purpose

Defines what every template shows of the shared player, whatever its design: the current track, the position, the queue, the connection status, and the full text of anything it had to shorten.

## Requirements

### Requirement: The current track is shown
Every template SHALL show the title, artists, album, position and length of the current track. Missing data SHALL be left out or replaced by words, never by an empty label, `null` or a wrong number. The browser's tab title SHALL name the current track.

#### Scenario: The current track is shown with its position
- **GIVEN** a track with title, artists and album is playing at 1:01 of 3:33
- **WHEN** the page is live
- **THEN** it shows the title, all artists, the album, "1:01" and "3:33"
- **AND** the tab title contains the track's title

#### Scenario: A track without metadata is still understandable
- **GIVEN** the current track has no artist, no album and no length
- **WHEN** it is shown
- **THEN** the page shows its title, "Unknown artist" and the elapsed time, and nothing in place of the album and the length

#### Scenario: Nothing is playing
- **GIVEN** there is no current track
- **WHEN** the page is live
- **THEN** it says "Nothing is playing", without a position and without a control that opens details

#### Scenario: A live stream shows what is on air
- **GIVEN** the current track is a stream without a length, and the player reports the stream title "Artist - Song"
- **WHEN** it is shown
- **THEN** the page shows the name of the stream, "Artist - Song" in place of artists and album, and only the elapsed time

#### Scenario: A track without a title is named by its address
- **GIVEN** a current track for which the state has the end of its URI as title
- **WHEN** it is shown
- **THEN** the page shows that text as the title, and the details show the whole URI

#### Scenario: Text from a source is never treated as markup
- **GIVEN** a title that contains HTML tags and line breaks
- **WHEN** it is shown
- **THEN** the tags appear as text, and no element is created from them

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

### Requirement: On a small screen the queue has its own address
A template that hides its queue on small screens SHALL show it at the address `#/queue`. The browser's back button and the close control SHALL both lead back to the player. Where the queue is always shown, it SHALL be usable at both addresses, and `#/queue` SHALL move to it.

#### Scenario: The back button closes the queue
- **GIVEN** a phone that shows the player
- **WHEN** the user opens the queue and presses the browser's back button
- **THEN** the player is shown and the page was not left

#### Scenario: Closing the queue leaves no extra history
- **GIVEN** a phone on which the user opened the queue
- **WHEN** they close it with its close control and press the back button
- **THEN** the queue does not open again

#### Scenario: The queue can be opened by its address
- **WHEN** the page is opened at `#/queue` on a phone and the queue is closed with its close control
- **THEN** the queue is shown first and the player afterwards

#### Scenario: Opening and closing the queue moves the focus
- **GIVEN** a phone and a keyboard
- **WHEN** the queue is opened and closed
- **THEN** the focus moves to the queue's heading, and then back to the control that opened it
- **AND** hidden parts of the page cannot be reached with Tab

#### Scenario: A queue that is always open works at every address
- **GIVEN** a desktop
- **WHEN** the page is at `#/` and then at `#/queue`
- **THEN** a queue entry can be focused with Tab and clicked at both

### Requirement: The queue opens at the current song
A queue can begin with many played songs. When the queue is opened, the current entry SHALL be shown near the top of it. A queue that is always open beside the player SHALL do this when it first arrives. Where the queue is a part of the page below the player, the page SHALL open at the player, and the count in the queue's heading SHALL be a control that shows the current entry. The queue SHALL NOT move by itself at any other time; it MAY follow an entry that the user moves.

#### Scenario: The queue opens at the current song
- **GIVEN** a queue of 60 songs of which the 51st is current
- **WHEN** the queue is opened with the control for it, or first arrives where it is always open
- **THEN** the current entry is visible near the top of the queue, with the words that name it where the template shows them, and the focus stays where opening put it
- **AND** after the user scrolls, a new track or queue does not move the list
- **AND** using the control again shows the current entry again, also when the address already is `#/queue`
- **AND** where the queue is below the player, the page opens at the player until the control is used
- **AND** after a time without a player state, a queue that is always open shows the current entry again

### Requirement: The connection status is always visible
Every template SHALL say in words when it is connecting, waiting for Mopidy, busy or reconnecting, in every view, and announce it to screen readers. While live it SHALL show no message about the connection. The last known state SHALL stay visible, and the message SHALL NOT move other parts of the page.

#### Scenario: Each connection problem is said in words
- **WHEN** the status is `connecting`, `waiting`, `busy` or `reconnecting`
- **THEN** a status region contains "Connecting…", "Waiting for Mopidy…", "Mopidy is busy" or "Reconnecting…"
- **AND** it is empty when the status is `live`, no command has failed and nothing can be undone

#### Scenario: A lost connection keeps the last track and queue
- **GIVEN** a track and a queue are shown
- **WHEN** the status becomes `reconnecting`
- **THEN** both are still shown, next to the message

#### Scenario: The page is complete before any state is known
- **GIVEN** no player state was received yet
- **WHEN** the page is shown
- **THEN** it shows the template's frame and the status, and claims neither an empty queue nor that nothing is playing

### Requirement: Failed commands are explained
Every template SHALL show the newest failed command in words, whole also with a large default font, in every view, without covering a control or moving other parts, and announce it to screen readers. It SHALL stay until the user dismisses it or sends the command again. While the connection status is not live, the status SHALL be shown instead, and the failure afterwards. An offer to undo SHALL wait until neither is shown, and then have its whole time.

#### Scenario: A failed command is explained until it is dismissed
- **GIVEN** the page is live
- **WHEN** a command fails, was not done, or stays without an answer
- **THEN** a message in words says which of the three happened
- **AND** it is gone after the user activates "Dismiss"

#### Scenario: A connection problem is shown before a failed command
- **GIVEN** a failed command is shown
- **WHEN** the connection is lost and comes back
- **THEN** "Reconnecting…" is shown in its place, and then the failed command again

#### Scenario: A failure is shown before an offer to undo
- **GIVEN** "Song removed" is offered to be undone
- **WHEN** another command fails and the user activates "Dismiss"
- **THEN** the failure is shown in its place, and then the offer again

#### Scenario: An offer to undo waits behind a failure
- **GIVEN** a failed command is shown
- **WHEN** the queue is cleared, and the failure is dismissed a minute later
- **THEN** "Undo" is offered for 20 seconds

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

### Requirement: A track without a cover has a drawing
Every template SHALL show a drawing in its own style wherever a cover belongs, at once, until the cover has arrived, and for good when there is none. The same album SHALL always get the same drawing, on every device, and tracks without an album SHALL be told apart by their address.

#### Scenario: Tracks of one album get the same drawing
- **WHEN** two tracks of the same album are shown
- **THEN** they have the same drawing, also after a reload

#### Scenario: Different albums get different drawings
- **WHEN** the tracks of twenty different albums are shown
- **THEN** at least four different drawings are used

### Requirement: What was heard stays marked as played
After the last song has ended, everything up to the entry heard last SHALL stay recognisable as played, on every device and after a reload, and what follows it SHALL be shown as next.

#### Scenario: A song added to a finished queue is the only one to come
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** a third song is added
- **THEN** the two are shown as played, and only the third as next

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

### Requirement: The current song is named by what the player does
The heading above the current song SHALL be "Playing now", "Paused" or "Stopped", as the player is.

#### Scenario: A paused song is not called playing
- **WHEN** the current song is paused
- **THEN** it stands below "Paused", and below "Playing now" when it plays again
