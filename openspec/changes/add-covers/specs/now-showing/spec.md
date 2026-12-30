# now-showing Specification Delta

## MODIFIED Requirements

### Requirement: A track without a cover has a drawing
Every template SHALL show a drawing in its own style wherever a cover belongs, at once, until the cover has arrived, and for good when there is none. The same album SHALL always get the same drawing, on every device, and tracks without an album SHALL be told apart by their address.

#### Scenario: Tracks of one album get the same drawing
- **WHEN** two tracks of the same album are shown
- **THEN** they have the same drawing, also after a reload

#### Scenario: Different albums get different drawings
- **WHEN** the tracks of twenty different albums are shown
- **THEN** at least four different drawings are used
