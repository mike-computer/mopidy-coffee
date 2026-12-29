# frontend-core Specification

## Purpose

Gives every template the same live state, connection status, command states and playback position, so that templates only decide how things look.

## Requirements

### Requirement: The page shows live player state
The frontend SHALL replace its whole state with each snapshot and the sections named in each update. Parts of the page SHALL re-render only when the state they use changes.

#### Scenario: An update changes only its sections
- **GIVEN** a snapshot was received
- **WHEN** an update with the mixer section arrives
- **THEN** the mixer has the new value and the other sections are unchanged

#### Scenario: A snapshot replaces everything
- **GIVEN** state from an earlier connection
- **WHEN** a snapshot arrives
- **THEN** nothing of the earlier state remains

#### Scenario: A volume change does not re-render the queue
- **GIVEN** a component that shows the queue and one that shows the volume
- **WHEN** an update with the mixer section arrives
- **THEN** only the volume component renders again

### Requirement: The playback position moves without re-rendering the page
The frontend SHALL advance the position by itself while playing, starting from the last value received and stopping at the track's length. Only the components that show the position SHALL re-render.

#### Scenario: The position advances while playing
- **GIVEN** a playing track at 10 seconds
- **WHEN** 2 seconds pass without a message
- **THEN** the position shown is 12 seconds

#### Scenario: The position stands still while paused
- **GIVEN** a paused track at 10 seconds
- **WHEN** 2 seconds pass
- **THEN** the position shown is 10 seconds and no timer is running

#### Scenario: The position stops at the end of the track
- **GIVEN** a playing track that is 1 second before its end
- **WHEN** 5 seconds pass without a message
- **THEN** the position shown is the track's length

#### Scenario: The moving position does not re-render the queue
- **GIVEN** a component that shows the position and one that shows the queue
- **WHEN** the position advances
- **THEN** the queue component does not render again

### Requirement: The page always has one connection status
The frontend SHALL offer exactly one status: `connecting` before the first snapshot, `waiting` after a snapshot without state, `live`, `busy` when Mopidy does not answer, and `reconnecting` when a visible page has had no working connection for 2 seconds. A connection SHALL count as working from its first snapshot. The last known state SHALL stay available while reconnecting.

#### Scenario: The status follows the first connection
- **WHEN** the page opens, connects while core is blocked, and then gets the complete state
- **THEN** the status is `connecting`, then `waiting`, then `live`

#### Scenario: The status shows that Mopidy is busy
- **GIVEN** the status is `live`
- **WHEN** the server says that Mopidy is busy and later that it is not
- **THEN** the status is `busy` and then `live`, and the player state stays available

#### Scenario: A lost connection keeps the last state
- **GIVEN** the status is `live`
- **WHEN** the connection is lost for 2 seconds
- **THEN** the status is `reconnecting` and the last player state is still available

#### Scenario: A short interruption is not shown
- **GIVEN** the status is `live`
- **WHEN** the connection is lost and a new snapshot arrives within 2 seconds
- **THEN** the status never becomes `reconnecting`

#### Scenario: A server that cannot be reached at first is shown as reconnecting
- **WHEN** the page opens and gets no snapshot for 2 seconds, whether or not the server accepted the connection
- **THEN** the status is `reconnecting` and there is no player state

### Requirement: The connection recovers by itself
The frontend SHALL reconnect after every loss, waiting 1 second at first and up to 10 seconds after repeated failures. It SHALL treat 35 seconds without a message as a loss, and SHALL replace the connection immediately when the device comes back online.

#### Scenario: Repeated failures are retried ever more slowly
- **WHEN** connecting fails repeatedly
- **THEN** the pauses between attempts grow from 1 second to at most 10 seconds
- **AND** they start at 1 second again after a snapshot was received

#### Scenario: An error response from a proxy is retried
- **GIVEN** a reverse proxy that answers 502 while Mopidy restarts
- **WHEN** the browser gives up on the push connection
- **THEN** the frontend opens a new one after the pause

#### Scenario: A silent connection is replaced
- **WHEN** no message arrives for 35 seconds
- **THEN** the frontend closes the connection and opens a new one

#### Scenario: Coming back online reconnects immediately
- **GIVEN** the frontend is waiting before its next attempt
- **WHEN** the browser reports that it is online
- **THEN** a new connection is opened at once

#### Scenario: Coming back online replaces a connection that still seems open
- **GIVEN** a visible page whose connection has not reported an error
- **WHEN** the browser reports that it is online
- **THEN** that connection is closed and a new one is opened at once

#### Scenario: An unreadable message is treated as a lost connection
- **WHEN** a message arrives that does not have the expected shape
- **THEN** it is reported in the console, the state is unchanged, and the frontend reconnects after the pause

### Requirement: Hidden pages hold no connection
Browsers allow six HTTP/1.1 connections per host across all tabs. The frontend SHALL close the push connection when the page becomes hidden and open a new one as soon as it is visible again, keeping the last state in the meantime.

#### Scenario: A hidden page closes its connection
- **WHEN** the page becomes hidden
- **THEN** the push connection is closed and no reconnect attempt is made while it is hidden

#### Scenario: A page that becomes visible reconnects at once
- **GIVEN** a hidden page, or one restored from the browser's page cache
- **WHEN** it becomes visible
- **THEN** a new connection is opened immediately, and the last state is shown until its snapshot arrives

#### Scenario: A page that becomes visible keeps its status at first
- **GIVEN** a page that was hidden for a minute while its status was `live`
- **WHEN** it becomes visible and its snapshot takes 3 seconds
- **THEN** the status stays `live` for 2 seconds, then is `reconnecting`, and is `live` again with the snapshot

### Requirement: The page and the server run the same version
Each snapshot SHALL contain the server's version. When it differs from the version of the first snapshot, the frontend SHALL reload the page. It SHALL compare the versions before it reads anything else in the snapshot.

#### Scenario: A page that is open during an upgrade reloads
- **GIVEN** a page that got its first snapshot from version 0.1.0
- **WHEN** a snapshot from version 0.2.0 arrives
- **THEN** the page reloads once

#### Scenario: A page reloads when the new version's snapshot is unreadable
- **GIVEN** a page that got its first snapshot from version 0.1.0
- **WHEN** a snapshot from version 0.2.0 arrives whose state has another shape
- **THEN** the page reloads once and does not try to reconnect

#### Scenario: A reconnect to the same version does not reload
- **WHEN** a snapshot with the same version arrives
- **THEN** the page does not reload

### Requirement: Every command has a visible outcome
The frontend SHALL track each command under a name chosen by its control: pending until the server answers, then gone on success, or failed with a reason. Only the most recent command of a name SHALL count. Failed SHALL last until the command is sent again or dismissed.

#### Scenario: A command is pending until it is answered
- **WHEN** a command is sent and then answered with success
- **THEN** it is pending in between and has no state afterwards

#### Scenario: A rejected command is shown as failed
- **WHEN** the server answers with a 4xx or 5xx status, with or without a JSON body
- **THEN** the command has failed with the reason `failed`

#### Scenario: A command that Mopidy did not get is shown as not done
- **WHEN** the server answers 504 with `sent` false
- **THEN** the command has failed with the reason `not-done`

#### Scenario: A command that may still happen is shown as uncertain
- **WHEN** the server answers 504 with `sent` true, or does not answer within 20 seconds, or the network fails
- **THEN** the command has failed with the reason `uncertain`

#### Scenario: An older answer does not overwrite a newer command
- **GIVEN** two commands of the same name were sent
- **WHEN** the first one fails while the second is pending
- **THEN** the name is still pending

#### Scenario: A failed command can be dismissed
- **GIVEN** a failed command
- **WHEN** it is dismissed
- **THEN** it has no state

### Requirement: The placeholder page proves the core works
Until templates exist, the page SHALL show as plain text the connection status, the current track with its position, and the number of queued songs. The status SHALL be announced to screen readers.

#### Scenario: The placeholder page shows live state
- **GIVEN** a track is playing and three songs are queued
- **WHEN** the page is live
- **THEN** it shows the track's title and artists, the position and "3 songs in the queue"

#### Scenario: The placeholder page is accessible in every status
- **WHEN** the page is shown in each of the five statuses
- **THEN** the automated accessibility check finds no violations

#### Scenario: The placeholder page explains missing state
- **WHEN** the status is `connecting`, `waiting`, `busy` or `reconnecting`
- **THEN** a status region says so in words
- **AND** an empty queue is shown as "The queue is empty"
