## MODIFIED Requirements

### Requirement: Failed commands are explained
Every template SHALL show the newest failed command in words, whole also with a large default font, in every view, without covering a control or moving other parts, and announce it to screen readers. It SHALL stay until the user dismisses it or sends the command again. While the connection status is not live, the status SHALL be shown instead, and the failure afterwards. An offer to undo SHALL wait until neither is shown, and then have its whole time.

#### Scenario: A failed command is explained until it is dismissed
- **GIVEN** the page is live
- **WHEN** a command fails, was not done, or stays without an answer
- **THEN** a message in words says which of the three happened
- **AND** it is gone after the user activates "Dismiss"

#### Scenario: A connection problem is shown before a failed command
- **GIVEN** a failed command is shown
- **WHEN** the connection is lost and comes back
- **THEN** "Reconnecting…" is shown in its place, and then the failed command again

#### Scenario: A failure is shown before an offer to undo
- **GIVEN** "Song removed" is offered to be undone
- **WHEN** another command fails and the user activates "Dismiss"
- **THEN** the failure is shown in its place, and then the offer again

#### Scenario: An offer to undo waits behind a failure
- **GIVEN** a failed command is shown
- **WHEN** the queue is cleared, and the failure is dismissed a minute later
- **THEN** "Undo" is offered for 20 seconds
