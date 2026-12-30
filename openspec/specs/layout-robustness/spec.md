# layout-robustness Specification

## Purpose

Makes unusual music and unusual screens unable to break a layout. Every template, and every later change that shows music, passes these rules with the shared odd-music fixtures.

## Requirements

### Requirement: No music breaks the layout
With every track and queue of the odd-music fixtures, on a small phone (320 px), a phone (360 px), phones in landscape (from 568 x 320), a tablet and desktops, a template SHALL NOT scroll sideways, and texts, controls and reserved places SHALL stay inside the page and their containers without covering each other.

#### Scenario: No odd track breaks a layout
- **WHEN** each odd track is current, at each screen size and in each view
- **THEN** the page does not scroll sideways, no text or control lies outside the page or its container, and none covers another

#### Scenario: No odd queue breaks a layout
- **WHEN** each odd queue is shown, at each screen size
- **THEN** the same holds for the whole queue

#### Scenario: The fixtures cover every kind of odd music
- **WHEN** the fixtures are checked
- **THEN** they contain titles, artists and albums of one character, of 200 characters and more, without spaces, in Vietnamese, Chinese, Japanese, Korean and Arabic, with emoji, line breaks and HTML-like text
- **AND** tracks without a title (only the end of the URI), artist, album or length, live streams with a stream title, tracks with many artists, and with lengths of 3 seconds, over one hour and over ten hours
- **AND** queues that are empty, have one track, repeat a track, and have 1,000 tracks

### Requirement: The queue is never squeezed out
In every layout, the queue's view SHALL show at least two whole entries at the same time, also on phones in landscape.

#### Scenario: At least two queue entries are visible
- **GIVEN** a queue of 20 songs of which the first is current
- **WHEN** the queue is opened at each screen size, also while the page is reconnecting
- **THEN** at least two entries are completely visible and not covered

### Requirement: Controls stay where they are
The place of every control outside the queue's entries SHALL NOT depend on the music, the connection status or a message, so that a tap never hits something else because the track has just changed.

#### Scenario: Changing the track does not move the controls
- **WHEN** the current track changes through all odd tracks and to no track
- **THEN** every control and every reserved place outside the queue's entries keeps its position and size

#### Scenario: A message does not move the controls
- **WHEN** the connection status goes through all its values, and a command fails
- **THEN** every control and every reserved place keeps its position and size

### Requirement: Controls can be used with a thumb
On touch screens every control SHALL be at least 44 by 44 px, inside the page or reachable by scrolling, and not covered by anything else.

#### Scenario: Every control can be tapped
- **WHEN** each control is scrolled into view on a touch screen
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: The focused control is not covered
- **GIVEN** a queue of 20 songs and a message
- **WHEN** the user moves through the controls with Tab, at each screen size
- **THEN** no focused control is hidden behind a fixed part

### Requirement: Shortening is deliberate
Text that does not fit SHALL be shortened with an ellipsis at its reading end, also in right-to-left scripts. It SHALL NOT be cut off in any other way: no accent is cut, and nothing of a hidden line shows. Each shortened text of the player and the queue SHALL be readable in full in the song details, and each one of a search result or a folder in its unfolded row or in the opened artist, album, folder or playlist. None of these SHALL shorten anything.

#### Scenario: Every shortened text is readable in full
- **WHEN** each odd track is current or queued
- **THEN** each text that is shortened has the full text in the song details
- **AND** in the song details nothing is shortened

#### Scenario: Every shortened text of a search result is readable in full
- **WHEN** each odd track is a search result, also as the name of an artist, an album, a folder and a playlist
- **THEN** each text that a song's row shortens is there in full after the row is unfolded
- **AND** the name that the row of an artist, album, folder or playlist shortens is there in full after it is opened

#### Scenario: Accents are neither cut nor left over
- **WHEN** titles in Vietnamese capitals with stacked accents are shown at every text size, whole and shortened
- **THEN** the top and bottom edges look the same as those of the uncut text
- **AND** nothing of the first hidden line is visible

### Requirement: Colours are readable
Every text and control of a template SHALL meet the contrast of WCAG 2.2 AA in each of the template's colour schemes. Text SHALL never stand directly on a drawing.

#### Scenario: Every colour scheme has enough contrast
- **WHEN** each template is shown in each of its colour schemes, with player, queue and both dialogs
- **THEN** the automated contrast check finds no violation and leaves no text undecided

#### Scenario: Every colour pair in the tables has enough contrast
- **WHEN** the colour table of each template is checked
- **THEN** every text pair has a ratio of at least 4.5, and every pair for icons and controls at least 3

### Requirement: Long queues stay fast
The page SHALL stay responsive with 1,000 queue entries. It SHALL lay out only the entries near the visible part, and a change of track SHALL only update the entries whose state or waiting time changes.

#### Scenario: Only visible entries are laid out
- **GIVEN** a queue of 1,000 entries
- **WHEN** it is shown
- **THEN** fewer than 100 entries are laid out, and the last one is shown correctly after scrolling to the end

#### Scenario: A new track updates only the entries that changed
- **GIVEN** a queue of 1,000 entries
- **WHEN** the next entry becomes the current one
- **THEN** no more than three entries are changed in the page, apart from waiting times

#### Scenario: The passing time does not touch the queue
- **GIVEN** a playing track and a queue of 1,000 entries
- **WHEN** the position advances
- **THEN** nothing but waiting times is changed in the entries other than the current one, and those at most every 10 seconds

### Requirement: Fonts come from the extension
The page SHALL load its fonts from the extension only, so that it looks the same without internet access. They SHALL cover Vietnamese completely. Scripts they do not cover SHALL use the device's fonts. The wheel SHALL contain the licence of every font it ships.

#### Scenario: The page requests nothing from other servers
- **WHEN** each template is shown with every odd track
- **THEN** every request goes to the server of the page

#### Scenario: Vietnamese is drawn in the template's font
- **WHEN** a title with every Vietnamese letter is shown
- **THEN** the template's own font files provide all of them

#### Scenario: The wheel contains the font licences
- **WHEN** the wheel is checked
- **THEN** the check fails if the licence of a shipped font is missing

### Requirement: Motion respects the user's settings
With `prefers-reduced-motion`, a template SHALL change its colours and drawings without movement.

#### Scenario: Reduced motion stops all movement
- **GIVEN** the system asks for reduced motion
- **WHEN** the track changes and the queue is opened
- **THEN** no animation or transition lasts longer than a moment

### Requirement: Every template is accessible
Every template SHALL pass the automated accessibility check in every connection status, with an empty and a filled queue, and with each dialog open.

#### Scenario: Every template passes the accessibility check
- **WHEN** each template is shown in each of the five statuses, with an empty and a filled queue, and with each dialog open
- **THEN** the automated accessibility check finds no violations
