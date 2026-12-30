# library-pages

## ADDED Requirements

### Requirement: The top folders of every source are listed
`POST <path>/api/browse` SHALL list what stands at the top of every source that has folders, as the same kind of stream with the same limits and statuses as a search. Sources without folders SHALL NOT be listed.

#### Scenario: Every source with folders shows its top
- **GIVEN** two sources with folders, and one that can only look songs up
- **WHEN** the folders are asked for
- **THEN** the first message lists the two sources, and each one's message has the entries at its top

#### Scenario: A slow source does not hold back the folders of others
- **GIVEN** one source does not answer
- **WHEN** the folders are asked for
- **THEN** those of the other sources arrive meanwhile

#### Scenario: Opening a folder leaves the list of sources running
- **GIVEN** a session's list of folders still waits for a slow source
- **WHEN** the session opens a folder of another source, and the slow one answers
- **THEN** both streams are complete

#### Scenario: An invalid request for folders is rejected
- **WHEN** the session is missing, or a folder is opened without an address or with one of another source
- **THEN** the response is 400 with code `invalid_request`, and no source is asked

### Requirement: A folder can be opened
`POST <path>/api/open` with the type `folder` SHALL list the folders, artists, albums, playlists and songs directly in a folder, in the order of the source. Playlists SHALL be listed as albums. If the folder has at most 100 songs, their details SHALL be looked up, 25 at a time. At most 2,000 entries SHALL be listed, and the message SHALL say when there are more.

#### Scenario: A folder lists its entries by kind
- **WHEN** a folder with a subfolder, an artist, an album, a playlist and a song is opened
- **THEN** the subfolder, the artist, the song, and as albums the album and the playlist are listed

#### Scenario: The songs of a small folder have their details
- **GIVEN** a folder with 60 songs
- **WHEN** it is opened
- **THEN** every song has the title, artists and length that its lookup gave, in the order of the folder
- **AND** the source was asked for 25, 25 and 10 songs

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

#### Scenario: The source of a song is found by the scheme of its address
- **GIVEN** a source with the schemes `youtube` and `yt`
- **WHEN** an artist, album or folder is opened with the source `yt`
- **THEN** that source is asked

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
The song details and an unfolded song in the popup SHALL offer each artist and the album as a button that opens its page. An artist without an address SHALL be searched for by name in all sources. An album without an address SHALL be plain text.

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

#### Scenario: An album without an address is plain text
- **WHEN** the details of a song are shown whose album has no address
- **THEN** the album's name is shown, and it is not a button

#### Scenario: A song in the results leads to its album
- **GIVEN** results with an unfolded song whose album has an address
- **WHEN** the user presses the album, and then goes back
- **THEN** the album is shown, and then the same results

### Requirement: What was opened from the page leads back to it
An artist or album that was opened from the song details SHALL be one step in the browser's history. "Back", Esc, the close button and the browser's back button SHALL lead back to the page, at the same address and with the focus where it was. The last search SHALL be kept.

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
The start page of the popup SHALL offer "Browse folders", also beside recent searches. Each folder SHALL be one step deeper, and going back SHALL lead one step up to the same place without asking again. Searching, empty, failed, stopped and cut folders SHALL be said in words, with the way out that a search has.

#### Scenario: Browsing leads from the start page to an album and back
- **WHEN** the user presses "Browse folders", opens a folder and an album in it, and goes back four times
- **THEN** the album, the folder, the top folders, the start page and the page are shown in turn, each as it was

#### Scenario: Folders of a slow source come later
- **GIVEN** one of two sources has answered
- **THEN** its folders can be opened, the other source is named as searching, and "Stop" is offered

#### Scenario: A folder that failed can be tried again
- **WHEN** the source of an opened folder fails, and the user presses "Try again"
- **THEN** the popup names the source, and the folder is asked for again

#### Scenario: An empty folder says so
- **WHEN** an opened folder has no entries
- **THEN** the popup says "Nothing is listed here."

#### Scenario: A cut folder says so
- **WHEN** a folder has more entries than are listed
- **THEN** the popup says "Only the first 2000 entries are listed."

#### Scenario: A folder is added as a whole
- **WHEN** the user opens a folder with 2 to 100 songs and presses "Add to end" above them
- **THEN** one command is sent for the folder

#### Scenario: A folder with too many songs says so
- **WHEN** an opened folder has more than 100 songs
- **THEN** nothing is offered for all of them, and the popup says that they are too many to add at once
- **AND** each song can be added by itself

#### Scenario: Only what is known about a song is shown
- **GIVEN** a folder that gave only the names of its songs and albums
- **THEN** no row says "Unknown artist", and an unfolded song says nothing about a missing length

#### Scenario: Folders are used with the keyboard
- **WHEN** the user presses `/`, Down and Enter, and in the folders Down and Enter, and then Esc and Down
- **THEN** the top folders open, then the first folder, and then the second folder has the focus

### Requirement: Library pages hold any music and any user
The start page, the folders, the pages opened from the song details, and the details themselves SHALL meet the rules of `layout-robustness` with every odd track, in every template.

#### Scenario: No odd name breaks a library page
- **WHEN** every odd name is that of a folder, artist, album, song and source, at each screen size, folded and unfolded
- **THEN** nothing scrolls sideways, no text or control lies outside its container, and none covers another

#### Scenario: Every control of a library page can be tapped
- **WHEN** each control of these pages and of the song details is scrolled into view on a touch screen, also those named with one letter
- **THEN** it is at least 44 px wide and high, and a tap on its centre reaches it

#### Scenario: Every library page is readable and accessible
- **WHEN** the start page, the top folders, an opened folder and an album opened from the page are shown
- **THEN** the automated checks for contrast and accessibility find no violations
