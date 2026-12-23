# Connecting an agent

An agent reaches the board through a connector: an [MCP](https://modelcontextprotocol.io) server that the board itself runs
at `http://127.0.0.1:7771/mcp/<project>`. There is nothing to install and no key to keep. Claude Code, Codex, Cursor, opencode
and other agents that speak MCP over HTTP can use it.

## Connect a project

```sh
npx ai-delivery-board@latest connect shop                       # shows what would change in the project
npx ai-delivery-board@latest connect shop --write               # writes it
npx ai-delivery-board@latest connect shop --remove --write      # takes it back, except the lines in .gitignore
```

In a clone of the board the same command is `npm run connect -- shop`.

It edits files in place and stops before writing anything if one of them is in another encoding, has comments in JSON or
already has a server named `kanban`.

The command connects all agents at once and adds three things to the project folder:

- **One text about the board for every agent**, in `AGENTS.md`. Codex, Cursor and opencode read it by themselves, and so does
  Claude Code while the project has no `CLAUDE.md`. If there is one, the text goes there too, unless it takes `@AGENTS.md` in.
- **The address of the board** for each program, because they have no common file for it: `.mcp.json` (Claude Code),
  `.codex/config.toml`, `.cursor/mcp.json`, `opencode.json`. To connect only some of them, add `--for claude,codex`.
- **The board's logs** in `.gitignore`.

Then start the agent in the project again. Claude Code asks once whether to trust the server; Codex reads a project's config
only in a trusted project. Ask the agent: "What is on the board?"

**Several projects.** Run the command for each one. An address opens one project, so an agent in `shop` does not write to
`billing`. If one agent needs two boards, add the second under the name `kanban-<project>`: its spend then goes to that
project's cards.

**Only for yourself.** Add `--local`: nothing that git tracks changes. The new files are listed in `.git/info/exclude`, a
private twin of `.gitignore`. There is no private file that all agents read, so the connector itself tells them how to begin.
Only for Claude Code, in a project with a `CLAUDE.md`, the text also goes to `CLAUDE.local.md`.

**Disconnecting.** `--remove` takes out what the command added. The cards and logs stay in the project's `board/`, and a copy
of them goes to `archive/<project>/<time>/` in the folder of the board, with the files that went and an `about.json`. You can
analyse it later, even if the project is gone. Git ignores the archive.

**Messages in another language.** Add `"headers": {"Accept-Language": "ru"}` next to `url`.

## What the agent can do

| Tool | What it does |
|---|---|
| `start` | The first call: how to work here, who accepts, what you moved, what is in work, the top of the inbox |
| `list_cards`, `get_card` | Find cards, one line each; read one in full, with what stops its next move |
| `create_card`, `update_card` | Create a card; change its state, next step, criteria or record |
| `move_card` | Take a card into work, hand it over in Verify with what it decided by itself and, for a big or sensitive card, a short report |
| `take_card`, `leave_card` | Say "I am working on this", or stop |
| `ask_human`, `close_question` | Put a choice that is yours on the card, with options; close it when you have answered in the chat |
| `trash_card` | Take off the board what will not be done, with a reason |
| `ack_journal` | Say that your moves and answers were taken into account |

There is no tool to delete, archive, commit, push, change a WIP limit or decide who accepts work. Answers are short on
purpose: a list has a line per card, and the text of a card comes only when asked for.

## Several agents at once

The board gives a card to one agent at a time. An agent takes it with its first write in Plan or Build, or with `take_card`,
and gets a key that it shows from then on. Others see "taken" and are refused, even a second conversation of the same agent. The
card is free again in Verify, two hours after the last write, or when you press **Free the card** in its window. You are never
stopped yourself.

The board protects cards, not files. Two agents in one folder share one git index, so one commit can pick up the files of
both. Give each agent its own folder:

```sh
git worktree add ../shop-K-012 -b K-012-guest-checkout
```

The board is reached by its address, so an agent in the new folder works with the same cards. With `--local` the config file
stays in the first folder: copy `.mcp.json` over. The **Commit** button of the board works
in the first folder too; work from a second folder goes to the repository through its own branch and pull request.

## Pull requests

Put the card id first in the title or the branch, `K-012 guest checkout`, and the card shows the pull request with its state and
checks. A number that does not name the card goes into the Pull request field, or the agent writes it. The board asks GitHub
through `gh`, so sign in once with `gh auth login`. Failed checks turn the number on the card into a warning. They do not close
Release: you decide.

## Who accepts work

The pencil in the header of the Release column decides, for each project:

- **By hand on this page** (the default). An agent stops in Verify, you move the card.
- **Also by an agent, on my word.** You write "accepted" in the chat, and the agent moves the card to Release and quotes you.
  The quote stays on the card. The other conditions do not change: Verify first, all criteria checked.

In the second mode the board trusts the agent to quote you honestly. It cannot check that; it can only show you the quote.
For work with a high price of error keep the first mode.

## What an agent asks you

When a choice is yours to make, the agent puts a question on the card: what has to be decided, 2 to 4 options and which one it
advises. The card gets a question mark. You choose in the card window or write your own answer; nothing is chosen for you in advance.
The answer stays on the card under **Decided** and goes to the journal, which every agent reads first.

The board does not wake an agent. If it waits in the chat, tell it that you have answered. If you answer right in the chat, the agent
closes the question with your words, and the card shows that it quotes you.

An open question does not stop a card: the agent is told to do what does not depend on the answer and then to stop.

## What an agent decides by itself

Not every choice becomes a question. So an agent that hands a card over in Verify says what it decided without you: what was left out, a
limit, a behaviour, a library. Without that list the card does not move. You read it in the card, in the row **Agent decided**, before
you accept. If you do not agree, send the card back and say what has to be different.

An agent may also say that there was nothing, and the card shows that it said so. The board cannot know what is missing from the list:
your own look at the result is still needed.

## What an agent says about a big task

A card of size Large is handed over with what was done and why, and with what the review found; a card with confidential or personal data also
with its risks. Two or three sentences each, no files: the agent is told not to write any about the work. The spend is about that of a longer
message in the chat. You read it in the card window under **Report of the hand-over**. [More about it](stages.md#the-report).

## Who checks the work

An agent that ticks a criterion says what it got: "287 of 287". One that does not hold is marked as failed, "7 of 287", and one
that could not be checked stays open and says why. All of it stands under the criterion in the card, with the name of whoever checked.

When the author's own check is not enough, open the card and choose **Who checks** under its criteria. A single criterion can be set
apart in the card form.

- **Another agent**: one that did not do the work. In Verify the card shows the words for it: copy them into the chat of that agent.
  It does not take the card, and a human may check instead.
- **A human**: only you.

An agent can ask for a stricter check itself, but cannot make one milder. Agents name themselves, so the board cannot prove that the
second one is another. This guards against haste and mistakes, not against intent. Accepting the card is still up to you.

## Refusals an agent will meet

| `code` | What to do |
|---|---|
| `human_only` | Stop and ask the human |
| `word_required` | Ask the human whether they accept the work; quote the answer |
| `own_decisions_required` | Say in `own_decisions` what it decided without the human; an empty list if there was nothing |
| `return_reason_required` | Say in `reason` what has to be redone |
| `criteria_required` | Propose criteria and add them |
| `result_required` | Say in `results` what came out of the check |
| `other_agent_required` | Leave the criterion open: another agent or a human checks it |
| `report_required` | Hand the card over with the parts named in the message: two or three sentences each |
| `wip_limit` | Finish something first, or ask the human what to put off |
| `card_taken` | Take another card. Take this one over only on your word, or if it is its own work and the key was lost |
| `stale_card`, `stale_version` | Read again and repeat |

## The record of a finished card

````markdown
**What it is.** A guest can buy without signing up.

**How to check** · http://127.0.0.1:3000/checkout
1. Put an item in the cart and check out
   → the order page opens without a sign-in

```commit
feat(checkout): K-005 guest checkout
```
````

## Without MCP

A script can use the [HTTP API](../../DATA-CONTRACT.md#7-who-writes-and-how) under the same rules:

```sh
curl -s http://127.0.0.1:7771/api/tenants/shop/cards/K-001/move \
  -H 'Content-Type: application/json' -H 'X-Agent-Name: my-script' --data-binary '{"stage": "verify", "before_id": null, "own_decisions": []}'
```

Do not send `Origin`. On Windows put the JSON into a UTF-8 file and send `--data-binary @card.json`: the console spoils other
alphabets.
