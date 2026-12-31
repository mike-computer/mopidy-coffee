## MODIFIED Requirements

### Requirement: The server finds covers
`POST <path>/api/covers` SHALL take 1 to 10 addresses of songs, albums or artists, and answer for each with the ID of its cover, or null when it has none. It SHALL ask only the source that owns an address. An answer SHALL take no longer than 2 seconds once the sources are known; what is not known by then SHALL be left out and be ready for a later request.

#### Scenario: Covers of queued songs are found
- **GIVEN** two songs in the queue, of which one has an image
- **WHEN** a page asks for both covers
- **THEN** the answer has an ID for the first and null for the second

#### Scenario: A source that fails to find covers
- **GIVEN** a source that raises an error, one that cannot find images at all, and an address that no source owns
- **WHEN** a page asks for covers of all three
- **THEN** all are null, and only the first source was asked

#### Scenario: The smallest image that is wide enough is chosen
- **GIVEN** a song with images 64, 300 and 640 px wide
- **WHEN** its cover is loaded
- **THEN** it is the one of 300 px

#### Scenario: A slow source is asked once
- **GIVEN** a source that takes longer than the limit
- **WHEN** a page asks for a cover, gets an answer without it, and asks again after the source has answered
- **THEN** the second answer has the ID, and the source was asked once
- **AND** covers of other sources were in the first answer

#### Scenario: A list of covers that is not valid is rejected
- **WHEN** the list is missing, empty, longer than 10, or holds something other than texts of 1 to 2000 characters
- **THEN** the answer is 400 with the code `invalid_request`

#### Scenario: A cover that a source names as none does not hide the others
- **GIVEN** a source that answers for one of three addresses, and gives nothing usable for the others
- **WHEN** a page asks for all three
- **THEN** the one has an ID, and the others are null
