## MODIFIED Requirements

### Requirement: Results can be filtered without searching again
The popup SHALL filter by type (all, songs, artists, albums) and by source, the latter from a list. Under "All" it SHALL show the first 5 songs, 3 artists and 3 albums of each source, with a control that shows the rest.

#### Scenario: Filtering asks nobody
- **WHEN** the user chooses a type and a source
- **THEN** only matching results are shown, whole, and no request is sent

#### Scenario: A long list can be shown whole
- **GIVEN** a source that found 23 songs
- **WHEN** the user presses "Show all 23 songs", and then "Show fewer songs"
- **THEN** 23 songs are shown, and then 5, and the control keeps the focus

#### Scenario: A chosen filter shows its list from the top
- **GIVEN** results that were scrolled
- **WHEN** the user chooses another type or source
- **THEN** the list is at its top

#### Scenario: A list that is folded again keeps its heading in sight
- **WHEN** the user presses "Show fewer songs" at the end of a long list
- **THEN** the heading of that list can be seen

#### Scenario: A filter without results is explained
- **GIVEN** a finished search that found only songs
- **WHEN** the user chooses "Artists"
- **THEN** the list says "No artists here."

#### Scenario: Each source shows how it is doing
- **WHEN** a search lists several sources that can search
- **THEN** each one is an entry of that list, which says whether it is searching, how much it found, or that it failed, was too slow or was stopped
- **AND** sources that cannot search are not listed, and with a single source there is no such list

### Requirement: Results can be added to the queue
Adding to the queue SHALL come first: every song SHALL have one button, which adds it to the end of the queue. "Play next" and "Play now" SHALL appear only in an unfolded song, apart from that button. An opened album and a link to more than one song SHALL offer "Add all to queue", and the other two behind "More". Adding SHALL NOT close the popup, scroll it or move the focus. The popup SHALL show the page's messages, with the offer to undo the user's own steps in the queue.

#### Scenario: Songs are added without losing the place
- **WHEN** the user adds three songs one after another
- **THEN** the list has not moved, each press was shown as pending and then as done, and a screen reader hears each addition

#### Scenario: A slow double press adds the song once
- **WHEN** the same button is pressed again within half a second after its addition succeeded
- **THEN** nothing more is sent

#### Scenario: Quick presses keep their order
- **WHEN** the user presses "Add to queue" on several songs before the first answer
- **THEN** the commands are sent one after another in the order of the presses

#### Scenario: A whole album is added
- **WHEN** the user opens an album and presses "Add all to queue" above its songs
- **THEN** one command is sent for the album

#### Scenario: Songs in the queue are marked live
- **GIVEN** a song in the results that nobody has queued
- **WHEN** somebody adds it, and later it has been played
- **THEN** it is marked as in the queue, and later no longer

#### Scenario: Play next is not offered in random mode
- **GIVEN** random mode is on
- **THEN** "Play next" is shown as unavailable and sends nothing, and the other two work

#### Scenario: A failed addition is explained in the popup
- **WHEN** adding a song fails
- **THEN** the popup shows the message for failed commands without moving the list, and the song can be added again

#### Scenario: A step can be undone while searching
- **GIVEN** the user has removed a song from the queue and then opened the search
- **WHEN** they press "Undo" in the popup with the keyboard
- **THEN** the step is undone, the offer goes, and the focus is on the list of the popup

#### Scenario: Past the queue only from an unfolded song
- **GIVEN** a song in the results
- **WHEN** it is folded, and then unfolded
- **THEN** only "Add to queue" can be pressed, and then also "Play next" and "Play now", at least 8 px below it

#### Scenario: Past the queue with a whole album only after "More"
- **WHEN** an album is opened, and then "More" is pressed
- **THEN** only "Add all to queue" is offered, and then also "Play next" and "Play now"

### Requirement: The popup holds any music and any user
The popup SHALL meet the rules of `layout-robustness` with every odd track as song, artist and album, in every template.

#### Scenario: No odd result breaks the popup
- **WHEN** every odd track is a result, at each screen size, folded, unfolded, filtered and opened, also with a long name of a source
- **THEN** nothing scrolls sideways, no text or control lies outside its container, and none covers another

#### Scenario: A low screen shows two whole songs
- **GIVEN** a screen of at most 420 px height
- **WHEN** results are scrolled past their heading
- **THEN** at least two whole songs can be seen
- **AND** the types, the state of the search and the choice of the source share one line

#### Scenario: Every control of the popup can be tapped
- **WHEN** each control of the popup is scrolled into view on a touch screen
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: Every state of the popup has enough contrast
- **WHEN** the popup is shown in each colour scheme with results, a failed source and an unfolded song
- **THEN** the automated contrast check finds no violation and leaves no text undecided

#### Scenario: Every state of the popup is accessible
- **WHEN** the popup is shown before a search, searching, with results, with an opened album and with a failed source
- **THEN** the automated accessibility check finds no violations
