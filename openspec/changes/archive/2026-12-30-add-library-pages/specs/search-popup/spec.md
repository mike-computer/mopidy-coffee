# search-popup

## MODIFIED Requirements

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

### Requirement: The search survives what happens around it
The text, results and filters SHALL last as long as the page, whatever look is chosen and whether or not the popup is open. An artist, album or folder that was opened SHALL last until the popup is closed.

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
