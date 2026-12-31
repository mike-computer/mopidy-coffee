# search-popup Specification

## Purpose

Lets everyone find a song, artist or album in all sources and add it to the queue, in a popup that never moves the page below, never loses the user's place and never gets stuck.

## Requirements

### Requirement: Search opens above the page
Every template SHALL open the search from a control that is visible on its player. The popup SHALL be modal, fill the screen on a phone and be a large dialog on a desktop, and scroll by itself. It SHALL also open from the song details, with an artist, an album or a search. The page below SHALL NOT move or scroll.

#### Scenario: The popup does not move the page
- **WHEN** the popup is opened, filled with results, scrolled past its end and closed, at each screen size
- **THEN** every control and every reserved place of the page has the position it had before

#### Scenario: The field is ready for typing
- **WHEN** the popup opens
- **THEN** the search field has the focus and its text is selected
- **AND** on a touch screen that shows earlier results or a running search, the list has the focus instead, so that no keyboard covers it
- **AND** when it opens with an artist or album, the list has the focus on every device

#### Scenario: Every way of closing leads back
- **WHEN** the popup is closed with Esc, the close button, the browser's back button, or a press beside the dialog
- **THEN** the page is as before, at the same address
- **AND** the focus is on the control that opened the popup, or on the one that opened the song details from which it was opened

#### Scenario: A press that began in the field does not close the popup
- **WHEN** a press begins in the search field, as when selecting its text, and is released on the filters, the list or beside the dialog
- **THEN** the popup stays open

#### Scenario: Pressing Escape several times does not leave the page
- **WHEN** Esc is pressed three times in quick succession
- **THEN** the popup is closed and the page is still open

#### Scenario: Esc leads back one step at a time
- **GIVEN** an album that was opened from an artist
- **WHEN** Esc is pressed three times, with a pause before each
- **THEN** the artist, the results and the page are shown in turn
- **AND** the search can be opened again

#### Scenario: Reopening shows the last results
- **GIVEN** results that were scrolled
- **WHEN** the popup is closed and opened again
- **THEN** it shows the same text, results, filters and scroll position

### Requirement: Search runs only when asked
The page SHALL search only on Enter, the search button, the choice of a recent search or, in the song details, of an artist without an address. A new search SHALL replace the last one and everything opened from it.

#### Scenario: Typing does not search
- **WHEN** the user types in the field
- **THEN** no request is sent, and the results stay

#### Scenario: Every way of submitting searches
- **WHEN** the user presses Enter, presses the search button or chooses a recent search
- **THEN** one search is sent for that text, and the focus moves to the list

#### Scenario: A text of spaces is not searched
- **WHEN** the user submits an empty text or only spaces
- **THEN** no request is sent, and the list stays as it is, also in an opened album

#### Scenario: Clearing the field starts anew
- **GIVEN** results or an opened album
- **WHEN** the user presses "Clear search"
- **THEN** the start page is shown, the field is empty and has the focus, and going back once closes the popup

#### Scenario: Late results never appear
- **GIVEN** a search that is still running
- **WHEN** the user searches for another text and a result of the first one arrives
- **THEN** only results of the second one are shown

#### Scenario: Submitting the same text again keeps the running search
- **GIVEN** a search that is still running
- **WHEN** the same text is submitted again
- **THEN** no second request is sent, and the results so far stay

#### Scenario: A new search from an opened album starts at the results
- **GIVEN** an album that was opened from an artist
- **WHEN** the user searches for another text
- **THEN** the new results are shown, and going back once closes the popup

### Requirement: Results do not jump
Each source SHALL have a block of its own with songs, artists and albums. Blocks SHALL stand in the order in which the sources answered, so that a later answer is added below.

#### Scenario: Results on the screen stay where they are
- **GIVEN** the results of one source are shown while another is searching
- **WHEN** the other one answers
- **THEN** every row and every filter that was shown has the same position

#### Scenario: A source that answers at the second attempt comes last
- **GIVEN** one source failed without results before another one answered
- **WHEN** the failed one is asked again and answers
- **THEN** its block stands below the other

### Requirement: Results can be filtered without searching again
The popup SHALL filter by type (all, songs, artists, albums) and by source, the latter from a list. Under "All" it SHALL show the first 5 songs, 3 artists and 3 albums of each source, with a control that shows the rest.

#### Scenario: Filtering asks nobody
- **WHEN** the user chooses a type and a source
- **THEN** only matching results are shown, whole, and no request is sent

#### Scenario: A long list can be shown whole
- **GIVEN** a source that found 23 songs
- **WHEN** the user presses "Show all 23 songs", and then "Show fewer songs"
- **THEN** 23 songs are shown, and then 5, and the control keeps the focus

#### Scenario: A chosen filter shows its list from the top
- **GIVEN** results that were scrolled
- **WHEN** the user chooses another type or source
- **THEN** the list is at its top

#### Scenario: A list that is folded again keeps its heading in sight
- **WHEN** the user presses "Show fewer songs" at the end of a long list
- **THEN** the heading of that list can be seen

#### Scenario: A filter without results is explained
- **GIVEN** a finished search that found only songs
- **WHEN** the user chooses "Artists"
- **THEN** the list says "No artists here."

#### Scenario: Each source shows how it is doing
- **WHEN** a search lists several sources that can search
- **THEN** each one is an entry of that list, which says whether it is searching, how much it found, or that it failed, was too slow or was stopped
- **AND** sources that cannot search are not listed, and with a single source there is no such list

### Requirement: Every state of a search is said in words
The popup SHALL say in one place what the search is doing and offer what can be done about it. It SHALL never wait without a way out.

#### Scenario: Before the first search the popup says what it can do
- **GIVEN** no search yet on this device
- **WHEN** the popup opens
- **THEN** it says that all sources are searched and that links can be pasted

#### Scenario: Results are shown while another source is searching
- **GIVEN** one of two sources has answered
- **THEN** its results can be used, the name of the other one is shown as searching, and "Stop" is offered

#### Scenario: A search can be stopped
- **WHEN** the user presses "Stop"
- **THEN** the request is aborted, the results so far stay, and the popup says who had not answered and offers "Try again"

#### Scenario: A search can be stopped before its sources are known
- **GIVEN** a search whose list of sources has not arrived
- **WHEN** the user presses "Stop"
- **THEN** the popup says "Stopped." and offers "Try again"

#### Scenario: A search that finds nothing says so
- **WHEN** every source has answered without results
- **THEN** the popup says "Nothing was found.", or for a pasted link "Nothing was found at this link."

#### Scenario: Only the sources that failed are asked again
- **GIVEN** one source has answered, one has failed and one was too slow
- **WHEN** the user presses "Try again"
- **THEN** one request is sent for the latter two only, and the results of the first stay

#### Scenario: A search in which every source fails can be repeated
- **WHEN** every source has failed
- **THEN** the popup names them and offers "Try again"

#### Scenario: A search without a connection can be repeated
- **WHEN** the search cannot reach the server
- **THEN** the popup says that there is no connection, keeps the text and offers "Try again"

#### Scenario: A stream that breaks off keeps its results
- **WHEN** the stream ends without its end message, or is silent for 30 seconds
- **THEN** results so far stay, sources without an answer count as failed, and "Try again" is offered

#### Scenario: A text that cannot be searched is explained
- **WHEN** the server rejects the text
- **THEN** the popup says that there is nothing to search for in it

### Requirement: Artists and albums open inside the search
Choosing an artist or album SHALL show its songs, and an artist's albums, in place of the results. Going back SHALL lead one step back.

#### Scenario: Going back returns to the same place
- **GIVEN** results that were scrolled and filtered
- **WHEN** the user opens an album and goes back with "Back", Esc or the browser's back button
- **THEN** the same results are shown, with the same filters and scroll position, and nothing is asked again

#### Scenario: An album opened from an artist leads back to the artist
- **WHEN** the user opens an artist, then one of its albums, and goes back twice
- **THEN** the artist is shown, and then the results

#### Scenario: The close button closes everything
- **GIVEN** an album that was opened from an artist
- **WHEN** the user presses the close button
- **THEN** the popup is closed and the page has the address it had before

### Requirement: Results can be added to the queue
Adding to the queue SHALL come first: every song SHALL have one button, which adds it to the end of the queue. "Play next" and "Play now" SHALL appear only in an unfolded song, apart from that button. An opened album and a link to more than one song SHALL offer "Add all to queue", and the other two behind "More". Adding SHALL NOT close the popup, scroll it or move the focus. The popup SHALL show the page's messages, with the offer to undo the user's own steps in the queue.

#### Scenario: Songs are added without losing the place
- **WHEN** the user adds three songs one after another
- **THEN** the list has not moved, each press was shown as pending and then as done, and a screen reader hears each addition

#### Scenario: A slow double press adds the song once
- **WHEN** the same button is pressed again within half a second after its addition succeeded
- **THEN** nothing more is sent

#### Scenario: Quick presses keep their order
- **WHEN** the user presses "Add to queue" on several songs before the first answer
- **THEN** the commands are sent one after another in the order of the presses

#### Scenario: A whole album is added
- **WHEN** the user opens an album and presses "Add all to queue" above its songs
- **THEN** one command is sent for the album

#### Scenario: Songs in the queue are marked live
- **GIVEN** a song in the results that nobody has queued
- **WHEN** somebody adds it, and later it has been played
- **THEN** it is marked as in the queue, and later no longer

#### Scenario: Play next is not offered in random mode
- **GIVEN** random mode is on
- **THEN** "Play next" is shown as unavailable and sends nothing, and the other two work

#### Scenario: A failed addition is explained in the popup
- **WHEN** adding a song fails
- **THEN** the popup shows the message for failed commands without moving the list, and the song can be added again

#### Scenario: A step can be undone while searching
- **GIVEN** the user has removed a song from the queue and then opened the search
- **WHEN** they press "Undo" in the popup with the keyboard
- **THEN** the step is undone, the offer goes, and the focus is on the list of the popup

#### Scenario: Past the queue only from an unfolded song
- **GIVEN** a song in the results
- **WHEN** it is folded, and then unfolded
- **THEN** only "Add to queue" can be pressed, and then also "Play next" and "Play now", at least 8 px below it

#### Scenario: Past the queue with a whole album only after "More"
- **WHEN** an album is opened, and then "More" is pressed
- **THEN** only "Add all to queue" is offered, and then also "Play next" and "Play now"

### Requirement: Recent searches stay on the device
The page SHALL remember the last 8 texts that were searched, newest first and each once whatever its case, and offer them when nothing is searched. It SHALL work when the browser refuses storage.

#### Scenario: Recent searches are offered on the next visit
- **GIVEN** searches for "mua", "queen" and "Mua"
- **WHEN** the page is opened again and the popup opens
- **THEN** it offers "Mua" and "queen"

#### Scenario: Recent searches can be cleared
- **WHEN** the user presses "Clear" beside them
- **THEN** none are offered, also on the next visit

#### Scenario: Blocked storage does not break the search
- **GIVEN** the browser throws an error when storage is read or written
- **WHEN** the user searches
- **THEN** the results are shown

### Requirement: The search survives what happens around it
The text, results and filters SHALL last as long as the page, whatever look is chosen and whether or not the popup is open. An artist, album, folder or playlist that was opened, and the list of playlists, SHALL last until the popup is closed.

#### Scenario: Another look shows the same search
- **GIVEN** a search with a filter, in one look
- **WHEN** the user closes the popup, chooses the other look and opens the search
- **THEN** the same text, results and filter are shown

#### Scenario: A running search finishes while the popup is closed
- **WHEN** the user closes the popup while a source is searching, and opens it after the source has answered
- **THEN** its results are shown

#### Scenario: Reconnecting keeps the search
- **WHEN** the push connection is lost and comes back while results are shown
- **THEN** the results stay, and the popup shows the connection status meanwhile

### Requirement: The popup holds any music and any user
The popup SHALL meet the rules of `layout-robustness` with every odd track as song, artist and album, in every template.

#### Scenario: No odd result breaks the popup
- **WHEN** every odd track is a result, at each screen size, folded, unfolded, filtered and opened, also with a long name of a source
- **THEN** nothing scrolls sideways, no text or control lies outside its container, and none covers another

#### Scenario: A low screen shows two whole songs
- **GIVEN** a screen of at most 420 px height
- **WHEN** results are scrolled past their heading
- **THEN** at least two whole songs can be seen
- **AND** the types, the state of the search and the choice of the source share one line

#### Scenario: Every control of the popup can be tapped
- **WHEN** each control of the popup is scrolled into view on a touch screen
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: Every state of the popup has enough contrast
- **WHEN** the popup is shown in each colour scheme with results, a failed source and an unfolded song
- **THEN** the automated contrast check finds no violation and leaves no text undecided

#### Scenario: Every state of the popup is accessible
- **WHEN** the popup is shown before a search, searching, with results, with an opened album and with a failed source
- **THEN** the automated accessibility check finds no violations
