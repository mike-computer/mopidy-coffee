# Spec Delta

## MODIFIED Requirements

### Requirement: Long queues stay fast
The page SHALL stay responsive with 1,000 queue entries. It SHALL lay out only the entries near the visible part, and a change of track SHALL only update the entries whose state or waiting time changes.

#### Scenario: Only visible entries are laid out
- **GIVEN** a queue of 1,000 entries
- **WHEN** it is shown
- **THEN** fewer than 100 entries are laid out, and the last one is shown correctly after scrolling to the end

#### Scenario: A new track updates only the entries that changed
- **GIVEN** a queue of 1,000 entries
- **WHEN** the next entry becomes the current one
- **THEN** no more than three entries are changed in the page, apart from waiting times

#### Scenario: The passing time does not touch the queue
- **GIVEN** a playing track and a queue of 1,000 entries
- **WHEN** the position advances
- **THEN** nothing but waiting times is changed in the entries other than the current one, and those at most every 10 seconds
