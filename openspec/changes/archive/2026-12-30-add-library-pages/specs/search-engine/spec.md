# search-engine

## MODIFIED Requirements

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
