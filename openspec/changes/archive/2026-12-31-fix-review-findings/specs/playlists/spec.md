## MODIFIED Requirements

### Requirement: Details of saved songs are remembered
The details of every song in a saved queue, and those that a lookup for a playlist has found, SHALL be kept on disk, so that a playlist shows them at once also after a restart. If this fails, playlists SHALL still work.

#### Scenario: A saved playlist has its details after a restart
- **GIVEN** a queue whose songs have artists and lengths was saved, and the server was started again
- **WHEN** the playlist is opened while the source of its songs does not answer
- **THEN** all songs have their artists and lengths at once

#### Scenario: A damaged memory does no harm
- **GIVEN** the file with the details is damaged
- **WHEN** the queue is saved and the playlist is opened
- **THEN** both succeed, and the details come from the source
- **AND** the same holds if the folder for the file cannot be created, and the page is served

#### Scenario: A known length is not forgotten
- **GIVEN** a song that is remembered with its length
- **WHEN** it is saved again while its source gives no length
- **THEN** the remembered length stays

#### Scenario: A song remembered without a length is asked about again
- **WHEN** a playlist is opened with a song that is remembered without a length
- **THEN** its source is asked for it

### Requirement: Playlists are found in the search popup
"Playlists" SHALL stand below "Browse folders" on the start page of the popup and below a finished search. It SHALL open the list of playlists one step deeper, asked for anew every time, and each playlist SHALL open one step deeper again. Everything else SHALL be as in the other pages of the popup: covers, marks for queued songs, keys, going back, stopping, trying again and the message for a lost connection.

#### Scenario: Playlists stand below the folders
- **WHEN** the start page is shown, or a search has finished with or without results
- **THEN** "Playlists" stands right below "Browse folders", and pressing it shows the playlists of every source under its name
- **AND** while a source has still to answer the search, neither row is shown

#### Scenario: No playlists yet
- **WHEN** no source has a playlist
- **THEN** the popup says "There are no playlists yet.", and the queue can be saved

#### Scenario: A source of playlists that failed can be tried again
- **WHEN** one of two sources does not answer
- **THEN** the playlists of the other are shown, the popup names the one that did not answer, and "Try again" asks anew

#### Scenario: Songs with only a title say nothing more
- **WHEN** an opened playlist has songs without artists and length
- **THEN** no row says "Unknown artist", and an unfolded one says nothing about a missing length

#### Scenario: A list that a playlist was opened from is asked again on the way back
- **GIVEN** the list of playlists still waits for one source
- **WHEN** the user opens a playlist and goes back
- **THEN** that source is waited for again, and is not said to have failed
