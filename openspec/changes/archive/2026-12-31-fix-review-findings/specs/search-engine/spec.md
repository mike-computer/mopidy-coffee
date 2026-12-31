## MODIFIED Requirements

### Requirement: Results look the same whatever the source returns
Each result message SHALL contain tracks, artists and albums. When a source returns only tracks, artists and albums SHALL be derived from them. When a source can list its names, artists, albums and titles SHALL be found by any beginning of a word, whatever their case and accents. Duplicates within a source SHALL be merged: the same address, and in a search also the same title, artists and length. When the second step of a search fails, its status SHALL be `failed`.

#### Scenario: Artists and albums are derived from tracks
- **WHEN** a source returns only tracks
- **THEN** the artists and albums of those tracks that match the text are listed

#### Scenario: Artists and albums named by the source are kept
- **WHEN** a source returns artists or albums itself
- **THEN** those are listed, and the source is asked only once

#### Scenario: Accents and case do not hide a song
- **GIVEN** a source that lists its names, with a song "Mưa Hồng" that its own search does not find for "mua"
- **WHEN** "mua" is searched
- **THEN** the song is found

#### Scenario: An artist is found among many other matches
- **GIVEN** a source that lists its names and returns 100 other tracks for "queen"
- **WHEN** "queen" is searched
- **THEN** the artist "Queen" is listed first

#### Scenario: Missing metadata does not hide a track
- **WHEN** a track has no title, artist, album or length
- **THEN** it is listed with a title made from its URI

#### Scenario: Only what can be opened is listed
- **WHEN** a derived artist has no URI, or an album has none
- **THEN** the artist is listed, because it can be opened by name, and the album is not

#### Scenario: Duplicates within a source are merged
- **WHEN** a source returns the same URI twice, or the same title, artists and length under two URIs
- **THEN** the track is listed once

#### Scenario: Special characters do not break a search
- **WHEN** the text has an unpaired quote, parentheses, or a word such as OR in capitals
- **THEN** each source gets a text that it can search for

#### Scenario: A search that fails halfway keeps its rows and says so
- **GIVEN** a source that finds a song, but then cannot list its names
- **WHEN** it is searched
- **THEN** its status is `failed`, and the message has the song

### Requirement: Artists and albums can be opened
`POST <path>/api/open` SHALL return the songs of an album, or the songs and albums of an artist, from one source, which may be named by its ID or by any of its URI schemes, as the same kind of stream with the same limits, statuses and sharing as a search.

#### Scenario: An album is opened in its own order
- **WHEN** an album is opened
- **THEN** its songs are sorted by disc and track number if all have one, and otherwise keep the order of the source, as those of a playlist always do

#### Scenario: An opened artist shows songs and albums
- **WHEN** an artist is opened whose source lists the artist's songs and albums
- **THEN** both are listed with full details, and the search for the artist's name adds what the list lacks

#### Scenario: An artist without a URI is opened by name
- **WHEN** an artist that has only a name is opened
- **THEN** the songs and albums by that artist are listed, and none by other artists

#### Scenario: An album that no longer exists is empty
- **WHEN** a source finds nothing for the URI
- **THEN** its status is `done` without songs

#### Scenario: A source that cannot open albums is reported as not supported
- **WHEN** an album is opened whose source has no lookup of its own
- **THEN** the status is `not_supported`

#### Scenario: The source of a song is found by the scheme of its address
- **GIVEN** a source with the ID `youtube` and the schemes `youtube` and `yt`
- **WHEN** an artist, album or folder is opened with the source `yt`
- **THEN** that source is asked

#### Scenario: An opened album lists songs that look alike
- **GIVEN** an audio book of twelve parts with the same title, artist and length
- **WHEN** it is opened or added
- **THEN** it has all twelve

#### Scenario: What is cut from an opened page is said
- **WHEN** an artist with 80 albums, and an album with 501 songs are opened
- **THEN** all 80 albums are listed, and of the songs the first 500, with a message that says that there are more
