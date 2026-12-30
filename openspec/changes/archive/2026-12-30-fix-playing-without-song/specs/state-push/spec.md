# state-push

## MODIFIED Requirements

### Requirement: Changes are pushed as whole sections
The state SHALL consist of the sections playback, mixer, options and queue. An update SHALL contain the complete new value of every section that changed, and no others. Applying an update twice, or skipping one that is followed by a newer one, SHALL lead to the same state. While Mopidy has no current song, playback SHALL be `stopped`, whatever state Mopidy reports.

#### Scenario: A volume change is pushed without the queue
- **WHEN** the volume changes
- **THEN** connected clients get an update with the mixer section only

#### Scenario: A changed option is pushed with its new value
- **WHEN** repeat is switched on
- **THEN** connected clients get an update in which repeat is on

#### Scenario: An event without a visible change is not pushed
- **WHEN** Mopidy reports an event but no section has a new value
- **THEN** clients get no update

#### Scenario: Two clients get the same change
- **GIVEN** two connected clients
- **WHEN** a track is added to the queue
- **THEN** both get an update with the same queue

#### Scenario: Mopidy says it plays, but has no song
- **GIVEN** a song was playing or paused, and was removed from the queue without another one starting
- **WHEN** clients are told the playback
- **THEN** it is `stopped`, without a current song and at position 0
- **AND** playing once starts the song to come

#### Scenario: A song that arrives late is shown
- **GIVEN** the current song was removed, and the next one takes long to start
- **WHEN** it is heard
- **THEN** clients are told that it plays

#### Scenario: A change of songs does not show stopped
- **GIVEN** a song is playing
- **WHEN** the next one is chosen and takes long to start
- **THEN** clients are told that the song plays until the next one is heard
