## MODIFIED Requirements

### Requirement: A folder says what adding it takes
A folder with 2 to 100 songs of its own SHALL offer to add them together, also at the top of a source. The line below its name and the accessible names of the buttons SHALL say the number of songs, and that folders in it are left out.

#### Scenario: A folder with only songs is added as a whole
- **GIVEN** an opened folder "Jazz" with 12 songs and nothing else
- **THEN** the line says "Folder · 12 songs", and the first button is named "Add all to queue: Jazz, 12 songs"
- **AND** pressing it sends one command for the folder

#### Scenario: A folder with folders says that they are left out
- **GIVEN** an opened folder "Jazz" with 12 songs and 2 folders
- **THEN** the line says "Folder · adds its 12 songs, not its folders", and the first button is named "Add all to queue: Jazz, its 12 songs, not its folders"

#### Scenario: A folder with too many songs says so
- **WHEN** an opened folder has more than 100 songs, or has songs and is cut
- **THEN** nothing is offered for all of them, and the line says "Folder · too many songs to add at once"
- **AND** each song can be added by itself

#### Scenario: A folder with one song or none offers nothing for all
- **WHEN** an opened folder has one song, or none
- **THEN** the line says "Folder · 1 song", or "Folder", without buttons
