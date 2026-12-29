# web-path Specification

## Purpose

Defines where Mopidy Coffee is served on Mopidy's web server, how an administrator changes that path, and that other web clients stay reachable whatever the path is.

## Requirements

### Requirement: The web path is configurable
The system SHALL serve the web client at the path given by the config value `coffee/path`, which defaults to `/`. The page SHALL be at that path with a trailing slash, its files below `assets/` and its API below `api/` under the same path.

#### Scenario: The page is served at the root by default
- **GIVEN** a configuration that does not set `coffee/path`
- **WHEN** a browser requests `/`
- **THEN** the response is the web client's page
- **AND** `/assets/<file>` and `/api/version` answer as well

#### Scenario: The page is served at a custom path
- **GIVEN** `coffee/path` is `/party`
- **WHEN** a browser requests `/party/`, `/party/assets/<file>` and `/party/api/version`
- **THEN** each of them answers with the page, the file and the version

#### Scenario: The page is served at a nested path
- **GIVEN** `coffee/path` is `/party/box`
- **WHEN** a browser requests `/party/box/`, `/party/box/assets/<file>` and `/party/box/api/version`
- **THEN** each of them answers with the page, the file and the version

#### Scenario: A path without its trailing slash redirects to the page
- **GIVEN** `coffee/path` is `/party`
- **WHEN** a browser requests `/party`
- **THEN** it is redirected to `/party/` with a temporary redirect

### Requirement: The web path is normalised and validated
The system SHALL accept a path with or without leading and trailing slashes. Each segment MUST consist of letters, digits, `.`, `_`, `~` or `-`, and MUST NOT be `.` or `..`. The path MUST NOT be `/mopidy` or below it. Any other value SHALL be reported as a configuration error of `coffee/path`.

#### Scenario: Equivalent spellings of a path are the same path
- **WHEN** `coffee/path` is `party`, `/party` or `/party/`
- **THEN** the web client is served at `/party/` in each case

#### Scenario: An invalid path is a configuration error
- **WHEN** `coffee/path` is `/a b`, `/a%20b`, `/a//b`, `/../x` or `/ä`
- **THEN** reading the configuration reports an error for `path` that explains which values are allowed
- **AND** an empty value is reported as an error that says it must be set

#### Scenario: A path that belongs to Mopidy is a configuration error
- **WHEN** `coffee/path` is `/mopidy` or `/mopidy/party`
- **THEN** reading the configuration reports an error for `path` that says `/mopidy` is reserved
- **AND** `/mopidyparty` is accepted

### Requirement: Other web clients stay reachable
The system SHALL answer only for its page, `assets/` and `api/` under its path, and for `/coffee/`. Every other URL SHALL be left to Mopidy and to other extensions, also when the path is `/`.

#### Scenario: Other web clients stay reachable when the path is the root
- **GIVEN** `coffee/path` is `/` and another web client named `iris` is installed
- **WHEN** a browser requests `/iris/` and `/mopidy/`
- **THEN** the other web client and Mopidy answer
- **AND** an unknown URL such as `/nope` is answered with 404

#### Scenario: Mopidy decides about the root when the path is not the root
- **GIVEN** `coffee/path` is `/coffee` and `http/default_app` is `iris`
- **WHEN** a browser requests `/`
- **THEN** it is redirected to `/iris/`

### Requirement: The default Mopidy address leads to the page
Mopidy's list of web clients links to `/coffee/`. When the page is served elsewhere, the system SHALL redirect `/coffee/` to it with a temporary redirect. Redirects SHALL be relative, so that they also work behind a reverse proxy that adds a prefix.

#### Scenario: The coffee address redirects to the configured path
- **GIVEN** `coffee/path` is `/`, `/party` or `/party/box`
- **WHEN** a browser requests `/coffee/`
- **THEN** it ends up at the page
- **AND** the redirect's `Location` is relative

#### Scenario: The coffee address serves the page when it is the configured path
- **GIVEN** `coffee/path` is `/coffee`
- **WHEN** a browser requests `/coffee/`
- **THEN** the response is the page, without a redirect

### Requirement: The frontend works at any path
The compiled frontend SHALL NOT contain the path it is served at. It SHALL resolve its files, API requests and push connection against the URL of the page.

#### Scenario: The built page refers to its files relatively
- **WHEN** the compiled `index.html` is checked
- **THEN** its script and stylesheet URLs are relative to the page
- **AND** the wheel check fails when they are absolute or their files are missing

#### Scenario: API requests are resolved against the page address
- **GIVEN** the page was loaded from `/music/party/` with any query or hash
- **WHEN** the frontend opens the push connection or sends a command
- **THEN** the request goes to `/music/party/api/`

### Requirement: Cached pages do not outlive an upgrade
The system SHALL send the page with `Cache-Control: no-cache` and files with a content hash in their name as immutable, at every path.

#### Scenario: Cache rules are the same at every path
- **GIVEN** `coffee/path` is `/` or `/party`
- **WHEN** the page, an existing asset and a missing asset are requested
- **THEN** the page and the missing asset have `Cache-Control: no-cache`
- **AND** the existing asset is cacheable for a year and immutable
