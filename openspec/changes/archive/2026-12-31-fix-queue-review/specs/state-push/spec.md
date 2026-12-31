## ADDED Requirements

### Requirement: Queue and playback are pushed together
When both have changed, one update SHALL contain the queue and the playback, so that the current song and the queue fit each other.

#### Scenario: The queue and the playback change together
- **GIVEN** a client, and a song that leaves the queue when the next one starts, as in consume mode
- **WHEN** the client gets the new queue
- **THEN** the same update has the new current song
