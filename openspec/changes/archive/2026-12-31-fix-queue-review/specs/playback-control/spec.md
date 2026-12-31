## ADDED Requirements

### Requirement: Play starts a single song in every mode
Play SHALL start the first song of the queue when Mopidy names none to follow.

#### Scenario: A single song plays with repeat and consume
- **GIVEN** repeat and consume are on, and the queue has one song
- **WHEN** play is sent
- **THEN** the song plays

### Requirement: The page says when play begins anew
When every song of the queue was heard, every template SHALL say "All songs were played", and the play button SHALL be named "Play all again".

#### Scenario: After the last song the page says that play begins anew
- **GIVEN** a queue that was heard to its end
- **THEN** the page says "All songs were played", and the button is named "Play all again"
- **AND** with a song that is still to come, the page says "Nothing is playing", and the button is named "Play"
