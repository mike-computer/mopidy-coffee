## ADDED Requirements

### Requirement: A moved song stays among those to come
While a move is not done yet, the page SHALL show the song behind the current one or what was heard, also when that changes meanwhile. A song that has started SHALL NOT be moved.

#### Scenario: A song that is dragged to the front stays in front of the others
- **GIVEN** the user drags a song to the front, or has pressed "to the front"
- **WHEN** the next song starts before the move is done
- **THEN** the song stands right behind the new current one, and the drag goes on

#### Scenario: A dragged song that starts to play is not moved
- **WHEN** the song under the finger becomes the current one
- **THEN** the queue is shown as the server has it, and nothing is sent when it is let go

### Requirement: Undo in any order keeps heard songs heard
In a queue whose music has ended, songs that come back by an undo SHALL count as heard if they were, whatever the order in which steps are undone.

#### Scenario: Steps undone in another order keep heard songs heard
- **GIVEN** a queue of two songs that was heard to its end, a song that was added since, and the two were removed, or cleared after the first was removed
- **WHEN** only the first step is undone, and somebody presses play
- **THEN** the added song plays
