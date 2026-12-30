# Spec Delta

## MODIFIED Requirements

### Requirement: Failures have a stable code
Every error response of the API SHALL be a JSON object with a `code` for programs and a `message` for people. Internal details SHALL be logged and not sent.

#### Scenario: A successful command has an empty response
- **WHEN** Mopidy has carried out a command that has nothing to tell
- **THEN** the response is 204 without a body
- **AND** a command that has an answer responds 200 with a JSON object

#### Scenario: A command that Mopidy rejects is reported
- **WHEN** Mopidy raises an error for a command
- **THEN** the response is 502 with code `mopidy_error`
- **AND** the error is logged and its text is not in the response

#### Scenario: An unexpected error is reported as JSON
- **WHEN** a handler fails unexpectedly, or does not support the method
- **THEN** the response is JSON with code `internal_server_error` or `method_not_allowed`
