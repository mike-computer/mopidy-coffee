# frontend-core

## MODIFIED Requirements

### Requirement: Every command has a visible outcome
The frontend SHALL track each command under a name chosen by its control: pending until the server answers, then gone on success, or failed with a reason. A command that was refused because its name is taken SHALL leave no failure, as the control that sent it says so. Only the most recent command of a name SHALL count. Failed SHALL last until the command is sent again or dismissed.

#### Scenario: A command is pending until it is answered
- **WHEN** a command is sent and then answered with success
- **THEN** it is pending in between and has no state afterwards

#### Scenario: A rejected command is shown as failed
- **WHEN** the server answers with a 4xx or 5xx status other than 409, with or without a JSON body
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

#### Scenario: A name that is taken is not a failed command
- **WHEN** the server answers a command with 409
- **THEN** the control that sent it learns that the name is taken, and the command has no state afterwards
