# covers Specification

## Purpose

Shows the cover of every song, artist and album that has one, in the player, the queue and the search, and lets Pour take its colours from the cover of the current song. Covers never delay the player or a search, never move a layout, and a drawing stays where there is none.

## Requirements

### Requirement: The server finds covers
`POST <path>/api/covers` SHALL take 1 to 10 addresses of songs, albums or artists, and answer for each with the ID of its cover, or null when it has none. It SHALL ask only the source that owns an address. An answer SHALL take no longer than 2 seconds once the sources are known; what is not known by then SHALL be left out and be ready for a later request.

#### Scenario: Covers of queued songs are found
- **GIVEN** two songs in the queue, of which one has an image
- **WHEN** a page asks for both covers
- **THEN** the answer has an ID for the first and null for the second

#### Scenario: A source that fails to find covers
- **GIVEN** a source that raises an error, one that cannot find images at all, and an address that no source owns
- **WHEN** a page asks for covers of all three
- **THEN** all are null, and only the first source was asked

#### Scenario: The smallest image that is wide enough is chosen
- **GIVEN** a song with images 64, 300 and 640 px wide
- **WHEN** its cover is loaded
- **THEN** it is the one of 300 px

#### Scenario: A slow source is asked once
- **GIVEN** a source that takes longer than the limit
- **WHEN** a page asks for a cover, gets an answer without it, and asks again after the source has answered
- **THEN** the second answer has the ID, and the source was asked once
- **AND** covers of other sources were in the first answer

#### Scenario: A list of covers that is not valid is rejected
- **WHEN** the list is missing, empty, longer than 10, or holds something other than texts of 1 to 2000 characters
- **THEN** the answer is 400 with the code `invalid_request`

#### Scenario: A cover that a source names as none does not hide the others
- **GIVEN** a source that answers for one of three addresses, and gives nothing usable for the others
- **WHEN** a page asks for all three
- **THEN** the one has an ID, and the others are null

### Requirement: Covers never hold up music
A source SHALL be asked for covers only when nothing else waits for it, with at most 10 addresses in one call. Searches, adding songs, commands and other sources SHALL NOT wait for covers, except for the one call that a source is already answering.

#### Scenario: A search goes before waiting covers
- **GIVEN** a source is answering for one batch of covers and a second batch is waiting
- **WHEN** a search arrives and the source is free again
- **THEN** it gets the search first and the second batch afterwards

#### Scenario: A slow cover delays neither commands nor other sources
- **GIVEN** a source that does not answer for covers
- **WHEN** a page sends a command, and another one searches in a second source
- **THEN** both are answered at once

### Requirement: The server delivers only images
`GET <path>/api/cover/<id>` SHALL deliver the image of an ID that the server has given out. An image on Mopidy's own web server SHALL be answered with a redirect to it. Any other SHALL be fetched by the server over `http` or `https`, with at most 3 redirects, 5 MB and 10 seconds, and be delivered only if its first bytes are those of a JPEG, PNG, GIF, WebP or AVIF file. Everything else SHALL be answered with 404.

#### Scenario: An image from another server is delivered
- **GIVEN** a cover whose server sends a JPEG file under a wrong content type
- **WHEN** the page loads it
- **THEN** the answer is that file as `image/jpeg`, with `nosniff`, for this origin only, and may be kept by the browser for a day

#### Scenario: An image of Mopidy's web server is redirected
- **GIVEN** a cover with the address `/local/a.jpg`
- **WHEN** it is loaded with the page at `/`, and at `/music/coffee`
- **THEN** a relative redirect leads to `/local/a.jpg` both times

#### Scenario: An unknown ID is not found
- **WHEN** an ID is loaded that the server has not given out
- **THEN** the answer is 404 with the code `not_found`, and nothing was fetched

#### Scenario: What is not an image is not delivered
- **WHEN** the server of a cover sends SVG, HTML, a compressed body, nothing, or an error
- **THEN** the answer is 404

#### Scenario: An image that is too large is given up
- **WHEN** the server of a cover sends more than 5 MB
- **THEN** the answer is 404, and the rest was not read

#### Scenario: An image that takes too long is given up
- **WHEN** the server of a cover keeps sending single bytes
- **THEN** the answer is 404 when the time limit is over

#### Scenario: Redirects stay on the web and are limited
- **WHEN** a cover redirects 3 times, 4 times, to a `file:` address, or once with a redirect with a huge body
- **THEN** only the first and the last are delivered, and the huge body was not read

#### Scenario: Scrolling past many covers breaks none
- **GIVEN** a page has asked for hundreds of covers within a moment, more than can be fetched within the time limit
- **WHEN** it loads the last ones
- **THEN** they are delivered, only a few of the others were fetched, and none counts as broken

#### Scenario: Covers in sight do not wait for others
- **GIVEN** a page has asked for 10 covers whose server does not answer
- **WHEN** it loads a cover from another server
- **THEN** it is delivered at once

#### Scenario: A proxy that cannot be used
- **GIVEN** a proxy in Mopidy's settings of a kind that the server cannot use
- **WHEN** a page is opened and loads a cover from another server
- **THEN** the page works, and the cover is answered with 404

#### Scenario: Pages share one download
- **WHEN** two pages load the same cover at the same time
- **THEN** it is fetched once

#### Scenario: A broken image is not fetched again
- **GIVEN** a cover that could not be loaded
- **WHEN** another page asks for it
- **THEN** it is answered as a song without a cover, and nothing is fetched

### Requirement: The page loads what is on the screen
The page SHALL load covers of the current song and the one after it first, and then only those on the screen, with at most one request for covers open at any time, so that a command always finds a free connection. It SHALL ask again after 5 seconds for a cover that took too long or when the connection was lost, while it is still wanted. It SHALL forget covers that are not on the screen when it holds more than 300.

#### Scenario: Covers take one connection
- **GIVEN** 30 covers on the screen
- **WHEN** they are loaded
- **THEN** there is never more than one request for covers open

#### Scenario: Only covers on the screen are loaded
- **GIVEN** a queue of 1,000 songs
- **WHEN** it is shown
- **THEN** fewer than 100 covers are asked for, and the last one is loaded after scrolling to the end

#### Scenario: The current song and the next one come first
- **GIVEN** 30 covers are waiting
- **WHEN** another song becomes the current one
- **THEN** its cover is loaded next, and then that of the song after it

#### Scenario: A cover that takes longer is asked for again
- **GIVEN** an answer that leaves out a cover, or a request that fails without an answer
- **WHEN** 5 seconds have passed and the cover is still on the screen
- **THEN** it is asked for again, and meanwhile the other covers were loaded

#### Scenario: An address that is too long holds back no others
- **GIVEN** a song on the screen whose address is longer than 2000 characters
- **WHEN** the covers on the screen are loaded
- **THEN** it keeps its drawing, and all others are loaded

#### Scenario: Covers out of sight are forgotten
- **GIVEN** 300 covers are held
- **WHEN** another one is loaded
- **THEN** the oldest one that is not on the screen is released

### Requirement: Every template shows covers
Every template SHALL show the cover above the drawing in the player, in the queue and in search results of songs, artists and albums, wherever it shows a drawing. The middle square of the image SHALL be shown, without black bars above and below an image of 4:3. A cover that arrives late SHALL NOT move or resize anything. Covers are decoration and SHALL be hidden from screen readers.

#### Scenario: Covers are shown everywhere
- **GIVEN** covers for a current song, a queued one, and a song, an artist and an album among search results
- **WHEN** they have been loaded
- **THEN** each is shown in its place

#### Scenario: The drawing stays without a cover
- **WHEN** a song has no cover, or its file is broken
- **THEN** its drawing is shown

#### Scenario: A late cover moves nothing
- **GIVEN** the player and a queue are shown with drawings
- **WHEN** the covers arrive
- **THEN** every control, text and reserved place keeps its position and size

#### Scenario: Odd covers fill their place
- **WHEN** covers are wide, tall, 3 px small, white or black
- **THEN** each fills the same place as the drawing, without breaking the layout

#### Scenario: Black bars are cut off
- **WHEN** a cover of 4:3 has black bars in its top and bottom eighth
- **THEN** only the part between them is shown

### Requirement: Colours follow the cover and stay readable
Pour SHALL take its colours from the cover of the current song, and those of the drawing until the cover is there or when there is none. Every pair of colours SHALL keep the contrast that the colour tables demand, whatever the cover. Line SHALL keep the colours of the sources.

#### Scenario: Pour takes its colours from the cover
- **WHEN** the cover of the current song arrives, and then a song without a cover plays
- **THEN** Pour changes to colours made from the cover, and then to those of the drawing

#### Scenario: Every cover gives enough contrast
- **WHEN** colours are made from covers of one colour, over the whole range of colours, and of two colours
- **THEN** every pair has a ratio of at least 4.5 for text and 3 for controls

#### Scenario: Line keeps the colours of the sources
- **WHEN** the cover of the current song arrives
- **THEN** Line's colours are the same as before

### Requirement: The ink drifts without wearing out the device
Pour's ink SHALL drift slowly while music plays, with at most 15 pictures a second. It SHALL come to rest within 5 seconds when playback stops, and SHALL NOT move on while nothing plays, while the page is hidden, or with `prefers-reduced-motion`. A change of size MAY draw the same picture again. Where WebGL is missing or fails, the still picture SHALL be shown.

#### Scenario: The ink drifts only while music plays
- **GIVEN** the ink is drifting
- **WHEN** playback is paused, and later goes on
- **THEN** no more pictures are drawn after 5 seconds, and then the ink drifts again

#### Scenario: The ink rests on a hidden page
- **GIVEN** the ink is drifting
- **WHEN** the page is hidden and shown again
- **THEN** nothing is drawn while it is hidden, and then the ink drifts again

#### Scenario: Reduced motion keeps the ink still
- **WHEN** the system asks for reduced motion, before or while the ink drifts
- **THEN** the still picture is shown and nothing is drawn

#### Scenario: Without WebGL the ink is still
- **WHEN** the browser has no WebGL, or takes it away while the ink drifts
- **THEN** the still picture is shown and everything else works
