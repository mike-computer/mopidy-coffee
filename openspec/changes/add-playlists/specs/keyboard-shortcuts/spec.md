# keyboard-shortcuts

## MODIFIED Requirements

### Requirement: Search results can be used with the keyboard
In the search popup, Down and Up SHALL move through everything that can be chosen in the list: results, folders, playlists, recent searches, "Browse folders" and "Playlists". Enter SHALL add a song to the end, open an artist, album, folder or playlist, or run the recent search; Shift+Enter SHALL play a song next; Ctrl+Enter and Cmd+Enter SHALL play it now. The digits 1 to 4 SHALL show all, songs, artists or albums. `/` SHALL put the focus into the search field. While the name of a new playlist is typed, only Down and Esc SHALL be shortcuts.

#### Scenario: A song is added without the mouse
- **WHEN** the user presses `/`, types a text, presses Enter, and after the results have arrived presses Down twice and Enter
- **THEN** the second result is added to the end, its button shows this, and it still has the focus

#### Scenario: Results play next and now
- **GIVEN** a song in the results was reached with the keys
- **WHEN** the user presses Shift+Enter, Ctrl+Enter and Cmd+Enter
- **THEN** it is added as the next song, and twice to be played now
- **AND** on an artist, album, folder or playlist these do nothing

#### Scenario: Down leaves the field for the results
- **GIVEN** the popup was opened again with earlier results, and the field has the focus
- **WHEN** the user presses Down, and later `/`
- **THEN** the first result that can be seen has the focus, and then the field, with its text selected

#### Scenario: `/` in an opened folder keeps the folder
- **GIVEN** an opened folder
- **WHEN** the user presses `/`, and then Esc
- **THEN** the field has the focus while the folder is still shown, and then the level above the folder is shown

#### Scenario: Digits choose the type
- **GIVEN** results of every type
- **WHEN** the user presses 3 and then Down
- **THEN** only artists are shown, and the first one has the focus

#### Scenario: Going back returns to the chosen result
- **GIVEN** the user opened the fourth result, an album, with Enter
- **WHEN** they press Esc and then Down
- **THEN** the fifth result has the focus

#### Scenario: Typing a name is not a shortcut
- **GIVEN** the list of playlists, with the focus in the field for a name
- **WHEN** the user types "1 / 2 -" with a space, and then presses Down
- **THEN** the field has this text, nothing was played, filtered or changed in volume, and the first playlist that can be seen has the focus
