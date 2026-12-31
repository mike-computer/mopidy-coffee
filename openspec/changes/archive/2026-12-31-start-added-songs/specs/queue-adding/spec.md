## MODIFIED Requirements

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

## ADDED Requirements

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
