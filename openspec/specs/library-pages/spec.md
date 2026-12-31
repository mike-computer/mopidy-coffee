# library-pages Specification

## Purpose

Lets everyone browse the folders of the sources, and get from a song to its artists and album.

## Requirements

### Requirement: The sources with folders are listed
`POST <path>/api/open` with the type `sources` SHALL list every source that has folders, each as one folder with the source's name, as the same kind of stream as opening an album. No source and not core SHALL be asked for this. A source without folders SHALL NOT be listed.

#### Scenario: Every source with folders is one folder
- **GIVEN** two sources with folders, and one that can only look songs up
- **WHEN** the sources are asked for
- **THEN** each of the two has one folder, with the name that the search shows and the address of its top
- **AND** opening such a folder lists what stands at the top of that source

#### Scenario: The list of sources waits for nobody
- **GIVEN** core and one of the sources are stuck
- **WHEN** the sources are asked for
- **THEN** all of them are listed meanwhile, and none of them was asked anything

#### Scenario: Without folders the list is empty
- **WHEN** no source has folders
- **THEN** the stream is complete without sources

#### Scenario: An invalid request for a folder is rejected
- **WHEN** a folder is opened without an address, with one of another source, or from a source that is not there
- **THEN** the response is 400 with code `invalid_request`, and no source is asked

### Requirement: A folder can be opened
`POST <path>/api/open` with the type `folder` SHALL list the folders, artists, albums, playlists and songs directly in a folder, in the order of the source. Playlists SHALL be listed as albums. If the folder has at most 100 songs of its own, their details SHALL be looked up, 25 at a time where the source can look up many at once, else one by one. At most 2,000 entries SHALL be listed, and the message SHALL say when there are more.

#### Scenario: A folder lists its entries by kind
- **WHEN** a folder with a subfolder, an artist, an album, a playlist and a song is opened
- **THEN** the subfolder, the artist, the song, and as albums the album and the playlist are listed

#### Scenario: The songs of a small folder have their details
- **GIVEN** a folder with 60 songs
- **WHEN** it is opened
- **THEN** every song has the title, artists and length that its lookup gave, in the order of the folder
- **AND** the source was asked for 25, 25 and 10 songs

#### Scenario: Songs that look alike are all listed
- **GIVEN** a folder with three songs that have different addresses but the same title, artist and length
- **WHEN** it is opened
- **THEN** all three are listed

#### Scenario: The songs of a large folder are listed by name
- **GIVEN** a folder with 101 songs
- **WHEN** it is opened
- **THEN** all are listed with the names that the folder gives them, and none is looked up

#### Scenario: A lookup that fails leaves the names
- **WHEN** a folder is listed but the lookup of its songs raises or takes too long
- **THEN** the status is `failed` or `timed_out`, and the message has the subfolders and the names of the songs

#### Scenario: A huge folder is cut and says so
- **WHEN** a folder with 2,500 entries is opened
- **THEN** the first 2,000 are listed, and the message says that there are more

#### Scenario: An entry without a name is listed
- **WHEN** an entry has no name
- **THEN** it is listed under the last part of its address

#### Scenario: An empty folder has no entries
- **WHEN** a source lists nothing in a folder, as for one that does not exist or that it refuses to show
- **THEN** its status is `done` without entries

#### Scenario: Songs of a source without a lookup for many are looked up one by one
- **GIVEN** a source that looks up each song by itself, such as `file`
- **WHEN** a folder of it is opened, and somebody else asks the source meanwhile
- **THEN** the other waits for one song, not for all of them

### Requirement: Browsing holds up nobody
Every read of a folder SHALL go through the queue of its source. A folder that is slow SHALL delay neither other sources, commands nor the web server, and others SHALL get their turn between the lookups of a folder.

#### Scenario: A slow folder holds up nobody
- **GIVEN** a source is stuck while it lists a folder
- **WHEN** another session searches, changes the volume and asks for the version
- **THEN** the other sources, core and the version answer meanwhile

#### Scenario: A search goes between the lookups of a folder
- **GIVEN** a folder with 50 songs whose first lookup is running
- **WHEN** another session searches the same source
- **THEN** the source is asked for the search before the second lookup

### Requirement: A song leads to its artists and its album
The song details and an unfolded song in the popup SHALL offer each artist and the album that has an address as a button that opens its page. One without an address SHALL be plain text, except an artist in the song details: a button there SHALL search for the name in all sources. Like every search, this SHALL replace the last one, which stays under the recent searches.

#### Scenario: The album of the current song opens
- **GIVEN** the details of the current song, whose album has an address
- **WHEN** the user presses the album
- **THEN** the details close, and the popup shows the album's songs and offers to add all of them

#### Scenario: An artist of a queued song opens
- **GIVEN** the details of a queued song with two artists, the second of which has an address
- **WHEN** the user presses the second artist
- **THEN** the popup shows that artist's songs and albums

#### Scenario: An artist without an address is searched for
- **GIVEN** the details of a song whose artist has no address
- **WHEN** the user presses the artist
- **THEN** the popup shows a search for that name, with the name in the field
- **AND** the search before it is among the recent searches

#### Scenario: An album without an address is plain text
- **WHEN** the details of a song are shown whose album has no address
- **THEN** the album's name is shown, and it is not a button

#### Scenario: An artist without an address is plain text in the popup
- **GIVEN** results or a folder with an unfolded song whose artist has no address
- **THEN** the artist's name is shown, and it is not a button

#### Scenario: A song in the results leads to its album
- **GIVEN** results with an unfolded song whose album has an address
- **WHEN** the user presses the album, and then goes back
- **THEN** the album is shown, and then the same results

### Requirement: The page of an artist or album shows its cover
The head of an opened artist or album SHALL show the cover of its address beside its name, and the drawing of the look while there is none.

#### Scenario: An opened album and artist show their covers
- **GIVEN** covers for an album and an artist
- **WHEN** each is opened from the song details
- **THEN** its cover stands beside its name

### Requirement: What was opened from the page leads back to it
An artist or album that was opened from the song details SHALL be one step in the browser's history. "Back", Esc, the close button and the browser's back button SHALL lead back to the page, at the same address and with the focus where it was. An artist or album opened this way SHALL NOT replace the last search.

#### Scenario: Going back returns to the queue
- **GIVEN** the album of a queued song was opened from its details
- **WHEN** the user presses "Back", Esc, the close button or the browser's back button
- **THEN** the popup is closed, the page has the address it had before, and the focus is on that song in the queue

#### Scenario: The last search is still there afterwards
- **GIVEN** results of a search, a closed popup, and then an album that was opened from the current song and closed
- **WHEN** the user opens the search
- **THEN** the results are shown, and nothing is asked again

#### Scenario: A search from an album of the page starts at the results
- **GIVEN** an album that was opened from the current song
- **WHEN** the user searches for a text, and then goes back once
- **THEN** the results are shown, and then the page

### Requirement: Folders are browsed in the search popup
"Browse folders" SHALL list the sources that have folders, even when only one has. It SHALL be on the start page of the popup, also beside recent searches, and, whatever was found or filtered, below a finished search, where only "Playlists" SHALL follow it. Each folder SHALL be one step deeper, and going back SHALL lead one step up to the same place without asking again. Searching, empty, failed, stopped and cut folders SHALL be said in words, with the way out that a search has.

#### Scenario: Browsing leads from the start page to an album and back
- **WHEN** the user presses "Browse folders", a source, a folder and an album in it, and goes back five times
- **THEN** the folder, the top of the source, the sources, the start page and the page are shown in turn, each as it was

#### Scenario: Results lead to the folders and back
- **GIVEN** results with a filter, scrolled to their end
- **WHEN** the user presses "Browse folders" below them, and then goes back
- **THEN** the sources are shown, and then the same results with the same filter and scroll position, and nothing is searched again

#### Scenario: A search that found nothing offers the folders
- **WHEN** a search ends with "Nothing was found.", or a filter leaves nothing to show
- **THEN** "Browse folders" and "Playlists" are the only rows

#### Scenario: Browse folders does not move under a finger
- **GIVEN** one of two sources has answered a search
- **THEN** neither "Browse folders" nor "Playlists" is offered, and grey rows stand below the results
- **AND** after the other source has answered, failed or been stopped, they are the last two rows

#### Scenario: The sources are listed anew every time
- **GIVEN** the sources were listed once
- **WHEN** a source has been added or removed since, and the user presses "Browse folders" again
- **THEN** the sources that there are now are listed

#### Scenario: A folder whose source has gone is empty
- **WHEN** the server refuses a folder because its source is no longer there
- **THEN** the popup says "Nothing is listed here."

#### Scenario: A folder that failed can be tried again
- **WHEN** the source of an opened folder fails, and the user presses "Try again"
- **THEN** the popup names the source, and the folder is asked for again

#### Scenario: An empty folder says so
- **WHEN** an opened folder has no entries
- **THEN** the popup says "Nothing is listed here."

#### Scenario: A cut folder says so
- **WHEN** a folder has more entries than are listed
- **THEN** the popup says "Only the first 2000 entries are listed."

#### Scenario: Only what is known about a song is shown
- **GIVEN** a folder that gave only the names of its songs and albums
- **THEN** no row says "Unknown artist", and an unfolded song says nothing about a missing length

#### Scenario: Folders are used with the keyboard
- **WHEN** the user presses `/`, Down and Enter, and among the sources Down and Enter, and then Esc and Down
- **THEN** the sources are shown, then the top of the first one, and then the second source has the focus

#### Scenario: Browse folders is reached with the keyboard below the results
- **GIVEN** results whose last song has the focus
- **WHEN** the user presses Down, Enter, Esc and Up
- **THEN** "Browse folders" has the focus, the sources are shown, "Browse folders" has the focus again, and then the last song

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

### Requirement: Library pages hold any music and any user
The start page, the list of sources, the folders, the pages opened from the song details, and the details themselves SHALL meet the rules of `layout-robustness` with every odd track, in every template.

#### Scenario: No odd name breaks a library page
- **WHEN** every odd name is that of a folder, artist, album, song and source, at each screen size, folded and unfolded
- **THEN** nothing scrolls sideways, no text or control lies outside its container, and none covers another

#### Scenario: Every control of a library page can be tapped
- **WHEN** each control of these pages and of the song details is scrolled into view on a touch screen, also those named with one letter
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: Every library page is readable and accessible
- **WHEN** the start page, the sources, an opened folder and an album opened from the page are shown
- **THEN** the automated checks for contrast and accessibility find no violations
