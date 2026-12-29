# volume-control Specification

## Purpose

Lets everyone on the page set the shared volume and mute it from their own device.

## Requirements

### Requirement: Volume and mute can be set over the API
The server SHALL accept `POST <path>/api/mixer/volume` with a `volume` from 0 to 100 and `POST <path>/api/mixer/mute` with `mute` true or false, and answer 204 when Mopidy has carried it out. Setting a volume SHALL also unmute. Invalid values SHALL be answered with 400.

#### Scenario: The volume reaches every client
- **GIVEN** two clients are connected
- **WHEN** one of them sets the volume to 30
- **THEN** both receive the volume 30

#### Scenario: Setting the volume unmutes
- **GIVEN** Mopidy is muted
- **WHEN** the volume is set to 30
- **THEN** the volume is 30 and Mopidy is not muted

#### Scenario: Muting keeps the volume
- **GIVEN** the volume is 40
- **WHEN** mute is sent as true and then as false
- **THEN** Mopidy is muted and then not, and the volume stays 40

#### Scenario: Invalid volume commands are rejected
- **WHEN** a volume of 101, -1, 2.5, "5" or `true`, or a mute of 1 is sent
- **THEN** the answer is 400 with the code `invalid_request`, and nothing changes

### Requirement: Every template has a volume slider and a mute button
Every template SHALL show the volume as a slider called "Volume" with its number, usable by touch, mouse and keyboard, and a "Mute" toggle button. Being muted SHALL look different from a volume of 0.

#### Scenario: Muted differs from silent
- **WHEN** the volume is 40 and muted, and then 0 and not muted
- **THEN** the template shows "Off" with "Mute" pressed and the slider at 40, and then "0" with "Mute" not pressed

#### Scenario: The mute button toggles
- **GIVEN** Mopidy is not muted
- **WHEN** the user presses "Mute"
- **THEN** mute is sent as true

#### Scenario: Without a mixer the volume is not available
- **GIVEN** the volume and mute are unknown
- **WHEN** the page shows them
- **THEN** the slider and the button are disabled in their places, and the slider's value is "Not available"

### Requirement: Moving the volume is smooth for everybody
While the slider is dragged, the volume SHALL be sent as it changes, one command at a time and at most ten per second, and the last value SHALL always be sent. The slider SHALL keep the user's value while it is dragged and until the server shows it, but no longer than one second after the answer.

#### Scenario: A drag sends few commands and the last value
- **WHEN** the user drags through 40 values within one second and lets go
- **THEN** at most 11 commands are sent, never two at the same time, and the last one has the value on release

#### Scenario: Another person's change does not pull the slider away
- **GIVEN** the user is dragging the slider
- **WHEN** an update with another volume arrives
- **THEN** the slider stays under the finger
- **AND** it follows the server again after release

#### Scenario: A drag that ends where it began
- **GIVEN** the user has dragged the slider from 40 to 60 and back to 40
- **WHEN** they let go, and the browser reports no change
- **THEN** the volume 40 is sent, and a later update with the volume 11 is shown

#### Scenario: A failed volume change shows the real volume
- **GIVEN** the volume is 40
- **WHEN** the user sets 70 and the command fails
- **THEN** the slider shows 40 again and the page's message says that it failed

#### Scenario: Scrolling the page does not change the volume
- **GIVEN** a finger goes down on the slider
- **WHEN** it moves up and the browser scrolls the page
- **THEN** the slider shows its former value and nothing is sent
