# search-engine Specification

## Purpose

Finds and opens tracks, artists and albums in every source of a Mopidy server, so that a slow source delays only those who wait for it.

## Requirements

### Requirement: One search asks every source
`POST <path>/api/search` SHALL search tracks, artists and albums in every backend that has a library. The response SHALL be a stream of messages: first the list of sources, then one result message per source as soon as that source has answered, then an end message. Each source SHALL end with the status `done`, `failed`, `timed_out` or `not_supported`.

#### Scenario: The first message arrives before any source has answered
- **GIVEN** no source has answered yet
- **WHEN** a search is sent
- **THEN** the list of sources with their names arrives, each `searching` or `not_supported`

#### Scenario: Results arrive as soon as their source has answered
- **GIVEN** a fast and a slow source
- **WHEN** a search is sent
- **THEN** the results of the fast source arrive while the slow one is still searching

#### Scenario: A source that cannot search is reported as not supported
- **WHEN** a backend has a library but no search of its own
- **THEN** its status is `not_supported` from the first message on, and it is not asked

#### Scenario: A source that fails does not affect the others
- **WHEN** one source raises, returns something other than a search result, or its backend has stopped
- **THEN** its status is `failed` and the error is logged
- **AND** the other sources deliver their results

#### Scenario: A source that is too slow is reported as timed out
- **WHEN** a source has not answered 20 seconds after the search was sent
- **THEN** its status is `timed_out`, with the results it has given so far

#### Scenario: A complete stream has an end message
- **WHEN** every source has a final status, or there is no source to ask
- **THEN** the last message says that the search is complete

### Requirement: Invalid requests are rejected before any source is asked
Requests SHALL follow the rules of all requests that change something (JSON, `Origin`). Invalid ones SHALL get status 400 and code `invalid_request`.

#### Scenario: An invalid search is rejected
- **WHEN** the session or the text is missing, empty, too long or not a text, the text has no letter, digit, punctuation mark or symbol to search for (only spaces or invisible characters, for example), or a requested source does not exist
- **THEN** the response is 400 with code `invalid_request`, and no source is asked

#### Scenario: An invalid open request is rejected
- **WHEN** the source or the type is unknown, an album has no URI, an artist has no name, or the URI belongs to another source
- **THEN** the response is 400 with code `invalid_request`, and no source is asked

#### Scenario: Another website cannot search
- **WHEN** a search or open request has the `Origin` of another website
- **THEN** the response is 403 with code `forbidden_origin`

### Requirement: A slow source delays only those who wait for it
The system SHALL send a backend at most one library call at a time and keep further ones in its own queue. A busy source SHALL NOT delay other sources, core, the web server, or playback of tracks from other sources. Playback of a track from a busy source has to wait for the running call; waiting searches SHALL give way while somebody else uses the backend, but only for a bounded number of that client's calls.

#### Scenario: A slow source delays neither other sources nor core nor the web server
- **GIVEN** one source is stuck in a search and searches of other sessions are waiting for it
- **WHEN** another session searches, core is asked to change the volume, and a client requests the version
- **THEN** the results of the other sources, core and the version all answer while the first source is still stuck

#### Scenario: A track of another source starts while a source is stuck
- **GIVEN** one source is stuck in a search
- **WHEN** a track of another source is played
- **THEN** it starts while the first source is still stuck

#### Scenario: Playback goes before waiting searches
- **GIVEN** a source is searching and another search is waiting for it
- **WHEN** a track of that source is played
- **THEN** it starts before the waiting search is sent to the source

#### Scenario: A busy backend delays a search by a bounded number of calls
- **GIVEN** another client calls the backend again and again without a break
- **WHEN** a search is sent
- **THEN** the backend gets the search after a few of those calls

### Requirement: Sessions share a source fairly
Calls to a source SHALL run in the order in which they were asked for. Each page SHALL name its session, and a session SHALL search for at most one text at a time.

#### Scenario: Sessions take turns at a busy source
- **GIVEN** three sessions search for different texts
- **WHEN** a source can only answer one at a time
- **THEN** it is asked in the order in which the searches arrived

#### Scenario: Too much waiting work is refused
- **GIVEN** 100 calls are waiting for a source
- **WHEN** another one is asked for
- **THEN** that source is reported as `failed` at once, and the waiting ones are kept

### Requirement: Searches that nobody wants are dropped
A search SHALL be dropped when its client disconnects or when its session searches for another text. Calls that no one else waits for and that were not sent yet SHALL never reach the backend. A stream that was replaced SHALL end with a message that says so.

#### Scenario: A newer search replaces the older one and its retries
- **GIVEN** a session's search and a retry of the same text are waiting for a busy source
- **WHEN** the same session searches for another text
- **THEN** both older streams end as replaced, and their text never reaches the source

#### Scenario: Searches of other sessions are not replaced
- **WHEN** two sessions search for different texts
- **THEN** both get their results

#### Scenario: Retrying one source leaves the search running
- **GIVEN** one source has failed and another is still searching
- **WHEN** the session sends the same text, perhaps in other case or with other spaces, for the failed source only
- **THEN** only that source is asked, and the first stream continues

#### Scenario: Opening an album leaves the search running
- **GIVEN** a session's search is still running
- **WHEN** the session opens an album
- **THEN** the search continues

#### Scenario: A search whose client has left is not sent
- **GIVEN** a search is waiting for a busy source
- **WHEN** its client disconnects
- **THEN** the search never reaches the source

#### Scenario: A client that does not read its results is disconnected
- **WHEN** a client has not taken a message within 30 seconds
- **THEN** its connection is closed and its waiting calls are dropped

### Requirement: The same question is asked once
Identical calls SHALL be shared while they wait or run. Answers SHALL be kept for 5 minutes within a fixed size, except failures and empty ones, because backends often answer with nothing when they have failed, and except the stored playlists and what is in them, which anybody may change at any time.

#### Scenario: Identical searches share one call
- **WHEN** several sessions search for texts that differ only in case or spaces
- **THEN** each source is asked once and all sessions get the results

#### Scenario: One of two identical searches can leave
- **GIVEN** two sessions wait for the same call
- **WHEN** one of them disconnects
- **THEN** the other one gets its results

#### Scenario: A repeated search is answered from the cache
- **WHEN** a text is searched again within 5 minutes
- **THEN** the results arrive without asking the source

#### Scenario: Failures and empty answers are asked for again
- **GIVEN** a source has failed or found nothing
- **WHEN** the text is searched again
- **THEN** the source is asked again

#### Scenario: A retry after a timeout gets the late answer
- **GIVEN** a search has timed out while the source was working on it
- **WHEN** the source answers and the text is searched again
- **THEN** the results arrive without asking the source again

#### Scenario: Old and excess answers are forgotten
- **WHEN** an answer is older than 5 minutes, or newer answers need its place
- **THEN** the source is asked again

#### Scenario: A stored playlist is read anew every time
- **GIVEN** the playlists were listed and one of them was opened
- **WHEN** another program adds a playlist and changes the opened one, and both are asked for again
- **THEN** the new playlist is listed, and the opened one has its new songs

### Requirement: Results look the same whatever the source returns
Each result message SHALL contain tracks, artists and albums. When a source returns only tracks, artists and albums SHALL be derived from them. When a source can list its names, artists, albums and titles SHALL be found by any beginning of a word, whatever their case and accents. Duplicates within a source SHALL be merged: the same address, and in a search also the same title, artists and length. When the second step of a search fails, its status SHALL be `failed`.

#### Scenario: Artists and albums are derived from tracks
- **WHEN** a source returns only tracks
- **THEN** the artists and albums of those tracks that match the text are listed

#### Scenario: Artists and albums named by the source are kept
- **WHEN** a source returns artists or albums itself
- **THEN** those are listed, and the source is asked only once

#### Scenario: Accents and case do not hide a song
- **GIVEN** a source that lists its names, with a song "Mưa Hồng" that its own search does not find for "mua"
- **WHEN** "mua" is searched
- **THEN** the song is found

#### Scenario: An artist is found among many other matches
- **GIVEN** a source that lists its names and returns 100 other tracks for "queen"
- **WHEN** "queen" is searched
- **THEN** the artist "Queen" is listed first

#### Scenario: Missing metadata does not hide a track
- **WHEN** a track has no title, artist, album or length
- **THEN** it is listed with a title made from its URI

#### Scenario: Only what can be opened is listed
- **WHEN** a derived artist has no URI, or an album has none
- **THEN** the artist is listed, because it can be opened by name, and the album is not

#### Scenario: Duplicates within a source are merged
- **WHEN** a source returns the same URI twice, or the same title, artists and length under two URIs
- **THEN** the track is listed once

#### Scenario: Special characters do not break a search
- **WHEN** the text has an unpaired quote, parentheses, or a word such as OR in capitals
- **THEN** each source gets a text that it can search for

#### Scenario: A search that fails halfway keeps its rows and says so
- **GIVEN** a source that finds a song, but then cannot list its names
- **WHEN** it is searched
- **THEN** its status is `failed`, and the message has the song

### Requirement: Results have one predictable order
Within each source and type, names equal to the text SHALL come first, then names that start with it, then names in which every word starts a word, then other matches. Case, accents, punctuation and underscores SHALL NOT matter, in any script. Equal matches SHALL keep the order of the source.

#### Scenario: Exact matches come first and then prefixes
- **WHEN** "mua" is searched and a source returns "Chiều mưa", "Mưa hồng" and "Mưa"
- **THEN** they are listed as "Mưa", "Mưa hồng", "Chiều mưa"

#### Scenario: Words are recognised in every script
- **WHEN** "duong" is searched for "Đường về", "हिन्दी" for "हिन्दी गाना", or "hong" for "mua_hong.mp3"
- **THEN** the name matches at the beginning of a word

#### Scenario: Songs of an artist with that name come early
- **WHEN** the text is the name of an artist
- **THEN** that artist's songs are listed together with the titles that start with the text

#### Scenario: Equal matches keep the order of the source
- **WHEN** two tracks match equally well
- **THEN** they stay in the order in which the source returned them

#### Scenario: Long results are cut after ordering
- **WHEN** a source returns more than 100 tracks, 50 artists or 50 albums
- **THEN** the best matches are listed

### Requirement: Artists and albums can be opened
`POST <path>/api/open` SHALL return the songs of an album, or the songs and albums of an artist, from one source, which may be named by its ID or by any of its URI schemes, as the same kind of stream with the same limits, statuses and sharing as a search.

#### Scenario: An album is opened in its own order
- **WHEN** an album is opened
- **THEN** its songs are sorted by disc and track number if all have one, and otherwise keep the order of the source, as those of a playlist always do

#### Scenario: An opened artist shows songs and albums
- **WHEN** an artist is opened whose source lists the artist's songs and albums
- **THEN** both are listed with full details, and the search for the artist's name adds what the list lacks

#### Scenario: An artist without a URI is opened by name
- **WHEN** an artist that has only a name is opened
- **THEN** the songs and albums by that artist are listed, and none by other artists

#### Scenario: An album that no longer exists is empty
- **WHEN** a source finds nothing for the URI
- **THEN** its status is `done` without songs

#### Scenario: A source that cannot open albums is reported as not supported
- **WHEN** an album is opened whose source has no lookup of its own
- **THEN** the status is `not_supported`

#### Scenario: The source of a song is found by the scheme of its address
- **GIVEN** a source with the ID `youtube` and the schemes `youtube` and `yt`
- **WHEN** an artist, album or folder is opened with the source `yt`
- **THEN** that source is asked

#### Scenario: An opened album lists songs that look alike
- **GIVEN** an audio book of twelve parts with the same title, artist and length
- **WHEN** it is opened or added
- **THEN** it has all twelve

#### Scenario: What is cut from an opened page is said
- **WHEN** an artist with 80 albums, and an album with 501 songs are opened
- **THEN** all 80 albums are listed, and of the songs the first 500, with a message that says that there are more

### Requirement: Links are looked up in the source that owns them
When the whole text of a search is a URI of an installed source or a web address, only the owner SHALL be asked. Links to YouTube and Spotify SHALL be translated to the URIs of their source.

#### Scenario: A pasted URI is looked up only in its source
- **WHEN** the text is the URI of a track, an album or a playlist
- **THEN** only the owning source is asked, and its songs are listed

#### Scenario: A link to an artist or channel is browsed and never looked up
- **GIVEN** a source that can be browsed
- **WHEN** the text is the URI of an artist or a channel
- **THEN** the songs, albums and playlists that the source lists there are the result
- **AND** that URI is never looked up, even if nothing is listed

#### Scenario: A web link leads to its source
- **WHEN** the text is a web link to a YouTube video, short, playlist or `/channel/ID`, or to a Spotify track, album, artist or playlist
- **THEN** the matching URI is looked up in that source
- **AND** a video that is linked inside a playlist is one song

#### Scenario: A link that no source can open finds nothing
- **WHEN** the source of a link is not installed, or the link leads to something else on that website, such as YouTube's `/@name`
- **THEN** the stream is complete without results, and no other source is asked

#### Scenario: An address about which nothing is known is still listed
- **WHEN** the source of a pasted address returns a track that has only its URI, as for a dead address, a web page or a stream without metadata
- **THEN** it is listed with a title made from the address and without a length

#### Scenario: Words with a colon are searched normally
- **WHEN** the text is "AC:DC" or "re: hello"
- **THEN** every source is searched for it
