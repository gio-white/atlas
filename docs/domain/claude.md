# Claude

## Purpose

Claude can read and update Atlas while you talk to it, from the Claude Code on Atlas's own computer
([decision 0041](../decisions/0041-claude-reaches-atlas-over-mcp.md)). It gets a short list of
tools, not the whole API, and Atlas keeps a list of what it changed.

## Concepts

- **MCP** (Model Context Protocol): how Claude is told which tools an app has and uses them.
- **Tool**: one thing Claude can do, such as "Add a task". What isn't a tool doesn't exist for it.
- **Change**: something a tool added or changed, kept in words so you can check it.
- **Repeat**: the same thing sent twice within two minutes.

### Connect it

With Atlas open, run this once in a terminal on the same computer (Settings → Claude has it with
Copy). When Atlas runs in WSL, that is the WSL terminal:

```bash
claude mcp add --transport http --scope user atlas http://127.0.0.1:8000/mcp
```

`claude mcp list` then says `atlas: … Connected`, and Claude Code asks before it uses a tool for the
first time. `claude mcp remove atlas -s user` takes it away. From a phone, continue that same Claude Code
session with Remote Control: Atlas itself stays reachable only from its own computer and your
private network.

## Data model

### ClaudeChange

The newest 200 are kept. Not exported, and `import --replace` leaves them.

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `made_at` | datetime | UTC |
| `tool` | str | the tool's name |
| `words` | str | what it did, as Settings shows it |
| `asked` | json | what Claude sent, with days and times worked out |
| `answer` | json | what it was told, given again to a repeat |

## Rules and calculations

- **Each tool asks the same routes as the web app** (`door.rs`), inside the program. Every rule and
  refusal of the web app therefore holds, and Claude reads streaks, progress, and scores instead of
  working them out.
- **What a tool can do** is fixed in `tools.rs`:

  | Tool | Does |
  | ---- | ---- |
  | `find` | Finds quest items, habits, metrics, and notes that hold every word given |
  | `get_day`, `get_week` | A day (from today on with its plan), and the week around a day |
  | `get_habits` | Every habit on a day, with its rule and streak |
  | `get_quests` | All ambitions and side quests, or one ambition, goal, or side quest in full |
  | `list_tasks` | Tasks: open ones unless a status is asked for |
  | `get_sleep`, `get_screen_time` | Up to 60 nights; a day, week, or month of screen time |
  | `get_values` | The metrics you log on, and up to 100 of the newest values |
  | `add_task`, `change_task`, `place_task` | Add a task, change or complete it, move it |
  | `answer_habit` | Done, not done, or no answer, on a day |
  | `log_value`, `change_value` | Log a value, correct one |
  | `add_note` | A note, on a quest item or habit or on nothing |
  | `plan_session`, `change_session` | Plan a session; move it or say what became of it |

- **Nothing can be deleted, archived, or imported**, and sleep and screen time can't be written
  ([decision 0004](../decisions/0004-device-data-is-display-only.md)). Logging on a screen app's or
  the journal's metric is refused: only metrics of origin `manual` or `habit` take values.
- **A repeat is added once.** A tool that adds something gives back its first answer when it gets the
  same arguments within two minutes, and says so. `again: true` adds it anyway. Changes take turns,
  so two at the same moment are recognised too.
- **Days and times** are the person's own: `today`, `yesterday`, `tomorrow`, or a date; times are local.
  Answers show them the same way.
- **Answers are short**: empty fields, bookkeeping, and what is only for drawing are left out.
- **A refusal is an answer**: Claude reads why ("task 9999 not found") and can put it right.
- A change and its line in the list are saved one after the other, not in one transaction: a program
  stopped exactly between them keeps the change without its line.
- Text you wrote reaches Claude as data, and it is told so. A note that came from somewhere else could
  still try to steer it, which is one reason it can't delete.

What Claude reads goes to Anthropic, like everything you show it. Atlas itself sends nothing.

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/claude/changes` | The newest 50 changes: `id`, `made_at`, `words` | implemented |

The tools are at `/mcp`, in MCP over HTTP, each message on its own (no sessions). It has no key: the
checks in [who may call](../architecture/api-conventions.md#who-may-call) come first, as for every
address, and then one more: the request must be made on Atlas's own computer. Under the `ts.net` name
your other devices use, or passed on by `tailscale serve`, it is refused with 403. The protocol comes from `rmcp`, the official Rust kit.

Code: `server/src/claude/` (`tools.rs` the tools, `door.rs` from a tool to the routes and back,
`mod.rs` the protocol and the list of changes).

## Screens

**Settings → Claude** (`ClaudeSettings`):

- **Connect**: the command with Copy. It always holds `127.0.0.1`, since Claude Code runs on Atlas's
  computer, with the page's own port when the page is open there and 8000 otherwise. Then what Claude
  can and can't do.
- **What Claude changed**: each change in words and when, newest first, or that there is nothing yet.
  To put one right, change it where it lives.

## Tests

- `server/src/claude/tests.rs`: every tool on the demo data, repeats, refusals, the list, and MCP
  itself through the same checks as every request
- `web/src/lib/claude.test.ts`, `web/src/components/settings/ClaudeSettings.test.tsx`

## Status

Implemented. Claude Code 2.1.358 connects and lists the tools, and each tool was called over HTTP on
the demo data. A whole conversation, and Atlas in WSL, have not been tried yet.
