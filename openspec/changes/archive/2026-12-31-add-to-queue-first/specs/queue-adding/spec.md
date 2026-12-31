## ADDED Requirements

### Requirement: The administrator can switch off play now and play next
The config values `coffee/play_now` and `coffee/play_next` SHALL say whether songs can be added at `now` and at `next`. Both default to `true`. What is switched off SHALL be refused by the server and SHALL NOT be offered by any page. Adding at `end`, and playing a song that is in the queue already, SHALL always work.

#### Scenario: What is switched off is refused
- **GIVEN** `coffee/play_now` is `false`
- **WHEN** a song is added at `now`, and then at `next` and at `end`
- **THEN** the first response is 403 with the code `switched_off` and nothing changed, and the other two songs are added

#### Scenario: What is switched off is nowhere to be seen
- **GIVEN** both values are `false`
- **WHEN** a song is unfolded and an album is opened
- **THEN** neither "Play now", "Play next" nor "More" is there
