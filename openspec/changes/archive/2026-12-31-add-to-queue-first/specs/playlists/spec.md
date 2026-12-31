## MODIFIED Requirements

### Requirement: A whole playlist can be added from the popup
An opened playlist SHALL say how many songs it has. With 2 songs or more it SHALL offer "Add all to queue" for all that are listed, and "Play next" and "Play now" behind "More". If it is longer than what is listed, the line and the names of the buttons SHALL say that only its first songs are added.

#### Scenario: A playlist is found and added
- **WHEN** the user presses "Playlists", a playlist "Friday" with 12 songs, and "Add all to queue" above its songs
- **THEN** the line says "Playlist · 12 songs", the button is named "Add all to queue: Friday, 12 songs", and one command is sent for the playlist

#### Scenario: A cut playlist says what adding takes
- **WHEN** a playlist is opened of which 500 songs are listed and there are more
- **THEN** the popup says "Only the first 500 songs are listed." and "Playlist · adds its first 500 songs", and the first button is named "Add all to queue: Friday, its first 500 songs"

#### Scenario: A playlist with one song or none offers nothing for all
- **WHEN** an opened playlist has one song, or none
- **THEN** the line says "Playlist · 1 song", or "Playlist", without buttons for all

### Requirement: Playlists work with any mix of touch, mouse and keys
A task SHALL NOT depend on doing all of it with one device. What was pressed with a finger or the mouse SHALL NOT be pressed again by a later key.

#### Scenario: Saving by touch and going on with keys
- **GIVEN** a phone with a keyboard, at the address `#/queue`
- **WHEN** the user presses `/`, Down twice and Enter, taps the field, types a name, taps "Save", and then presses Space
- **THEN** the list of playlists was opened, the playlist was saved once, and Space plays or pauses

#### Scenario: Adding by mouse and going on with keys
- **GIVEN** 200 playlists
- **WHEN** the user scrolls to the 150th, clicks it, clicks "Add all to queue" above its songs, presses Esc, and then Down and Enter
- **THEN** the playlist was added once, the list is where it was, and the 151st playlist is opened

#### Scenario: Leaving from deep inside returns to the page
- **GIVEN** the queue at the address `#/queue`, and a playlist that was opened from below the results of a search
- **WHEN** the user taps the close button, and then presses Space
- **THEN** the popup is closed at the address `#/queue` with nothing scrolled below it, and Space plays or pauses
- **AND** opening the search again shows the same results

#### Scenario: The phone's back button leaves one step at a time
- **GIVEN** a playlist that was opened from the start page with the keys
- **WHEN** the browser goes back three times
- **THEN** the playlists, the start page and the page are shown in turn, and the focus is on the control that opened the popup
