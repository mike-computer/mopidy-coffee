# Design

- **One window, computed in the core.** `foldGroups` in `core/queue.ts` cuts the groups that `groupQueue` makes, so both templates show the same songs. Hidden songs are at the very start or end of the queue, never between shown ones.
- **Limits.** 1 of "Played", as the way back to the song just heard; 10 of "Next", about one screen. A group is only shortened when at least two songs would be hidden, because the button needs the room of one.
- **Random mode has one group.** It shows the current song and 10 around it, those after it first. One button shows all.
- **Whether a group is unfolded is kept in the store**, on this device until the group is short again or the page is reloaded. A song that is moved out of the shown part with the move buttons or keys unfolds its group, so that it does not vanish from under the user.
- **A song that is dragged stays in the shown part**, also before the current one in random mode: its row must not go while it is held. Its group is unfolded only when it was let go, because rows that come above the pointer would move the list.
- **The server decides what was played** when it clears, from the same `Look` as every other command. `POST api/queue/clear` takes `{"only": "played"}`; without it, it is the old command.
- **The focus** goes to the queue's heading when the button that had it is gone.
- **Line's route** runs straight on beside the buttons where songs are hidden, in the line of the song next to them.

## Failure modes

| Case | What happens |
| --- | --- |
| Backend slow, failing or missing | Not involved: only the tracklist is changed |
| Core busy | As for every command: a message, and the step may be tried again |
| Client disconnects mid-request | The command goes on |
| Concurrent sessions | A song that ended meanwhile is cleared too, because it was played |
| Empty or partial results | Nothing was played, or random mode: 204, nothing changes, and no button is shown |
