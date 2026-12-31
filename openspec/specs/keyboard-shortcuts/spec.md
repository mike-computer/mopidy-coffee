# keyboard-shortcuts Specification

## Purpose

Lets somebody at a keyboard control the player, search and arrange the queue without the mouse, in every template alike, and never takes a key away from typing, from a focused control, from the browser or from a screen reader.

## Requirements

### Requirement: The player can be controlled with the keyboard
Space SHALL play or pause, the left and right arrow keys SHALL seek 5 seconds back or forward, and `-` and `+` SHALL change the volume by 5. They SHALL work on the page, in the search popup and in every other dialog. The unshifted key of `+` on a US keyboard (`=`) SHALL count as `+`.

#### Scenario: The player keys work on the page
- **GIVEN** a song is playing at 1:00 and the volume is 50
- **WHEN** the user presses Space, the right arrow key and `+`
- **THEN** a pause, a seek to 1:05 and a volume of 55 are sent

#### Scenario: The player keys work in the search popup
- **GIVEN** the popup shows results, and the search field does not have the focus
- **WHEN** the user presses Space, the left arrow key and `-`
- **THEN** a pause, a seek and a volume are sent, and the popup stays as it is

#### Scenario: Quick presses add up
- **GIVEN** the volume is 50 and the song is at 1:00
- **WHEN** the user presses `+` three times and the right arrow key three times, before any answer
- **THEN** the last volume that is sent is 65 and the last position is 1:15

#### Scenario: A held key goes on for volume and seeking only
- **WHEN** `+` and then Space are held for a second
- **THEN** the volume rises in steps at least 100 ms apart
- **AND** one command is sent for Space

#### Scenario: Seeking forward does not skip the song
- **GIVEN** a song with 3 seconds left
- **WHEN** the user presses the right arrow key twice
- **THEN** one seek is sent, to 1 second before the end

#### Scenario: Keys that can do nothing send nothing
- **WHEN** the queue is empty, the song has no length or there is no mixer, and the user presses the key for it
- **THEN** no command is sent and nothing is said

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

### Requirement: The queue can be used with the keyboard
Down and Up SHALL move through the entries of the queue wherever it is shown, starting at the current song, without needing Tab. The entry that is reached SHALL be marked and in view. Enter SHALL do what the entry's button does: play it, or add a played one again; Delete or Backspace SHALL remove it, and Alt with Up or Down SHALL move it by one place. These SHALL only act on an entry that was reached with the keys.

#### Scenario: Down enters the queue at the current song
- **GIVEN** a queue of 30 songs of which the 20th is current, and nothing has the focus
- **WHEN** the user presses Down twice
- **THEN** the current song and then the 21st has the focus, is marked and can be seen whole

#### Scenario: A queue that is not shown is not entered
- **GIVEN** a small window in which the template hides the queue
- **WHEN** the user presses Down
- **THEN** nothing gets the focus
- **AND** after the queue was opened by its link, Down goes to the current song

#### Scenario: Songs are removed one after another
- **GIVEN** the third of five songs was reached with the keys
- **WHEN** the user presses Backspace, the song leaves the queue, and they press Delete
- **THEN** a remove command is sent for the third and then for the fourth song

#### Scenario: A song is moved with the keyboard
- **GIVEN** the third of five songs was reached with the keys, and the first one is current
- **WHEN** the user presses Alt+Down and then Alt+Up twice
- **THEN** the song moves on the page each time and keeps the focus
- **AND** a screen reader hears "3 of 4", "2 of 4" and "1 of 4"

#### Scenario: A mouse click selects nothing
- **GIVEN** the user has clicked an entry with the mouse, and it has the focus
- **WHEN** they press Delete or Enter
- **THEN** no command is sent

#### Scenario: Enter adds a played song again
- **GIVEN** the default setting, and a played song that was reached with the keys
- **WHEN** the user presses Enter
- **THEN** the song is added to the end of the queue, and what plays goes on
- **AND** the help says that Enter does this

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

#### Scenario: Keys of what is switched off do nothing
- **GIVEN** `coffee/play_now` and `coffee/play_next` are `false`
- **WHEN** the user presses Shift+Enter and Ctrl+Enter on a song in the results
- **THEN** nothing is sent, and the help does not list these keys

### Requirement: Esc goes back one step and never leaves the page
Esc SHALL close the dialog on top, else go back in the search or close it, else close the queue where it is a page of its own. With nothing to close, it SHALL be left to the browser.

#### Scenario: Esc closes one thing at a time
- **GIVEN** the queue is open in a small window, the search above it and the help above that
- **WHEN** Esc is pressed three times, with a pause before each
- **THEN** the help, the search and the queue are closed in turn

#### Scenario: Quick Escapes do not leave the page
- **GIVEN** the queue was opened by its link
- **WHEN** Esc is pressed three times in quick succession
- **THEN** the queue is closed and the page is still open

### Requirement: The page says what a key did
After a key has changed the playback, the position, the volume or the place of a song, the place for messages, also the one in the search popup, SHALL say so for 1.5 seconds and announce it. A message about the connection or a failed command SHALL come first. An offer to undo SHALL be shown again afterwards, and keep the focus if it had it.

#### Scenario: A key is answered where its control is hidden
- **GIVEN** the search popup or a small window's queue covers the volume or the position
- **WHEN** the user presses `+` and the right arrow key
- **THEN** a message says "Volume 55" and then "1:05", and is gone after 1.5 seconds

#### Scenario: The offer to undo comes back
- **GIVEN** "Song removed" is offered to be undone, and "Undo" has the focus
- **WHEN** the user presses `+`
- **THEN** the message says "Volume 55", and after 1.5 seconds "Song removed" again, with "Undo" still focused

#### Scenario: A failure comes first
- **WHEN** Space is pressed and the command fails within a second
- **THEN** the message for failed commands is shown

### Requirement: A help sheet lists every shortcut
`?` SHALL open a dialog that lists every shortcut with its keys, and close it again. It SHALL also open from the dialog in which the look is chosen, on every device. It SHALL name the keys as on the user's system: Cmd and Option on a Mac, Ctrl and Alt elsewhere.

#### Scenario: The help opens and closes with one key
- **WHEN** the user presses `?` twice, on the page and in the search popup
- **THEN** the help opens and closes, and the focus is where it was

#### Scenario: The help opens without a keyboard
- **WHEN** the user presses "Change look" and then "Keyboard shortcuts"
- **THEN** the help is shown from its beginning

#### Scenario: The help lists what works
- **WHEN** the help is shown
- **THEN** it lists every shortcut in the groups "Everywhere", "In the search" and "In the queue", and nothing else
- **AND** the automated accessibility check finds no violations

#### Scenario: Only the player keys work in a small dialog
- **GIVEN** the help, the details of a song or the list of looks is open
- **WHEN** the user presses `/`, Down or 2
- **THEN** nothing happens behind the dialog

#### Scenario: The help fits every screen
- **WHEN** the help is open, with the signs on and off, at each screen size and in every template
- **THEN** nothing scrolls sideways, overlaps or is cut off

### Requirement: Tooltips name the keys
On devices with a mouse or trackpad, the tooltip of each control that a shortcut stands for SHALL name its keys. Other devices SHALL NOT get these tooltips.

#### Scenario: A tooltip names the key
- **GIVEN** a device with a mouse, and a song that is playing
- **THEN** the tooltips are "Pause (Space)", "Volume (-, +)", "Search (/)" and, for the filter of artists, "Artists (3)"
- **AND** on a device with only a touch screen these controls have none

### Requirement: Signs and digits can be turned off
The help SHALL have a switch that turns off all shortcuts made of a sign or a digit. The choice SHALL be kept on the device, and hold for the page when the browser refuses storage. The other keys SHALL keep working.

#### Scenario: Signs that are turned off do nothing
- **WHEN** the user turns the signs off, closes the help and presses `+`, `/`, `?` and, in the search, 2
- **THEN** nothing happens, and Space, the arrow keys, Enter and Esc work
- **AND** the help says "Off" beside these shortcuts, and no tooltip names them

#### Scenario: The switch is remembered
- **GIVEN** the signs were turned off
- **WHEN** the page is opened again, and the help is opened from the dialog of the looks
- **THEN** they are still off and can be turned on

#### Scenario: Blocked storage does not break the keys
- **GIVEN** the browser throws an error when storage is read or written
- **WHEN** the page is opened and the switch is used
- **THEN** the signs are on at first, and off until the page is closed
