# mopidy-bridge Specification

## Purpose

Guarantees how the extension waits for Mopidy, so that a slow or stuck part of Mopidy never freezes the web server, another session or another part of Mopidy.

## Requirements

### Requirement: Waiting never blocks the web server
The system SHALL wait for Mopidy's core, audio and backends only outside the web server's event loop.

#### Scenario: The web server answers while core is blocked
- **GIVEN** core is blocked by another client's slow library search
- **AND** a request that needs core is waiting
- **WHEN** a client requests the version endpoint
- **THEN** it is answered while core is still blocked

### Requirement: Every wait ends within its timeout
A caller SHALL get the result, the error raised by Mopidy, or a timeout. The timeout SHALL cover the whole wait, including the time before the call was sent, and SHALL say whether the call was already sent to Mopidy. A call SHALL be allowed to have no timeout only when everyone who waits for its answer has a limit of their own.

#### Scenario: A result arrives within the timeout
- **WHEN** Mopidy answers in time
- **THEN** the caller gets the result

#### Scenario: An error raised by Mopidy reaches the caller
- **WHEN** the called method raises, or the called actor has stopped
- **THEN** the caller gets that error before the timeout

#### Scenario: A call that was sent times out as sent
- **GIVEN** an actor that does not answer
- **WHEN** the timeout of the call it is working on expires
- **THEN** the caller gets a timeout that says the call was sent and may still take effect

#### Scenario: A call without a timeout waits until the actor answers
- **GIVEN** an actor that is stuck in a call that has no timeout
- **WHEN** the actor answers at last
- **THEN** the caller gets the result

### Requirement: One call at a time per actor
The system SHALL have at most one unanswered call per actor. The actor SHALL count as occupied until it really answers, also after the caller's timeout. Later calls SHALL wait in the extension, in order, and not in the actor's mailbox.

#### Scenario: An actor stays occupied after a timeout
- **GIVEN** a call to an actor has timed out and the actor is still working on it
- **WHEN** another call to the same actor is made
- **THEN** it is sent only after the actor has answered the first one
- **AND** the late answer of the first call is discarded

### Requirement: Calls that were not sent can be withdrawn
When a waiting call times out or its caller is cancelled before the call was sent, the system SHALL withdraw it, and it SHALL never reach Mopidy.

#### Scenario: A call that times out before it was sent never happens
- **GIVEN** an occupied actor and a second call waiting for it
- **WHEN** the second call times out and the actor becomes free afterwards
- **THEN** the timeout says the call was not sent
- **AND** the second call never reaches the actor

#### Scenario: A call cancelled before it was sent never happens
- **GIVEN** an occupied actor and a second call waiting for it
- **WHEN** the caller of the second call is cancelled and the actor becomes free afterwards
- **THEN** the second call never reaches the actor

### Requirement: A stuck actor occupies one thread
Waiting for one actor SHALL occupy at most one thread, however many calls are waiting, and SHALL NOT delay calls to other actors.

#### Scenario: A stuck backend delays neither core nor other backends
- **GIVEN** a backend that does not answer and several calls waiting for it
- **WHEN** core and another backend are called
- **THEN** both answer while the first backend is still stuck
- **AND** the waiting calls occupy one thread
