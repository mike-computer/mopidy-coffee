# search-popup

## MODIFIED Requirements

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
