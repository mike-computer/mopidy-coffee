## MODIFIED Requirements

### Requirement: The page and the server run the same version
Each snapshot SHALL contain the server's version. When it differs from the version that the server has written into the page, the frontend SHALL reload the page, but only once for the same version. It SHALL compare the versions before it reads anything else in the snapshot.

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

#### Scenario: An old page from a cache reloads once
- **GIVEN** a browser shows a page of version 0.0.9 from its cache
- **WHEN** its first snapshot comes from version 0.1.0
- **THEN** the page reloads, and if the cache gives the old page again, that one stays
