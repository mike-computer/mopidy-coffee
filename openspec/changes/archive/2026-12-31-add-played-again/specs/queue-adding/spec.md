## ADDED Requirements

### Requirement: The administrator chooses what a played song does
The config value `coffee/play_again` SHALL be `add` or `jump`, and `add` by default. Every page SHALL follow it. Any other value SHALL be reported by Mopidy as a configuration error.

#### Scenario: The page knows what a played song does
- **WHEN** the page is loaded with the default setting, and with `jump`
- **THEN** it offers to add played songs again, and to go back to them

#### Scenario: An unknown way to play again is reported
- **WHEN** `coffee/play_again` is `now`
- **THEN** the configuration has an error for it
