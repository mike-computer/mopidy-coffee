# state-push

## ADDED Requirements

### Requirement: A song names the addresses of its artists and album
Every queue entry, the current song and every song in a search SHALL carry the address of its album and those of its artists, in the order of the artists' names, as far as its source gives them. What has no address SHALL be left out, so that a long queue does not grow for nothing.

#### Scenario: A song with addresses sends them
- **GIVEN** a queued song whose album has an address, and of whose two artists the second by name has one
- **WHEN** a client connects
- **THEN** the entry has the album's address, and for the artists nothing and an address, in this order

#### Scenario: A song without addresses is sent as before
- **GIVEN** a queued song whose album and artists have only names
- **WHEN** a client connects
- **THEN** the entry has no fields for addresses
