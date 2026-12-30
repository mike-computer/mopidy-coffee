# Spec Delta

## MODIFIED Requirements

### Requirement: Playback can be controlled over the API
The server SHALL accept `POST <path>/api/playback/play`, `pause`, `next`, `previous` and `seek`, and answer 204 when Mopidy has carried the command out. Next and previous SHALL start playing the song they go to. In random mode, next SHALL go to another song than the current one while the queue has one. Invalid values SHALL be answered with 400, and a command that Mopidy refuses with 502 and the code `mopidy_error`.

#### Scenario: Play and pause
- **GIVEN** a queue of three songs, stopped
- **WHEN** play, pause and play are sent
- **THEN** the first song plays, pauses, and goes on from where it was

#### Scenario: Two people press play together
- **GIVEN** a song that is playing at 0:07
- **WHEN** a play command arrives
- **THEN** it is answered 204 and the song plays on from 0:07

#### Scenario: Play works after a pause without a song
- **GIVEN** the last song has ended, and a pause has arrived after it
- **WHEN** play is sent
- **THEN** the first song plays

#### Scenario: Next and previous play the neighbouring song
- **GIVEN** the second of three songs is paused
- **WHEN** next is sent, and then previous twice
- **THEN** the third, the second and the first song play in turn

#### Scenario: Next in random mode goes to another song
- **GIVEN** random mode is on, the first song is playing, and Mopidy's new random order begins with it
- **WHEN** next is sent
- **THEN** another song of the queue plays

#### Scenario: Next at the last song ends playback
- **GIVEN** the last song is playing
- **WHEN** next is sent
- **THEN** playback stops, no song is current and the queue is unchanged
- **AND** play starts the first song

#### Scenario: Previous at the first song starts it again
- **GIVEN** the first song is playing at 0:09
- **WHEN** previous is sent
- **THEN** it plays from the start

#### Scenario: Previous keeps the song when consume is on
- **GIVEN** consume is on and the first of three songs is paused at 0:09
- **WHEN** previous is sent
- **THEN** the song plays from the start and all three songs are still in the queue

#### Scenario: Next ends playback when the last song cannot be played
- **GIVEN** next was sent, the last song cannot be played, and Mopidy still reports the song before it
- **WHEN** next is sent again for the same song more than 5 seconds after the answer
- **THEN** playback stops, no song is current, and play starts the first song

#### Scenario: Commands wait for a slow song
- **GIVEN** a next command that is waiting for a slow backend
- **WHEN** a second next for the same song and a volume command arrive meanwhile
- **THEN** all three are answered 204 and one song is skipped

#### Scenario: Seeking moves the position
- **GIVEN** a song of 100 seconds is playing
- **WHEN** seek is sent with `positionMs` 70000
- **THEN** it plays on from 1:10

#### Scenario: Invalid playback commands are rejected
- **WHEN** next is sent without a `tlid`, or seek with a negative number, a text or `true`
- **THEN** the answer is 400 with the code `invalid_request`, and nothing changes
