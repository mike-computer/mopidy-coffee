## ADDED Requirements

### Requirement: Queue and playback are pushed together
When both have changed, one update SHALL contain the queue and the playback, so that the current song and the queue fit each other.

#### Scenario: The queue and the playback change together
- **GIVEN** a client, and a song that leaves the queue when the next one starts, as in consume mode
- **WHEN** the client gets the new queue
- **THEN** the same update has the new current song

### Requirement: A playing song is watched without clients
While a song plays and no client is connected, the system SHALL go on reading playback, options and queue every 5 seconds. While nothing plays, it SHALL read nothing by itself.

#### Scenario: Nothing is read periodically after the last client has left
- **GIVEN** nothing plays
- **WHEN** the last client leaves
- **THEN** core is not asked any more
