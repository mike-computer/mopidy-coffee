# playlists Specification

## Purpose

Lets everyone find the stored playlists of all sources, put one into the queue, and keep the queue as a new playlist, without ever losing a playlist that is already there and without waiting for slow sources.

## Requirements

### Requirement: The stored playlists are listed
`POST <path>/api/open` with the type `playlists` SHALL list the stored playlists of every source that has any to offer, as the same kind of stream as opening an album, each as an album with its name and address, in the order of the source, of each source the first 2,000, and say when there are more. The playlists SHALL be read from the sources themselves and never through core. A source that has only playlists SHALL NOT appear in a search.

#### Scenario: The playlists of every source are listed
- **GIVEN** two sources with playlists, one of which has no songs of its own, and a source without playlists
- **WHEN** the playlists are asked for
- **THEN** the playlists of the first two are listed under their sources, and the third source is not mentioned
- **AND** a search does not mention the source that has no songs

#### Scenario: A stuck source or core does not hold up the playlists of others
- **GIVEN** core is stuck, and so is one of two sources with playlists
- **WHEN** the playlists are asked for
- **THEN** those of the other source are listed meanwhile, and the version is answered

#### Scenario: A source that fails to list is reported
- **WHEN** a source raises while it lists its playlists
- **THEN** its status is `failed`, and the playlists of the others are listed

### Requirement: A stored playlist can be opened
`POST <path>/api/open` with the type `playlist`, `source` and `uri` SHALL list the first 500 songs of a stored playlist in its order, each address once, and say when there are more. Songs of which the playlist gives only a title SHALL get their artists, album and length from what was remembered about them, else from their own source. After 5 seconds the rest SHALL be listed with their titles only. Web addresses SHALL NOT be looked up.

#### Scenario: Songs get their details from their own sources
- **GIVEN** a playlist that has only the addresses and titles of songs of two sources
- **WHEN** it is opened
- **THEN** every song has the artists and the length that its own source gives, in the order of the playlist

#### Scenario: A source that names a song by another address still gives its details
- **GIVEN** a playlist with `yt:video:1`, whose source answers with a song named `youtube:video:1`
- **WHEN** it is opened, and then opened again while the source is stuck
- **THEN** the song has its artists and length both times, and still the address `yt:video:1`

#### Scenario: Songs of a stuck source keep their titles
- **GIVEN** a playlist with songs of two sources, one of which does not answer
- **WHEN** it is opened
- **THEN** the status is `done` after the limit for details, and the songs of the stuck source have the titles from the playlist

#### Scenario: Songs that nobody knows are listed by what the playlist says
- **WHEN** a playlist has a song that no longer exists, one of a source that is not there, one whose source raises, and one without a title
- **THEN** all are listed, the first three with their titles and the last one with the last part of its address

#### Scenario: A web address is not looked up
- **WHEN** a playlist of radio stations is opened
- **THEN** they are listed with their titles, and no source was asked for them

#### Scenario: Equal songs of two sources are both listed
- **GIVEN** a playlist with a song that is there twice, and with the same recording from another source
- **WHEN** it is opened
- **THEN** the song is listed once, and the one from the other source as well

#### Scenario: A long playlist is cut and says so
- **WHEN** a playlist with 1,000 songs is opened
- **THEN** its first 500 are listed, and the message says that there are more

#### Scenario: A playlist that is gone is empty
- **WHEN** a playlist that no longer exists is opened
- **THEN** the status is `done` without songs

#### Scenario: An invalid request for a playlist is rejected
- **WHEN** a playlist is opened without an address, with one of another source, or from a source without playlists
- **THEN** the response is 400 with code `invalid_request`

#### Scenario: A song goes between the lookups of a playlist
- **GIVEN** a playlist with 50 songs whose first lookup is running
- **WHEN** another session searches the same source
- **THEN** the source is asked for the search before the second lookup

### Requirement: Details of saved songs are remembered
The details of every song in a saved queue, and those that a lookup for a playlist has found, SHALL be kept on disk, so that a playlist shows them at once also after a restart. If this fails, playlists SHALL still work.

#### Scenario: A saved playlist has its details after a restart
- **GIVEN** a queue whose songs have artists and lengths was saved, and the server was started again
- **WHEN** the playlist is opened while the source of its songs does not answer
- **THEN** all songs have their artists and lengths at once

#### Scenario: A damaged memory does no harm
- **GIVEN** the file with the details is damaged
- **WHEN** the queue is saved and the playlist is opened
- **THEN** both succeed, and the details come from the source
- **AND** the same holds if the folder for the file cannot be created, and the page is served

#### Scenario: A known length is not forgotten
- **GIVEN** a song that is remembered with its length
- **WHEN** it is saved again while its source gives no length
- **THEN** the remembered length stays

#### Scenario: A song remembered without a length is asked about again
- **WHEN** a playlist is opened with a song that is remembered without a length
- **THEN** its source is asked for it

### Requirement: The queue can be saved as a playlist
`POST <path>/api/playlists/save` SHALL keep all songs of the queue, in their order and also those that are there twice, as a new playlist in Mopidy's own playlists, the source with the scheme `m3u`. `name` SHALL have 1 to 60 characters, with something other than spaces and dots; spaces around it and line breaks SHALL be cleaned. The response SHALL be 204. Core SHALL be asked only for the queue, and other programs SHALL be told about the new playlist as if core had saved it.

#### Scenario: The queue is saved and listed
- **GIVEN** a queue with three songs of two sources, one of them twice
- **WHEN** it is saved as "Friday"
- **THEN** the response is 204, "Friday" is among the playlists, its file has all entries in order with address and title, and listeners of core got `playlist_changed`

#### Scenario: A title with a line break stays one song
- **GIVEN** a queued song whose title has a line break followed by an address
- **WHEN** the queue is saved
- **THEN** the playlist has exactly the songs of the queue

#### Scenario: Any name can be used
- **WHEN** the queue is saved under "AC/DC", "../../x", ".hidden", a name of 60 emoji and one in Vietnamese
- **THEN** each is saved in the folder for playlists, listed, and can be opened

#### Scenario: An unusable name is rejected
- **WHEN** the name is missing, not a text, longer than 60 characters, or has only spaces and dots, such as ". ."
- **THEN** the response is 400 with code `invalid_request`, and nothing is saved

#### Scenario: An empty queue is not saved
- **WHEN** the queue is empty
- **THEN** the response is 400 with code `invalid_request`, and no playlist is created

#### Scenario: A failed save says so
- **WHEN** the source cannot create or write the playlist, or raises
- **THEN** the response is 502 with code `mopidy_error`
- **AND** the empty playlist that this request made is removed, so that the name stays free

#### Scenario: Without a place for playlists nothing is saved
- **WHEN** there is no source with the scheme `m3u`
- **THEN** the response is 404 with code `not_found`

#### Scenario: A slow disk holds up nobody
- **GIVEN** the source is stuck while it writes a playlist
- **WHEN** another session changes the volume, searches and asks for the version
- **THEN** all are answered meanwhile, and after 15 seconds the save is answered with 504 and `sent` true

### Requirement: Saving never replaces a playlist
A name that a playlist of `m3u` already has SHALL be refused with 409 and code `name_taken`, and that playlist SHALL stay as it was. Names SHALL count as the same whatever their case and Unicode form, and `/` like `|`, because they may be the same file.

#### Scenario: A taken name is refused
- **GIVEN** a playlist "Friday"
- **WHEN** another queue is saved as "Friday", " friday " or "FRIDAY"
- **THEN** the response is 409 with code `name_taken`, and "Friday" still has its old songs

#### Scenario: A name that would be the same file is refused
- **GIVEN** playlists "AC|DC" and "Phố", the second written with separate accents
- **WHEN** the queue is saved as "AC/DC", or as "Phố" with joined accents
- **THEN** the response is 409, and both are unchanged

#### Scenario: Two people save under one name
- **WHEN** five sessions save under the same name at the same time
- **THEN** one gets 204 and four get 409, and there is one complete playlist

### Requirement: Playlists are found in the search popup
"Playlists" SHALL stand below "Browse folders" on the start page of the popup and below a finished search. It SHALL open the list of playlists one step deeper, asked for anew every time, and each playlist SHALL open one step deeper again. Everything else SHALL be as in the other pages of the popup: covers, marks for queued songs, keys, going back, stopping, trying again and the message for a lost connection.

#### Scenario: Playlists stand below the folders
- **WHEN** the start page is shown, or a search has finished with or without results
- **THEN** "Playlists" stands right below "Browse folders", and pressing it shows the playlists of every source under its name
- **AND** while a source has still to answer the search, neither row is shown

#### Scenario: No playlists yet
- **WHEN** no source has a playlist
- **THEN** the popup says "There are no playlists yet.", and the queue can be saved

#### Scenario: A source of playlists that failed can be tried again
- **WHEN** one of two sources does not answer
- **THEN** the playlists of the other are shown, the popup names the one that did not answer, and "Try again" asks anew

#### Scenario: Songs with only a title say nothing more
- **WHEN** an opened playlist has songs without artists and length
- **THEN** no row says "Unknown artist", and an unfolded one says nothing about a missing length

#### Scenario: A list that a playlist was opened from is asked again on the way back
- **GIVEN** the list of playlists still waits for one source
- **WHEN** the user opens a playlist and goes back
- **THEN** that source is waited for again, and is not said to have failed

### Requirement: A whole playlist can be added from the popup
An opened playlist SHALL say how many songs it has. With 2 songs or more it SHALL offer "Add all to queue" for all that are listed, and "Play next" and "Play now" behind "More". If it is longer than what is listed, the line and the names of the buttons SHALL say that only its first songs are added.

#### Scenario: A playlist is found and added
- **WHEN** the user presses "Playlists", a playlist "Friday" with 12 songs, and "Add all to queue" above its songs
- **THEN** the line says "Playlist · 12 songs", the button is named "Add all to queue: Friday, 12 songs", and one command is sent for the playlist

#### Scenario: A cut playlist says what adding takes
- **WHEN** a playlist is opened of which 500 songs are listed and there are more
- **THEN** the popup says "Only the first 500 songs are listed." and "Playlist · adds its first 500 songs", and the first button is named "Add all to queue: Friday, its first 500 songs"

#### Scenario: A playlist with one song or none offers nothing for all
- **WHEN** an opened playlist has one song, or none
- **THEN** the line says "Playlist · 1 song", or "Playlist", without buttons for all

### Requirement: The queue is saved from the list of playlists
The list of playlists SHALL have a field for a name and a button "Save" above the playlists, also while these are loading, failed or absent. After saving, a message SHALL say so, and the new playlist SHALL be in the list without the others going away meanwhile. What prevents saving SHALL be said above the field, where a phone's keyboard does not cover it, and what was typed SHALL stay.

#### Scenario: The queue is saved from the page
- **WHEN** the user types "Friday" and presses Enter, or "Save"
- **THEN** one command is sent, "Playlist saved" is shown and announced, the field is empty, the focus is on the list, and the playlists are asked for again

#### Scenario: The list stays while it is asked for again
- **GIVEN** 200 playlists, and one that was just saved
- **WHEN** the new list has not arrived yet
- **THEN** the 200 are still shown at the same place

#### Scenario: A taken name can be changed at once
- **GIVEN** the server refuses "Friday" because it is taken
- **THEN** the line above the field says "This name is taken. Choose another.", the text is selected in the focused field, and the message for failed commands is not shown
- **AND** after the next letter the line says "Save the queue as a playlist" again

#### Scenario: A failed save keeps the name
- **WHEN** saving fails, or gets no answer
- **THEN** the message for failed commands is shown, the focus is on the list, and the name is still in the field

#### Scenario: An empty queue cannot be saved from the page
- **WHEN** the queue is empty, also if the last song goes while a name is typed
- **THEN** the line says "The queue is empty: nothing to save.", "Save" is unavailable and sends nothing, and what was typed stays

#### Scenario: Save without a name asks for one
- **WHEN** the user presses "Save" with an empty field
- **THEN** nothing is sent, and the field has the focus

#### Scenario: A slow save is sent once
- **WHEN** "Save" is pressed again before the answer
- **THEN** nothing more is sent

#### Scenario: A late answer does not take the focus
- **GIVEN** a save that has not been answered
- **WHEN** the user has moved the focus to a playlist, or opened one, and then the answer arrives
- **THEN** the focus stays where the user put it
- **AND** an opened playlist that was still loading is shown, and the list is asked for again when the user comes back to it

### Requirement: Playlists work with any mix of touch, mouse and keys
A task SHALL NOT depend on doing all of it with one device. What was pressed with a finger or the mouse SHALL NOT be pressed again by a later key.

#### Scenario: Saving by touch and going on with keys
- **GIVEN** a phone with a keyboard, at the address `#/queue`
- **WHEN** the user presses `/`, Down twice and Enter, taps the field, types a name, taps "Save", and then presses Space
- **THEN** the list of playlists was opened, the playlist was saved once, and Space plays or pauses

#### Scenario: Adding by mouse and going on with keys
- **GIVEN** 200 playlists
- **WHEN** the user scrolls to the 150th, clicks it, clicks "Add all to queue" above its songs, presses Esc, and then Down and Enter
- **THEN** the playlist was added once, the list is where it was, and the 151st playlist is opened

#### Scenario: Leaving from deep inside returns to the page
- **GIVEN** the queue at the address `#/queue`, and a playlist that was opened from below the results of a search
- **WHEN** the user taps the close button, and then presses Space
- **THEN** the popup is closed at the address `#/queue` with nothing scrolled below it, and Space plays or pauses
- **AND** opening the search again shows the same results

#### Scenario: The phone's back button leaves one step at a time
- **GIVEN** a playlist that was opened from the start page with the keys
- **WHEN** the browser goes back three times
- **THEN** the playlists, the start page and the page are shown in turn, and the focus is on the control that opened the popup

### Requirement: Playlist pages hold any music and any user
The list of playlists, the form for saving, and an opened playlist SHALL meet the rules of `layout-robustness` with every odd name, in every template.

#### Scenario: No odd name breaks a playlist page
- **WHEN** every odd name is that of a playlist, of its source, and of a song in it that has only a title, at each screen size, and the longest possible name is typed
- **THEN** nothing scrolls sideways, no text or control lies outside its container, and none covers another

#### Scenario: The form does not move
- **WHEN** the line above the field changes between its three texts, at 320 px width too, and while the playlists arrive
- **THEN** the field and the button keep their place

#### Scenario: Every control of a playlist page can be tapped
- **WHEN** each control of these pages is scrolled into view on a touch screen
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: Every playlist page is readable and accessible
- **WHEN** the list with the form, a taken name, an empty queue, and an opened playlist are shown
- **THEN** the automated checks for contrast and accessibility find no violations
