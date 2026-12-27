# Changelog

## Unreleased

- Fixed the rail losing every prompt before an auto-compaction whose boundary names a logical parent Claude Code never wrote to the transcript: the rail now goes on from the tail of the boundary's preserved segment, which is the last row before the boundary

## 0.11.0

- Added a card to the top of the vertical rail: it shows the prompt being read, dim, and hovering a row paints that prompt's card over it, the text folded over up to three rows and a summary of its turn on the row under them, as the horizontal and below rails show on hover (#81). A pane too short for every prompt now keeps a window of rows around the prompt being read, `⋮` marking the rows above and below it, and drops the card when it would leave fewer than three rows
- Added a way back to a vertical rail you closed: closing the pane by its close mark, or with `ctrl+x x` once `ctrl+x tab` has given it the focus, folds the rail away for the session, a reload of the mod too, and the band above the prompt keeps one line in its place, the prompt being read and where it is among the others (`━ #3/12 …`), which opens the pane again on a click. The same line stands in for a pane Claude Code keeps undrawn on a terminal too narrow to seat it. `/prompt-rail`, `/prompt-rail vertical` and `/prompt-rail-toggle` open it again too. The fold belongs to the session, so it stays through a `/clear` or a resume (#81)
- Fixed a click on the rail that could leave Claude Code noting `ui.press hook skipped: threw ... no handler is held under handle N`: the rail now hands the press on before it redraws (#81)

## 0.10.0

- Added a "Classic hooks" row to `/config` (#69): on a machine with managed settings or in a Team or Enterprise organization, Claude Code notes each session that the security default skipped prompt-rail's `classic.SessionStart` and `classic.Stop` hooks; turning the row off registers neither hook, which silences those notes and changes nothing else there, since the rail finds the transcript on its own. It stays on by default: without the classic hooks, a session resumed from another directory, or an install loaded with `--plugin-dir`, leaves the rail no transcript to read
- Added a one-time survey asking whether to star the repository on GitHub (#78): after 10 jumps, a jump in a later session shows one line in the band above the prompt, `1: Star it with gh` or `0: No thanks`, as Claude Code's own surveys read; a first `1` asks to confirm and a second stars it with your own `gh` login, so a `1` typed to start a prompt stars nothing. The survey goes 30 seconds after it is drawn or when you send a prompt, never to come back. The privacy section of the plugin's README says what is counted and run
- Fixed the horizontal rail sitting above other mods' lines in the band on Claude Code 2.1.325, which stacks one row of the band for each plugin: the rail's row now goes last, so the bars stay beside the prompt (#78)

## 0.9.0

- Added the below layout (#70): `/prompt-rail below`, or `below` in the "Rail mode" row of `/config`, draws the bars on a row of their own under the hint line below the prompt input, next to the status line, with the prompt being read beside them and `‹` `›` to step to the previous or next one; hovering a bar shows its prompt and turn there, and Claude Code's own hint line stays as it draws it. It is the terminal's; the desktop app draws the rail above the prompt
- Added a picture of where the rail sits around the prompt input to the answer of `/prompt-rail <layout>`, since `/config` shows a setting's help on one line

## 0.8.2

- Fixed the rail missing earlier prompts and turn details on a machine with managed settings or in a Team or Enterprise organization (#69): Claude Code's security default keeps the classic hooks from installed plugins there, and the rail learned the transcript's path from them alone; it now finds the file where Claude Code keeps it, reads it again as each turn ends, starts its list over on a `/clear` or resume, and says once when no transcript can be found
- Fixed the rail listing messages no person typed as prompts once it read the transcript, such as another Claude session's message, a subagent's hand-back, a teammate's or coordinator's message, a plugin's prompt or a follow-up the engine sends on its own: the rows drawn live were already left out, but the transcript read went by the text alone; it now leaves out what the engine marks as another's (its origin, or meta), and the engine's framing of such messages where older builds marked nothing

## 0.8.1

- Fixed the rail hiding what other mods draw in the band above the prompt, such as a prompt-cache meter: it drew its own tree there without passing the band on; their lines now stay, above the rail, so the bars keep their place beside the prompt

## 0.8.0

- Fixed the rail staying empty on Windows for a transcript over 4 MiB (#57): it streamed the file with `tail`, which most Windows sessions do not have on their PATH; where `tail` cannot start, a file on a Windows drive or share is now streamed by PowerShell
- Fixed the warning that a large transcript could not be read going unseen when a resumed session raised it before the session was bound; it is now said once the session starts
- Added `/prompt-rail-toggle`, a bare command for a keybinding (`command:prompt-rail-toggle` in `~/.claude/keybindings.json`): it hides the rail, or brings it back in the layout last on (horizontal until another was used)

## 0.7.1

- Fixed the horizontal rail in the Claude desktop app drawing a hovered prompt's card over the dim line of the prompt being read, so both texts showed at once; there the line above the bars now shows the hovered card alone, and the prompt being read is named beside the bars, with room kept for it however many bars there are
- Fixed the horizontal rail in the desktop app lighting two bars at once, the app's focus ring on one and the hover on another; the bars there take clicks, not the focus ring
- Changed a jump the desktop app cannot make to say once a session, in plain words, that jumps cannot land there, instead of the engine's "transcript not scrollable here" on every click
- Fixed every toast starting with "prompt-rail: prompt-rail:", since the engine already names the plugin

## 0.7.0

- Added `/prompt-rail-next` and `/prompt-rail-prev`, which take no argument, so a keybinding (`command:prompt-rail-next`) can step through the prompts, mid-turn too
- Added `/prompt-rail <n>` (or `#<n>`), `first`, `last` and `find <words>` to jump to a prompt by its number, to the oldest or newest, or to the newest prompt that holds the words
- Added keyboard selection to the horizontal rail: `ctrl+x tab` rings the bar of the prompt being read, `←` `→` move the ring across the bars on screen and show its prompt for a few seconds, `Enter` jumps there, `Esc` returns to the prompt input
- Fixed a jump to one of the last prompts marking an earlier one as read: when its turn is too short to scroll to the top, the rail now stays on the prompt jumped to until you scroll or a new turn starts

## 0.6.1

- Fixed the heavy bar jumping for a moment to a later prompt, the newest while a turn runs, as the transcript scrolled: a row that stays whole in the viewport does not report while others scroll past it, so the rail lost the row at the top; it now keeps each row until it reports that it left, and places the reader after a jump it makes, whatever rows left without saying so

## 0.6.0

- Removed the digit hotkeys from the vertical pane: a click focuses the pane, so the first nine rows grew a `1:` prefix and shifted under the pointer, and the digits reached only the oldest nine prompts; a click and `/prompt-rail next` and `prev` jump to a prompt

## 0.5.3

- Fixed a prompt showing up as two or three bars when it did not go straight into a turn: one queued while a turn ran, one delivered into the running turn, or one sent from Remote Control; it now shows one bar from the moment it is sent, which takes its stored row once that is drawn
- Fixed prompts in a long session being listed in the order their rows were drawn (close to reverse after a reload), with older prompts missing and no turn details, because a transcript over 4 MiB was never read; it is now read with `tail`, from where the last read ended, without holding the session while it loads
- Fixed a prompt drawn under an id the engine derives from its stored uuid being listed twice, placing the reader under the newest prompt, and refusing jumps
- Changed a prompt delivered into a running turn to be listed on its own, with the turn's details staying on the prompt that started it

## 0.5.2

- Fixed a prompt sent while an artifact is open in the viewer being listed as the `<artifact-view-context>` block the engine puts ahead of it; the rail now shows the typed text, and a tag typed by hand is kept as typed

## 0.5.1

- Fixed jumping to a prompt and then scrolling flipping the heavy bar back to the prompt jumped to, and sometimes moving the transcript a turn away; the rail now redraws only its own sites, not every transcript row it hooks

## 0.5.0

- Changed the default mode to the horizontal rail above the prompt, since the engine seats an unasked pane only from 144 columns; a mode already chosen stays as it is
- Added CI that validates and tests the plugin on every push and pull request, and weekly against the latest Claude Code
- Changed the README to say the desktop app shows no rail

## 0.4.0

- Changed the plugin's name from turn-rail to prompt-rail: the `/prompt-rail` command, the pane id, the mode setting key and the marketplace entry take the new name, and the repository moves to oikon48/prompt-rail

## 0.3.1

- Fixed `/turn-rail <mode>` failing where the setting has no /config row, as in the desktop app's SDK sessions; the mode now applies to the session and a toast says it was not saved
- Fixed a mode kept for the session only being lost when the module reloads

## 0.3.0

- Added an off mode, chosen in the mode setting or with `/turn-rail off`
- Changed the horizontal rail to a text line over one row of bars, the bar of the prompt being read heavy
- Changed the text line to show the newest prompt while none is on screen
- Removed the colored turn marks; how a turn went stays in its hover card
- Removed the status line position, so the rail never pins a status line
- Fixed the focus ring lingering on the horizontal rail's bars and the vertical pane's rows

## 0.2.0

- Added a hover card that sums up each turn: its duration, tool calls, edited files and how it ended
- Added a dotted tick for prompts that cannot be scrolled to
- Added a mode setting in /config, and `/turn-rail next` and `prev` as keyboard routes
- Added digit hotkeys for the first nine rows while the vertical pane has the keyboard
- Fixed slash-command rows and interruption notices being listed as prompts
- Fixed replies the transcript read has not seen yet placing the reader under the prompt before
- Fixed abandoned branches staying listed after /rewind
- Fixed the rail showing while a subagent's transcript is in view; it now holds a note

## 0.1.0

- Added a rail of the session's prompts, as a pane beside the transcript or a band above the prompt; hover a tick to read a prompt and click it to jump there
- Added listing of prompts from the stored transcript, so a resumed session shows its earlier prompts
- Added separate entries for a repeated prompt
