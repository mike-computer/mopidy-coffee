# Spec Delta

## MODIFIED Requirements

### Requirement: The queue opens at the current song
A queue can begin with many played songs. When the queue is opened, the current entry SHALL be shown near the top of it. A queue that is always open beside the player SHALL do this when it first arrives. Where the queue is a part of the page below the player, the page SHALL open at the player, and the count in the queue's heading SHALL be a control that shows the current entry. The queue SHALL NOT move by itself at any other time; it MAY follow an entry that the user moves.

#### Scenario: The queue opens at the current song
- **GIVEN** a queue of 60 songs of which the 51st is current
- **WHEN** the queue is opened with the control for it, or first arrives where it is always open
- **THEN** the current entry is visible near the top of the queue, with the words that name it where the template shows them, and the focus stays where opening put it
- **AND** after the user scrolls, a new track or queue does not move the list
- **AND** using the control again shows the current entry again, also when the address already is `#/queue`
- **AND** where the queue is below the player, the page opens at the player until the control is used
- **AND** after a time without a player state, a queue that is always open shows the current entry again

### Requirement: The connection status is always visible
Every template SHALL say in words when it is connecting, waiting for Mopidy, busy or reconnecting, in every view, and announce it to screen readers. While live it SHALL show no message about the connection. The last known state SHALL stay visible, and the message SHALL NOT move other parts of the page.

#### Scenario: Each connection problem is said in words
- **WHEN** the status is `connecting`, `waiting`, `busy` or `reconnecting`
- **THEN** a status region contains "Connecting…", "Waiting for Mopidy…", "Mopidy is busy" or "Reconnecting…"
- **AND** it is empty when the status is `live`, no command has failed and nothing can be undone

#### Scenario: A lost connection keeps the last track and queue
- **GIVEN** a track and a queue are shown
- **WHEN** the status becomes `reconnecting`
- **THEN** both are still shown, next to the message

#### Scenario: The page is complete before any state is known
- **GIVEN** no player state was received yet
- **WHEN** the page is shown
- **THEN** it shows the template's frame and the status, and claims neither an empty queue nor that nothing is playing

### Requirement: Failed commands are explained
Every template SHALL show the newest failed command in words, whole also with a large default font, in every view, without covering a control or moving other parts, and announce it to screen readers. It SHALL stay until the user dismisses it or sends the command again. While the connection status is not live, the status SHALL be shown instead, and the failure afterwards. An offer to undo SHALL wait until neither is shown.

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
