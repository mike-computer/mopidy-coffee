# search-engine

## MODIFIED Requirements

### Requirement: The same question is asked once
Identical calls SHALL be shared while they wait or run. Answers SHALL be kept for 5 minutes within a fixed size, except failures and empty ones, because backends often answer with nothing when they have failed, and except the stored playlists and what is in them, which anybody may change at any time.

#### Scenario: Identical searches share one call
- **WHEN** several sessions search for texts that differ only in case or spaces
- **THEN** each source is asked once and all sessions get the results

#### Scenario: One of two identical searches can leave
- **GIVEN** two sessions wait for the same call
- **WHEN** one of them disconnects
- **THEN** the other one gets its results

#### Scenario: A repeated search is answered from the cache
- **WHEN** a text is searched again within 5 minutes
- **THEN** the results arrive without asking the source

#### Scenario: Failures and empty answers are asked for again
- **GIVEN** a source has failed or found nothing
- **WHEN** the text is searched again
- **THEN** the source is asked again

#### Scenario: A retry after a timeout gets the late answer
- **GIVEN** a search has timed out while the source was working on it
- **WHEN** the source answers and the text is searched again
- **THEN** the results arrive without asking the source again

#### Scenario: Old and excess answers are forgotten
- **WHEN** an answer is older than 5 minutes, or newer answers need its place
- **THEN** the source is asked again

#### Scenario: A stored playlist is read anew every time
- **GIVEN** the playlists were listed and one of them was opened
- **WHEN** another program adds a playlist and changes the opened one, and both are asked for again
- **THEN** the new playlist is listed, and the opened one has its new songs
