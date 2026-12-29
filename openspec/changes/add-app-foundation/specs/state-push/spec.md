# Spec Delta

## Purpose

Keeps every connected client showing the same, current player state: what is playing, volume, playback modes and the queue, also after reconnecting and while Mopidy is busy.

## ADDED Requirements

### Requirement: A connection starts with a complete snapshot
`GET <path>/api/events` SHALL answer with a stream of server-sent events. The first message SHALL be a snapshot with the complete state, and every later change SHALL follow on the same stream. A client therefore never combines state from two connections.

#### Scenario: A new client gets the complete state first
- **GIVEN** a track is playing and the queue has entries
- **WHEN** a client connects
- **THEN** its first message is a snapshot with playback, mixer, options and queue

#### Scenario: A change right after the snapshot is not missed
- **WHEN** the queue changes immediately after a client got its snapshot
- **THEN** the client gets an update that contains the changed queue

#### Scenario: A reconnecting client gets what it missed
- **GIVEN** a client that lost its connection
- **WHEN** the queue changes and the client connects again
- **THEN** its first message is a snapshot that contains the change

### Requirement: Changes are pushed as whole sections
The state SHALL consist of the sections playback, mixer, options and queue. An update SHALL contain the complete new value of every section that changed, and no others. Applying an update twice, or skipping one that is followed by a newer one, SHALL lead to the same state.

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

### Requirement: Track data is safe to display
Every queue entry and the current track SHALL have a non-empty title. Artists SHALL be a sorted list of the known names. Unknown album and length SHALL be `null`.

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

### Requirement: The playback position stays correct without delaying Mopidy
The system SHALL send the position as of the moment of sending. While clients are connected it SHALL compare the position with the audio output every 5 seconds and push it only when it is off by more than 1 second. Reading it SHALL NOT make core wait for a backend.

#### Scenario: A late client gets the current position
- **GIVEN** a track that has been playing for some time since the last event
- **WHEN** a client connects
- **THEN** the snapshot's position includes that time, and is not beyond the track's length

#### Scenario: A position that drifted while buffering is corrected
- **GIVEN** a playing track whose audio stalled for 3 seconds
- **WHEN** the position is compared the next time
- **THEN** clients get an update with the real position

#### Scenario: A steady position is not pushed again
- **GIVEN** a track that plays without stalling
- **WHEN** the position is compared
- **THEN** clients get no update

#### Scenario: Reading the position does not wait for a busy backend
- **GIVEN** the backend of the current track is busy with a slow search
- **WHEN** the state is read
- **THEN** the state arrives and core answers other calls while the search is still running

### Requirement: Clients see when Mopidy does not answer
The system SHALL answer a new client immediately from the last known state. Before any state is known the snapshot SHALL say so, and a full snapshot SHALL follow. When Mopidy has not answered a state read for 5 seconds, clients SHALL be told that it is busy, and told again when it answers.

#### Scenario: A client that connects while core is blocked gets the last known state
- **GIVEN** the state is known and core is blocked by another client's search
- **WHEN** a client connects
- **THEN** it gets a complete snapshot while core is still blocked

#### Scenario: A client that connects before any state is known is told to wait
- **GIVEN** core has been blocked since Mopidy Coffee started
- **WHEN** a client connects
- **THEN** its first message is a snapshot without state
- **AND** it gets a snapshot with the complete state once core answers

#### Scenario: Clients are told when Mopidy is busy and when it recovers
- **GIVEN** a connected client
- **WHEN** core does not answer a state read for 5 seconds and answers later
- **THEN** the client gets an update that says Mopidy is busy
- **AND** later an update that says it is not

### Requirement: State does not depend on the start order
Mopidy starts the web server and the event listener separately. The pushed state SHALL be complete and live whichever starts first. While clients are connected, a missing or stopped listener SHALL delay changes by at most 10 seconds when Mopidy answers.

#### Scenario: State is live when the web server starts first
- **GIVEN** the web server starts before the event listener, and the queue changes in between
- **WHEN** a client connects after both have started and the queue changes again
- **THEN** the client has both changes

#### Scenario: State is live when the listener starts first
- **GIVEN** the event listener starts before the web server, and the queue changes in between
- **WHEN** a client connects after both have started and the queue changes again
- **THEN** the client has both changes

#### Scenario: Changes still arrive when the listener has stopped
- **GIVEN** a connected client and an event listener that has stopped
- **WHEN** the queue changes
- **THEN** the client gets the change with the next periodic read

#### Scenario: Events after the web server has stopped are harmless
- **GIVEN** the web server has stopped and the event listener is still running
- **WHEN** Mopidy reports an event
- **THEN** the listener keeps running and nothing is raised

### Requirement: A slow client costs bounded memory
For each client the system SHALL keep at most one unsent message and a note of which sections changed since. A client that does not accept a message for 10 seconds SHALL be disconnected.

#### Scenario: A slow client gets only the latest state
- **GIVEN** a client that has not finished reading a message
- **WHEN** the queue changes 40 times before it reads on
- **THEN** its next message contains the latest queue, once

#### Scenario: A client that stops reading is disconnected
- **WHEN** a client does not accept a message for 10 seconds
- **THEN** its connection is closed and nothing is kept for it
- **AND** other clients got their messages without delay

#### Scenario: A client that leaves is forgotten
- **WHEN** a client closes its connection
- **THEN** the server stops sending to it and keeps nothing for it

### Requirement: Silent connections are recognisable
The system SHALL send a ping message when a connection has been silent for 15 seconds, so that clients and proxies can tell a quiet connection from a dead one.

#### Scenario: A quiet connection gets pings
- **WHEN** nothing changes for 15 seconds
- **THEN** the client gets a ping message
