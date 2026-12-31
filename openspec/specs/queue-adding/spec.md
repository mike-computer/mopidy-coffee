# queue-adding Specification

## Purpose

Puts songs, albums, playlists and links into the shared queue, without losing what others have queued and without holding up anybody while a source is slow.

## Requirements

### Requirement: Songs can be added to the queue
`POST <path>/api/queue/add` SHALL add the song, or all songs of the album, playlist or link, that `uri` names. `at` SHALL say where: `now` (after the current song, and play it), `next` (after the current song) or `end`. Without a current song, the place after it SHALL be the beginning of the queue. Only `now` SHALL start playback while songs wait.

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
- **GIVEN** nothing plays, and the queue has songs that nobody has heard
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

### Requirement: The songs of a folder can be added together
With `folder` set to true, `POST <path>/api/queue/add` SHALL add the songs directly in the folder that `uri` names, as the opened folder lists them, under the same rules as an album. A folder that lists more than 100 songs SHALL be refused.

#### Scenario: A folder is added in its own order
- **GIVEN** a folder with a subfolder and three songs
- **WHEN** it is added at `end`, `next` or `now`
- **THEN** its three songs stand together in the order of the folder, with their titles and lengths, and nothing of the subfolder is added

#### Scenario: Songs of a folder that look alike are all added
- **GIVEN** a folder with three songs that have different addresses but the same title, artist and length
- **WHEN** it is added
- **THEN** all three are in the queue

#### Scenario: A folder that is open is added while its source is busy
- **GIVEN** a folder was just opened, and its source is now stuck in a search
- **WHEN** the folder is added
- **THEN** its songs are in the queue while the source is still stuck

#### Scenario: A folder with too many songs is refused
- **WHEN** a folder with 101 songs is added
- **THEN** the response is 400 with code `invalid_request`, and the queue is unchanged

#### Scenario: A folder without songs is not found
- **WHEN** a folder is added that is empty, has only subfolders, or whose source has no folders
- **THEN** the response is 404 with code `not_found`, and the queue is unchanged

#### Scenario: A folder that fails adds nothing
- **WHEN** the source raises, or needs more than 10 seconds, while the songs of a folder are looked up
- **THEN** the response is 502 with code `mopidy_error`, or 504 with code `mopidy_timeout`, and the queue is unchanged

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

### Requirement: The administrator can switch off play now and play next
The config values `coffee/play_now` and `coffee/play_next` SHALL say whether songs can be added at `now` and at `next`. Both default to `true`. What is switched off SHALL be refused by the server and SHALL NOT be offered by any page. Adding at `end` SHALL always work.

#### Scenario: What is switched off is refused
- **GIVEN** `coffee/play_now` is `false`
- **WHEN** a song is added at `now`, and then at `next` and at `end`
- **THEN** the first response is 403 with the code `switched_off` and nothing changed, and the other two songs are added

#### Scenario: What is switched off is nowhere to be seen
- **GIVEN** both values are `false`
- **WHEN** a song is unfolded and an album is opened
- **THEN** neither "Play now", "Play next" nor "More" is there

### Requirement: The administrator chooses what a played song does
The config value `coffee/play_again` SHALL be `add` or `jump`, and `add` by default. Every page SHALL follow it. Any other value SHALL be reported by Mopidy as a configuration error.

#### Scenario: The page knows what a played song does
- **WHEN** the page is loaded with the default setting, and with `jump`
- **THEN** it offers to add played songs again, and to go back to them

#### Scenario: An unknown way to play again is reported
- **WHEN** `coffee/play_again` is `now`
- **THEN** the configuration has an error for it

### Requirement: An added song plays when the music has ended
When there is no current song, and no song in the queue waits that nobody has heard, an addition at any place SHALL play the first of the added songs.

#### Scenario: A song added to an empty queue plays
- **GIVEN** an empty queue
- **WHEN** an album is added at `end` or `next`, and then a song by somebody else
- **THEN** the first song of the album plays, and the others wait

#### Scenario: A song added when the music has ended plays
- **GIVEN** a queue that was heard to its end, also in random mode
- **WHEN** a song is added at any of the three places
- **THEN** it plays

#### Scenario: A song added in the last seconds of the music plays
- **GIVEN** the last song of the queue ends in a few seconds, and Mopidy has already found that nothing follows it
- **WHEN** a song is added at `end` or `next`, or a played one is added again, and the last song ends
- **THEN** the added song plays, unless single mode is on

#### Scenario: An added song does not end a silence by itself
- **GIVEN** a song was added while the last song of the queue is on, and that one plays on, or is paused or stopped before or after the addition
- **WHEN** another client removes the last song
- **THEN** the music stays silent

#### Scenario: A song added during a pause waits
- **GIVEN** the last song of the queue is paused, or was stopped by another client
- **WHEN** a song is added at `end` or `next`
- **THEN** it is in the queue, and the music stays silent

### Requirement: Songs to come keep their turn without play now
With `coffee/play_now` set to `false`, the server SHALL refuse to play a song of the queue that is still to come while another one plays or is paused, and no page SHALL offer it. With no song on, and for a played song as `coffee/play_again` says, playing SHALL work.

#### Scenario: A song to come waits where play now is switched off
- **GIVEN** `coffee/play_now` is `false`, a queue of songs a, b, c, d, and b is playing or paused
- **WHEN** play is sent for d
- **THEN** the answer is 403 with the code `switched_off`, and nothing changes
- **AND** play for b goes on, and when playback is stopped, play for c works

#### Scenario: A song to come has no play button where play now is switched off
- **GIVEN** `coffee/play_now` is `false`, and the second of four songs is playing or paused
- **THEN** the third and the fourth have no "Play", and Enter on them sends nothing
- **AND** they have it when no song is current, or playback is stopped
