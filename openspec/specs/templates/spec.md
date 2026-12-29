# templates Specification

## Purpose

Lets each user choose the look of the page on their own device, while everyone keeps controlling the same player, and makes sure that a look that is unknown or cannot be loaded never leaves a user without a working page.

## Requirements

### Requirement: Users choose the look on their device
Every template SHALL offer a control that opens a dialog listing all templates by name, with the current one marked. Choosing one SHALL replace the look without reloading the page. The dialog SHALL stay open, so that looks can be compared.

#### Scenario: The look changes without a reload
- **GIVEN** the look is Pour and a track is playing
- **WHEN** the user chooses Line
- **THEN** the page shows Line with the same track, position and queue
- **AND** the dialog is still open, marks Line as current, and the push connection was not reopened

#### Scenario: The dialog works with the keyboard
- **GIVEN** the control that opens the dialog has focus
- **WHEN** the user presses Enter, moves to another look with Tab, chooses it with Enter and presses Escape
- **THEN** the dialog is closed
- **AND** the focus is on the control that opens the dialog in the new look

#### Scenario: The last look chosen wins
- **GIVEN** a chosen look is still loading
- **WHEN** the user chooses another one and the first finishes loading last
- **THEN** the page shows the look chosen last

### Requirement: The choice is remembered on the device
The page SHALL remember a chosen look on the device and use it on the next visit. It SHALL NOT affect other devices. A remembered value that is not a known template SHALL be ignored, and the page SHALL work when the browser refuses storage.

#### Scenario: The chosen look is used on the next visit
- **GIVEN** the user chose Line
- **WHEN** the page is opened again
- **THEN** it shows Line, whatever the configured default is

#### Scenario: An unknown remembered look is ignored
- **GIVEN** the remembered value is empty, damaged, or names a template that does not exist
- **WHEN** the page is opened
- **THEN** it shows the configured default, without an error message

#### Scenario: Blocked storage does not break the page
- **GIVEN** the browser throws an error when storage is read or written
- **WHEN** the page is opened and the user chooses another look
- **THEN** the default is shown first, and the chosen look until the page is closed

### Requirement: The administrator sets the default look
The config value `coffee/template` SHALL name the look for devices without a remembered choice. It defaults to `pour`. A name that is not a shipped template SHALL be a configuration error that lists the valid names.

#### Scenario: The default look is Pour
- **GIVEN** a configuration that does not set `coffee/template`
- **WHEN** a browser requests the page
- **THEN** the page names `pour` as the default look

#### Scenario: The configured default reaches the page
- **GIVEN** `coffee/template` is `line`
- **WHEN** a browser requests the page
- **THEN** the page names `line` as the default look, at every web path

#### Scenario: An unknown default look is a configuration error
- **WHEN** `coffee/template` is `nope` or empty
- **THEN** reading the configuration reports an error for `template`
- **AND** for `nope` the error lists the valid names

#### Scenario: The configuration knows every shipped template
- **WHEN** the names accepted by `coffee/template` are compared with the templates in the frontend
- **THEN** they are the same

#### Scenario: A changed default is not hidden by the browser cache
- **GIVEN** a browser that has the page in its cache
- **WHEN** `coffee/template` is changed and the browser requests the page again
- **THEN** the response is the new page, and 304 when nothing has changed

### Requirement: The wrong look never appears
The page SHALL decide on the look before it draws anything. Until that look is loaded, it SHALL draw no part of any template. Files of templates that were not chosen SHALL NOT be loaded.

#### Scenario: A device with another choice never sees the default
- **GIVEN** the default is Pour and the device remembers Line
- **WHEN** the page is opened
- **THEN** Pour is never drawn and its code and fonts are never requested

### Requirement: A look that cannot be loaded leaves a usable page
When a chosen look cannot be loaded, the page SHALL keep the current one and its remembered choice, say in the dialog what failed, and allow another attempt. When the first look cannot be loaded, the page SHALL say so and offer to reload. When a look fails while it is drawn, the page SHALL say so and offer to choose another one.

#### Scenario: A failed change keeps the current look
- **GIVEN** the look is Pour
- **WHEN** the user chooses Line and its files cannot be loaded
- **THEN** the page still shows Pour, and Pour is used on the next visit
- **AND** the dialog says that Line could not be loaded and offers to reload the page

#### Scenario: Choosing the look again retries it
- **GIVEN** Line could not be loaded
- **WHEN** its files are available again and the user chooses Line again
- **THEN** the page shows Line and the message is gone

#### Scenario: A look that crashes can be replaced
- **GIVEN** the chosen look fails while it is drawn
- **WHEN** the page is shown
- **THEN** it says "This look stopped working." and offers "Choose another look" and "Reload the page", with enough contrast to be read
- **AND** choosing another look shows that look with the current track and queue

#### Scenario: A first look that cannot be loaded is explained
- **WHEN** the page is opened and the files of its look cannot be loaded
- **THEN** the page says that it could not load completely and offers to reload

### Requirement: A template is self-contained
Adding a template SHALL NOT require changing another template or the shared core's behaviour. Every template SHALL provide a place for the progress, transport, volume, queue tools, playback modes and search controls, and one for messages.

#### Scenario: Every template has a place for each shared control
- **WHEN** each registered template is rendered
- **THEN** it contains the places `song`, `progress`, `transport`, `volume`, `queue-tools`, `modes`, `search` and `notice`
