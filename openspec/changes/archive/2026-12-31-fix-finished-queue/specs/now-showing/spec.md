## ADDED Requirements

### Requirement: What was heard stays marked as played
After the last song has ended, everything up to the entry heard last SHALL stay recognisable as played, on every device and after a reload, and what follows it SHALL be shown as next.

#### Scenario: A song added to a finished queue is the only one to come
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** a third song is added
- **THEN** the two are shown as played, and only the third as next
