# 0041 — Claude reaches Atlas over MCP, on this computer

Status: accepted (2026-12-28, Giorgio's pick "MCP on your computer only").

## Context

Giorgio wants to tell Claude things and have Atlas updated, and to ask about the week. Claude Code
could already send plain HTTP requests, but then it guesses at about a hundred routes, some of them
deletes, and gets answers up to 100 KB. The Claude app and claude.ai reach only public addresses.

## Decision

- **An MCP server inside Atlas**, at `/mcp`: no second program to start or keep in step.
- **This computer only.** No public address and no login, so [0033](0033-who-may-talk-to-atlas.md)
  stands. From a phone, Claude Code's Remote Control steers the session on the computer.
- **A short list of tools chosen by hand**, each asking the routes the web app uses, so no rule exists
  twice.
- **No delete, no import, and no writing of sleep or screen time** in this version.
- **Atlas keeps what Claude changed**, in words, in Settings.

Not chosen: a file of instructions for the plain API (nothing would stop a delete), and a public
address with a login (much more to build and to guard; it can be added to this later).

## Consequences

- The web app stays the only screen ([0003](0003-web-app-is-the-only-frontend.md)). Claude is a second
  way to capture and correct, never a second place that works things out.
- Device data stays display-only ([0004](0004-device-data-is-display-only.md)).
- Atlas's models for voice stay local ([0017](0017-local-models-for-capture.md)), but what Claude reads through a
  tool goes to Anthropic. That happens only when you ask Claude something.
- A new feature reaches Claude only when someone adds a tool for it.
- The server gains the `rmcp` crate and what it brings.

See [Claude](../domain/claude.md).
