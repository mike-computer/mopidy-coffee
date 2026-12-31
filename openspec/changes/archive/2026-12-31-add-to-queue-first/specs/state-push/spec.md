## MODIFIED Requirements

### Requirement: Track data is safe to display
Every queue entry and the current track SHALL have a non-empty title. Artists SHALL be a sorted list of the known names. Unknown album and length SHALL be `null`, also when a source gives a stand-in for a missing album.

#### Scenario: A track without metadata still has a title
- **GIVEN** a track without name, artists, album and length
- **WHEN** it is in the queue
- **THEN** its title is the last part of its URI, decoded, or the whole URI when there is no such part
- **AND** its artists are an empty list, and its album and length are `null`

#### Scenario: Artists are listed in a stable order
- **GIVEN** a track with several artists, one of them without a name
- **WHEN** it is sent twice
- **THEN** both messages list the named artists in the same alphabetical order

#### Scenario: A stopped player keeps its current track
- **WHEN** playback is stopped while the current track stays in the queue
- **THEN** playback has the state `stopped`, that track, and position 0

#### Scenario: An empty Mopidy has a valid state
- **GIVEN** an empty queue and no mixer
- **WHEN** a client connects
- **THEN** the snapshot has no current track, an empty queue, and `null` for volume and mute

#### Scenario: The stand-in for a missing album is not shown
- **GIVEN** a video of mopidy-youtube, whose album is named "YouTube Playlist" and has no address
- **WHEN** it is in the queue
- **THEN** its album is `null`
