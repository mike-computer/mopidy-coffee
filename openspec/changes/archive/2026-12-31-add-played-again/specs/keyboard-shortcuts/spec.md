## MODIFIED Requirements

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
