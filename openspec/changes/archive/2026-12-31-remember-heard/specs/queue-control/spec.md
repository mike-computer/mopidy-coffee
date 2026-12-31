## ADDED Requirements

### Requirement: What was heard survives a restart
When Mopidy restores its queue after a restart, the entry that was heard last SHALL still be remembered. A queue that is not the restored one SHALL count as not heard. A file that cannot be read or written SHALL stop nothing.

#### Scenario: A restored queue is still heard
- **GIVEN** a queue that was heard to its end, and a song that another client has added since
- **WHEN** Mopidy restarts and restores it, and somebody presses play
- **THEN** the added song plays

#### Scenario: A song added to a restored queue plays
- **GIVEN** a queue that was heard to its end before the restart
- **WHEN** a song is added
- **THEN** it plays, as in every queue whose music has ended

#### Scenario: Songs that were heard stay played after a restart
- **GIVEN** a queue of two songs that was heard to its end
- **WHEN** Mopidy restarts and restores it, and a page is opened
- **THEN** both songs are shown as played

#### Scenario: A new queue is not taken for the old one
- **GIVEN** a queue that was heard to its end, and a Mopidy that does not restore it
- **WHEN** after the restart songs are added that get the same ids, also the same songs
- **THEN** none of them counts as heard

#### Scenario: A damaged file is as if nothing was heard
- **WHEN** the file is empty, holds something else, or cannot be read or written
- **THEN** the page and all commands work, and what is heard from then on is remembered until the next restart
