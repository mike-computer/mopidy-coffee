# queue-adding

## ADDED Requirements

### Requirement: A stored playlist can be added
With `playlist` set to true, `POST <path>/api/queue/add` SHALL add the songs of the stored playlist that `uri` names, as the opened playlist lists them, under the same rules as an album. A song whose details are not known within 5 seconds SHALL be added with the title that the playlist gives it.

#### Scenario: A stored playlist is added in its own order
- **GIVEN** a playlist with songs of two sources, one of them twice, and two different songs with the same title, artist and length
- **WHEN** it is added at `end`, `next` or `now`
- **THEN** each address is added once, in the order of the playlist, with the title, artists and length that its source knows

#### Scenario: Only the first 500 songs of a playlist are added
- **WHEN** a playlist with 1,000 songs is added
- **THEN** its first 500 are in the queue

#### Scenario: A playlist is added although a source is stuck
- **GIVEN** a playlist with songs of two sources, one of which does not answer
- **WHEN** the playlist is added
- **THEN** all songs are added, those of the stuck source with only their titles, and other sessions can change the volume meanwhile

#### Scenario: A playlist that is gone is not found
- **WHEN** a playlist is added that is empty, that no longer exists, or whose address belongs to no source with playlists
- **THEN** the response is 404 with code `not_found`, and the queue is unchanged

#### Scenario: A playlist that cannot be read adds nothing
- **WHEN** the source of the playlist itself raises, or does not answer within 10 seconds
- **THEN** the response is 502 with code `mopidy_error`, or 504 with code `mopidy_timeout`, and the queue is unchanged

## MODIFIED Requirements

### Requirement: A failed addition adds nothing or says that it may
The command SHALL follow the rules of all commands (JSON, `Origin`, stable codes, 15 seconds). When the lookup fails or takes longer than 10 seconds, nothing SHALL be added, also not later. For the details of the songs in a stored playlist, this SHALL NOT apply: their titles are enough.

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
