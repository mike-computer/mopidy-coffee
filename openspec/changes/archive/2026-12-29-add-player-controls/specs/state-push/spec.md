# Spec Delta

## MODIFIED Requirements

### Requirement: The playback position stays correct without delaying Mopidy
The system SHALL send the position as of the moment of sending. While clients are connected it SHALL compare the position with the audio output every 5 seconds and push it only when it is more than 1 second off from what clients were told. After a playback event, such as a seek, it SHALL push the position when it differs at all from what clients were told. Reading it SHALL NOT make core wait for a backend.

#### Scenario: A late client gets the current position
- **GIVEN** a track that has been playing for some time since the last event
- **WHEN** a client connects
- **THEN** the snapshot's position includes that time, and is not beyond the track's length

#### Scenario: A short seek on a paused song is pushed
- **GIVEN** a song paused at 20.8 seconds
- **WHEN** it is sought to 21 seconds
- **THEN** clients get an update with the new position

#### Scenario: A position that drifted while buffering is corrected
- **GIVEN** a playing track whose audio stalled for 3 seconds
- **WHEN** the position is compared the next time
- **THEN** clients get an update with the real position

#### Scenario: A steady position is not pushed again
- **GIVEN** a track that plays without stalling
- **WHEN** the position is compared
- **THEN** clients get no update

#### Scenario: Small drifts that add up are corrected
- **GIVEN** a playing track whose audio falls 0.4 seconds further behind between comparisons
- **WHEN** it has fallen more than 1 second behind what clients were told
- **THEN** clients get an update with the real position

#### Scenario: A failed position query does not move the position
- **GIVEN** a track at 60 seconds and an audio output that reports 0 because it cannot answer
- **WHEN** the position is compared without a playback event
- **THEN** clients get no update and the position keeps running from 60 seconds

#### Scenario: A restarted track starts at zero
- **GIVEN** a track at 60 seconds
- **WHEN** Mopidy reports a playback event and the audio output reports 0
- **THEN** clients get an update with position 0

#### Scenario: Reading the position does not wait for a busy backend
- **GIVEN** the backend of the current track is busy with a slow search
- **WHEN** the state is read
- **THEN** the state arrives and core answers other calls while the search is still running

#### Scenario: A small seek is pushed
- **GIVEN** a paused track at 20 seconds
- **WHEN** somebody seeks to 21 seconds
- **THEN** clients get an update with the position 21 seconds
