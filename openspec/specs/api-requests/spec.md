# api-requests Specification

## Purpose

Sets the rules shared by every request that changes something: who may send it, what it must look like, how it fails, and what a timeout means for the user.

## Requirements

### Requirement: Other websites cannot send commands
For every method except GET and HEAD the system SHALL reject a request whose `Origin` header is not the request's own host and not listed in Mopidy's `http/allowed_origins`, with status 403 and code `forbidden_origin`. A request without `Origin` does not come from a browser page and SHALL be accepted. The check SHALL also apply when `http/csrf_protection` is off.

#### Scenario: A command from the same origin is accepted
- **WHEN** a command has an `Origin` whose host and port equal the `Host` header, in any letter case
- **THEN** it is carried out

#### Scenario: A command from another website is rejected
- **WHEN** a command has the `Origin` of another host or port
- **THEN** the response is 403 with code `forbidden_origin` and a message that names `http/allowed_origins`
- **AND** nothing is sent to Mopidy

#### Scenario: A command from an allowed origin is accepted
- **GIVEN** `http/allowed_origins` contains `music.example`
- **WHEN** a command has the `Origin` `https://music.example` and another `Host`, as behind a reverse proxy
- **THEN** it is carried out

#### Scenario: A command without an origin is accepted
- **WHEN** a command has no `Origin` header
- **THEN** it is carried out

#### Scenario: A command with a null origin is rejected
- **WHEN** a command has the `Origin` `null` or one without a host
- **THEN** the response is 403 with code `forbidden_origin`

#### Scenario: A preflight request grants nothing
- **WHEN** a browser on another website asks for permission with an OPTIONS request
- **THEN** the response has no `Access-Control-Allow-Origin` header and no success status

### Requirement: Commands are JSON objects
A command SHALL have the content type `application/json` and a JSON object of at most 1 MiB as its body. Anything else SHALL be rejected before Mopidy is involved.

#### Scenario: A command that is not JSON is rejected
- **WHEN** a command has another content type, or none
- **THEN** the response is 415 with code `unsupported_media_type`

#### Scenario: A command with a charset is accepted
- **WHEN** a command has the content type `application/json; charset=utf-8`
- **THEN** it is carried out

#### Scenario: A command with a malformed body is rejected
- **WHEN** the body is empty, not valid JSON, or not an object
- **THEN** the response is 400 with code `invalid_request`

#### Scenario: A command with an oversized body is rejected
- **WHEN** the body is larger than 1 MiB
- **THEN** the response is 413 with code `body_too_large`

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

### Requirement: A command timeout says what happened
A command SHALL be answered within 15 seconds. When Mopidy did not answer, the response SHALL be 504 with code `mopidy_timeout`, and `sent` SHALL tell whether the command may still take effect.

#### Scenario: A command that never reached Mopidy did not happen
- **GIVEN** Mopidy is occupied with an earlier call
- **WHEN** a command times out before it was sent
- **THEN** the response is 504 with `sent` false
- **AND** the command does not take effect later

#### Scenario: A command that Mopidy is still working on may happen
- **WHEN** a command was sent and Mopidy does not answer in time
- **THEN** the response is 504 with `sent` true

#### Scenario: A command continues when its client leaves
- **WHEN** the client disconnects before Mopidy has answered
- **THEN** the command is still carried out, and no error is logged
