# queue-adding

## ADDED Requirements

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
