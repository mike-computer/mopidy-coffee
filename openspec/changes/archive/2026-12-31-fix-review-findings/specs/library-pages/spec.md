## MODIFIED Requirements

### Requirement: A folder can be opened
`POST <path>/api/open` with the type `folder` SHALL list the folders, artists, albums, playlists and songs directly in a folder, in the order of the source. Playlists SHALL be listed as albums. If the folder has at most 100 songs of its own, their details SHALL be looked up, 25 at a time where the source can look up many at once, else one by one. At most 2,000 entries SHALL be listed, and the message SHALL say when there are more.

#### Scenario: A folder lists its entries by kind
- **WHEN** a folder with a subfolder, an artist, an album, a playlist and a song is opened
- **THEN** the subfolder, the artist, the song, and as albums the album and the playlist are listed

#### Scenario: The songs of a small folder have their details
- **GIVEN** a folder with 60 songs
- **WHEN** it is opened
- **THEN** every song has the title, artists and length that its lookup gave, in the order of the folder
- **AND** the source was asked for 25, 25 and 10 songs

#### Scenario: Songs that look alike are all listed
- **GIVEN** a folder with three songs that have different addresses but the same title, artist and length
- **WHEN** it is opened
- **THEN** all three are listed

#### Scenario: The songs of a large folder are listed by name
- **GIVEN** a folder with 101 songs
- **WHEN** it is opened
- **THEN** all are listed with the names that the folder gives them, and none is looked up

#### Scenario: A lookup that fails leaves the names
- **WHEN** a folder is listed but the lookup of its songs raises or takes too long
- **THEN** the status is `failed` or `timed_out`, and the message has the subfolders and the names of the songs

#### Scenario: A huge folder is cut and says so
- **WHEN** a folder with 2,500 entries is opened
- **THEN** the first 2,000 are listed, and the message says that there are more

#### Scenario: An entry without a name is listed
- **WHEN** an entry has no name
- **THEN** it is listed under the last part of its address

#### Scenario: An empty folder has no entries
- **WHEN** a source lists nothing in a folder, as for one that does not exist or that it refuses to show
- **THEN** its status is `done` without entries

#### Scenario: Songs of a source without a lookup for many are looked up one by one
- **GIVEN** a source that looks up each song by itself, such as `file`
- **WHEN** a folder of it is opened, and somebody else asks the source meanwhile
- **THEN** the other waits for one song, not for all of them
