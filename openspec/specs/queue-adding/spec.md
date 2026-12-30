# queue-adding Specification

## Purpose

Puts songs, albums, playlists and links into the shared queue, without losing what others have queued and without holding up anybody while a source is slow.

## Requirements

### Requirement: Songs can be added to the queue
`POST <path>/api/queue/add` SHALL add the song, or all songs of the album, playlist or link, that `uri` names. `at` SHALL say where: `now` (after the current song, and play it), `next` (after the current song) or `end`. Without a current song, the place after it SHALL be the beginning of the queue. Only `now` SHALL start playback.

#### Scenario: A song is added to the end
- **GIVEN** a queue of two songs, the first of which is playing
- **WHEN** a song is added at `end`
- **THEN** the response is 204, the song is the last of the queue, and the first one still plays

#### Scenario: A song is played next
- **GIVEN** a queue of two songs, the first of which is playing
- **WHEN** a song is added at `next`
- **THEN** it is second in the queue, and the first one still plays

#### Scenario: A song is played now
- **GIVEN** a queue of two songs, the first of which is playing
- **WHEN** a song is added at `now`
- **THEN** it is second in the queue and plays
- **AND** the other songs are still in the queue, in their order

#### Scenario: An album is added in its own order
- **WHEN** an album or playlist is added at `end`, `next` or `now`
- **THEN** its songs stand together in the order in which the opened album lists them
- **AND** with `now` the first of them plays

#### Scenario: A song that an album lists once is added once
- **GIVEN** an album or playlist in which a source returns the same song several times
- **WHEN** it is added
- **THEN** as many songs are added as the opened album shows

#### Scenario: A link is added like the songs it leads to
- **WHEN** `uri` is a web link that a source can open
- **THEN** the songs that a search for this link lists are added

#### Scenario: Adding does not start playback
- **GIVEN** nothing is playing
- **WHEN** a song is added at `end` or `next`
- **THEN** it is in the queue and nothing plays

#### Scenario: The song pressed last is next
- **WHEN** two songs are added at `next`, one after the other
- **THEN** the second one comes first

#### Scenario: A song added in the last seconds of another is not skipped
Mopidy chooses the following song some seconds before the current one ends.
- **GIVEN** a song that ends in 3 seconds, and one after it
- **WHEN** a song is added at `next`
- **THEN** it stands after the one that Mopidy has already chosen

### Requirement: Adding never loses a song of somebody else
Adding SHALL NOT remove or reorder entries, also when several people add at the same time.

#### Scenario: Several people press play now together
- **GIVEN** a queue with a playing song
- **WHEN** five songs are added at `now` at the same time
- **THEN** all five and all earlier songs are in the queue, the earlier ones in their order
- **AND** one of the five plays

### Requirement: Adding holds up nobody
The system SHALL look songs up in their source before it involves core. A song that a search or an opened album has listed in the last minutes SHALL be added without asking its source again.

#### Scenario: A slow lookup holds up nobody
- **GIVEN** a source that does not answer
- **WHEN** one of its songs that is not known yet is added
- **THEN** other sessions can change the volume and add songs of other sources meanwhile

#### Scenario: A song that was just found is added while its source is busy
- **GIVEN** a search has listed a song, and its source is now stuck in another search
- **WHEN** the song is added
- **THEN** it is in the queue while the source is still stuck

### Requirement: A failed addition adds nothing or says that it may
The command SHALL follow the rules of all commands (JSON, `Origin`, stable codes, 15 seconds). When the lookup fails or takes longer than 10 seconds, nothing SHALL be added, also not later.

#### Scenario: An invalid addition is rejected
- **WHEN** `uri` is missing, empty, longer than 2,000 characters or not a text, or `at` is not one of the three places
- **THEN** the response is 400 with code `invalid_request`, and no source is asked

#### Scenario: A song that does not exist is not found
- **WHEN** no source owns the URI, or its source finds nothing for it
- **THEN** the response is 404 with code `not_found`, and the queue is unchanged

#### Scenario: A source that fails adds nothing
- **WHEN** the source raises during the lookup
- **THEN** the response is 502 with code `mopidy_error`, and the queue is unchanged

#### Scenario: A lookup that takes too long adds nothing
- **WHEN** the source has not answered within the limit
- **THEN** the response is 504 with code `mopidy_timeout` and `sent` false
- **AND** the queue is unchanged, also after the source has answered
- **AND** adding the song again then works without asking the source
