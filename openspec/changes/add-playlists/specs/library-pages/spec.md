# library-pages

## MODIFIED Requirements

### Requirement: Folders are browsed in the search popup
"Browse folders" SHALL list the sources that have folders, also when there is only one. It SHALL be offered on the start page of the popup, also beside recent searches, and below a finished search, whatever it found and whichever filter is chosen. Only "Playlists" SHALL follow it. Each folder SHALL be one step deeper, and going back SHALL lead one step up to the same place without asking again. Searching, empty, failed, stopped and cut folders SHALL be said in words, with the way out that a search has.

#### Scenario: Browsing leads from the start page to an album and back
- **WHEN** the user presses "Browse folders", a source, a folder and an album in it, and goes back five times
- **THEN** the folder, the top of the source, the sources, the start page and the page are shown in turn, each as it was

#### Scenario: Results lead to the folders and back
- **GIVEN** results with a filter, scrolled to their end
- **WHEN** the user presses "Browse folders" below them, and then goes back
- **THEN** the sources are shown, and then the same results with the same filter and scroll position, and nothing is searched again

#### Scenario: A search that found nothing offers the folders
- **WHEN** a search ends with "Nothing was found.", or a filter leaves nothing to show
- **THEN** "Browse folders" and "Playlists" are the only rows

#### Scenario: Browse folders does not move under a finger
- **GIVEN** one of two sources has answered a search
- **THEN** neither "Browse folders" nor "Playlists" is offered, and grey rows stand below the results
- **AND** after the other source has answered, failed or been stopped, they are the last two rows

#### Scenario: The sources are listed anew every time
- **GIVEN** the sources were listed once
- **WHEN** a source has been added or removed since, and the user presses "Browse folders" again
- **THEN** the sources that there are now are listed

#### Scenario: A folder whose source has gone is empty
- **WHEN** the server refuses a folder because its source is no longer there
- **THEN** the popup says "Nothing is listed here."

#### Scenario: A folder that failed can be tried again
- **WHEN** the source of an opened folder fails, and the user presses "Try again"
- **THEN** the popup names the source, and the folder is asked for again

#### Scenario: An empty folder says so
- **WHEN** an opened folder has no entries
- **THEN** the popup says "Nothing is listed here."

#### Scenario: A cut folder says so
- **WHEN** a folder has more entries than are listed
- **THEN** the popup says "Only the first 2000 entries are listed."

#### Scenario: Only what is known about a song is shown
- **GIVEN** a folder that gave only the names of its songs and albums
- **THEN** no row says "Unknown artist", and an unfolded song says nothing about a missing length

#### Scenario: Folders are used with the keyboard
- **WHEN** the user presses `/`, Down and Enter, and among the sources Down and Enter, and then Esc and Down
- **THEN** the sources are shown, then the top of the first one, and then the second source has the focus

#### Scenario: Browse folders is reached with the keyboard below the results
- **GIVEN** results whose last song has the focus
- **WHEN** the user presses Down, Enter, Esc and Up
- **THEN** "Browse folders" has the focus, the sources are shown, "Browse folders" has the focus again, and then the last song
