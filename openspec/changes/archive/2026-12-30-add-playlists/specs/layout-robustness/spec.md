# layout-robustness

## MODIFIED Requirements

### Requirement: Shortening is deliberate
Text that does not fit SHALL be shortened with an ellipsis at its reading end, also in right-to-left scripts. It SHALL NOT be cut off in any other way: no accent is cut, and nothing of a hidden line shows. Each shortened text of the player and the queue SHALL be readable in full in the song details, and each one of a search result or a folder in its unfolded row or in the opened artist, album, folder or playlist. None of these SHALL shorten anything.

#### Scenario: Every shortened text is readable in full
- **WHEN** each odd track is current or queued
- **THEN** each text that is shortened has the full text in the song details
- **AND** in the song details nothing is shortened

#### Scenario: Every shortened text of a search result is readable in full
- **WHEN** each odd track is a search result, also as the name of an artist, an album, a folder and a playlist
- **THEN** each text that a song's row shortens is there in full after the row is unfolded
- **AND** the name that the row of an artist, album, folder or playlist shortens is there in full after it is opened

#### Scenario: Accents are neither cut nor left over
- **WHEN** titles in Vietnamese capitals with stacked accents are shown at every text size, whole and shortened
- **THEN** the top and bottom edges look the same as those of the uncut text
- **AND** nothing of the first hidden line is visible
