# state-push Specification

## Purpose

Keeps every connected client showing the same, current player state: what is playing, volume, playback modes and the queue, also after reconnecting and while Mopidy is busy.

## Requirements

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

### Requirement: Periodic reads never make core wait
The system SHALL read playback, options and queue every 5 seconds while clients are connected. It SHALL NOT include the mixer, because core waits for the mixer, which may wait for the audio output. The mixer SHALL be read only after a mixer event, when the listener starts, on the first load, and when the number of clients rises from zero.

#### Scenario: A stuck audio output does not make core wait
- **GIVEN** a connected client, and a mixer and an audio output that have stopped answering
- **WHEN** the periodic read runs
- **THEN** the mixer is not asked and core answers other calls without delay

#### Scenario: The first client gets the current volume
- **GIVEN** no client is connected and the volume changed without an event
- **WHEN** a client connects
- **THEN** it gets the new volume, in its snapshot or in an update

#### Scenario: A mixer that is always too slow is left alone
- **GIVEN** a mixer that takes longer than 5 seconds for every answer
- **WHEN** two reads that reached it have timed out
- **THEN** volume and mute keep their last values, or are `null`, and the mixer is not asked again until the next reason to read it

### Requirement: State does not depend on the start order
Mopidy starts the web server and the event listener separately. The pushed state SHALL be complete and live whichever starts first. While clients are connected and Mopidy answers, a missing or stopped listener SHALL delay changes of playback, options and queue by at most 10 seconds.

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
- **WHEN** playback, an option or the queue changes
- **THEN** the client gets the change with the next periodic read

#### Scenario: Events after the web server has stopped are harmless
- **GIVEN** the web server has stopped and the event listener is still running
- **WHEN** Mopidy reports an event
- **THEN** the listener keeps running and nothing is raised

### Requirement: A slow client costs bounded memory
For each client the system SHALL keep at most one unsent message and a note of which sections changed since. A client that does not accept a message for 30 seconds SHALL be disconnected.

#### Scenario: A slow client gets only the latest state
- **GIVEN** a client that has not finished reading a message
- **WHEN** the queue changes 40 times before it reads on
- **THEN** its next message contains the latest queue, once

#### Scenario: A client on a slow connection is not cut off
- **WHEN** a client needs 20 seconds to accept a message
- **THEN** it stays connected and gets the latest state next

#### Scenario: A client that stops reading is disconnected
- **WHEN** a client does not accept a message for 30 seconds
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

### Requirement: A song names the addresses of its artists and album
Every queue entry, the current song and every song in a search SHALL carry the address of its album and those of its artists, in the order of the artists' names, as far as its source gives them. What has no address SHALL be left out, so that a long queue does not grow for nothing.

#### Scenario: A song with addresses sends them
- **GIVEN** a queued song whose album has an address, and of whose two artists the second by name has one
- **WHEN** a client connects
- **THEN** the entry has the album's address, and for the artists nothing and an address, in this order

#### Scenario: A song without addresses is sent as before
- **GIVEN** a queued song whose album and artists have only names
- **WHEN** a client connects
- **THEN** the entry has no fields for addresses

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
