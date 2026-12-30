# keyboard-shortcuts

## MODIFIED Requirements

### Requirement: Search results can be used with the keyboard
In the search popup, Down and Up SHALL move through everything that can be chosen in the list: results, folders, playlists, recent searches, "Browse folders" and "Playlists". Enter SHALL add a song to the end, open an artist, album, folder or playlist, or run the recent search; Shift+Enter SHALL play a song next; Ctrl+Enter and Cmd+Enter SHALL play it now. The digits 1 to 4 SHALL show all, songs, artists or albums. `/` SHALL put the focus into the search field.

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

### Requirement: Keys leave everything else alone
A shortcut SHALL NOT fire while the user types in a field, with other modifier keys than its own, or when the focused control uses the key itself. A button that got the focus by a click SHALL give Space away, and a slider its arrow keys, until the user presses Tab. Letters SHALL never be shortcuts. The one key that the search field and the field for a playlist's name give away SHALL be the down arrow key, except while an input method composes.

#### Scenario: Typing is never a shortcut
- **GIVEN** the search field has the focus
- **WHEN** the user types "1 + 2 / 3 - ?" and presses the left arrow key
- **THEN** the field has that text and no command is sent

#### Scenario: Browser and screen reader keys stay theirs
- **WHEN** Cmd or Ctrl with `+`, `-` or an arrow key, Alt with the left arrow key, Shift+Space, or Ctrl+Alt with an arrow key is pressed
- **THEN** no command is sent and the browser's own action is not prevented

#### Scenario: A slider keeps its arrow keys
- **GIVEN** the volume slider was focused with Tab
- **WHEN** the user presses the right arrow key
- **THEN** the volume changes by 1 and the song is not sought

#### Scenario: A clicked slider gives its arrow keys away
- **GIVEN** the user has clicked the slider of the song's position with the mouse, and it has the focus
- **WHEN** they press the right arrow key and then Down
- **THEN** one seek is sent, to 5 seconds after the clicked position
- **AND** the current song in the queue has the focus

#### Scenario: Space presses a button that was reached with the keyboard
- **GIVEN** "Mute" was focused with Tab
- **WHEN** the user presses Space
- **THEN** the sound is muted and playback goes on

#### Scenario: Space pauses after a click with the mouse
- **GIVEN** the user has clicked "Next song", or "Remove" of an entry that has gone since
- **WHEN** they press Space, or `/`, Esc and Space, or `?`, `?` and Space
- **THEN** playback is paused once, and no other song is skipped or removed
- **AND** also when, after that click or a click on the search button, they search, press Down and Enter on a result, press Esc and then Space

#### Scenario: Signs work with input methods and other keyboards
- **WHEN** the browser reports `+`, `-`, `/`, `?`, Space or a digit as hidden by an input method, as a dead key or as a letter such as "ă", or reports the sign from another place of the keyboard or from the number pad
- **THEN** the shortcut of that sign or digit fires

#### Scenario: Typing a name is not a shortcut
- **GIVEN** the list of playlists, with the focus in the field for a name
- **WHEN** the user types "1 / 2 -" with a space, and then presses Down
- **THEN** the field has this text, nothing was played, filtered or changed in volume, and the first playlist that can be seen has the focus
- **AND** Esc in the field goes back to the page before
