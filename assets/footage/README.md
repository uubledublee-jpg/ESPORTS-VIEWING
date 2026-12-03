# Match footage for the stadium big screen

Put one match clip in this folder (`.mp4`, `.webm`, `.m4v` or `.mov`) and list its events in
`events.json`. The stadium page then plays the clip on the big screen and fires each event
at its time in seconds while the clip plays. Without a clip, the screen shows a
"footage plays here" frame.

Clip files are kept out of git (see `.gitignore`), so they are not uploaded with the site.

`events.json`:

- `video` (optional): the clip's file name. Leave it out and the first video file in this
  folder is used.
- `game`: `lol` or `cs2`.
- `events`: one entry per event: `t` (seconds into the clip), `event`, `team`.
  - League of Legends events: `dragon`, `fight`, `baron`, `nexus`; teams `Blue`, `Red`.
  - Counter-Strike 2 events: `plant` (team `T`), `round`, `clutch`; teams `CT`, `T`.
    After `plant`, use `defuse` or `explode` (no team) to end the countdown.
