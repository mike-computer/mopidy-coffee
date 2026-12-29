# Spec Delta

## MODIFIED Requirements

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
