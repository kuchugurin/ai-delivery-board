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

While a project has no cards, its page gives this command ready to copy and shows when the agent has come. In a clone of the board the same
command is `npm run connect -- shop`. It looks for `shop` in the folder that the board remembers; another one: `--root <folder>`.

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
Only for Claude Code, in a project with a `CLAUDE.md`, the text also goes to `CLAUDE.local.md`. If the settings file of an
agent is in git already, the command leaves it alone and says so. For Claude Code it also names the command that connects it
for you alone.

**Disconnecting.** `--remove` takes out what the command added. The cards and logs stay in the project's `board/`, and a copy
of them goes to `archive/<project>/<time>/` in the folder of the board, with the files that went and an `about.json`. You can
analyse it later, even if the project is gone. Git ignores the archive.

**Messages in another language.** Add `"headers": {"Accept-Language": "ru"}` next to `url`.

## What the agent can do

| Tool | What it does |
|---|---|
| `start` | The first call: how to work here, who accepts, what you moved, what is in work, the top of the inbox, the nearest dates if the project has them |
| `list_cards`, `get_card` | Find cards, one line each; read one in full, with what stops its next move |
| `create_card`, `update_card` | Create a card; change its state, next step, criteria or description; put it into a milestone |
| `move_card` | Take a card into work, hand it over in Verify with what it decided by itself and, for a big or sensitive card, a short report |
| `take_card`, `leave_card` | Say "I am working on this", or stop |
| `ask_human`, `close_question` | Put a choice that is yours on the card, with options; close it when you have answered in the chat |
| `trash_card` | Take off the board what will not be done, with a reason |
| `ack_journal` | Say that your moves and answers were taken into account |

There is no tool to delete, archive, commit, push, change a WIP limit, move a date, pause a project or decide who accepts work. Answers are short on
purpose: a list has a line per card, and the text of a card comes only when asked for.

## Several agents at once

The board gives a card to one agent at a time. An agent takes it with its first write in Plan or Build, or with `take_card`,
and gets a key that it shows from then on. Others see "taken" and are refused, even a second conversation of the same agent. The
card is free again in Verify, two hours after the agent last changed something in it, or when you press **Free the card** in its window. You are never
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

You, by hand on this page: an agent stops in Verify, you move the card to Release. No setting changes that. If you write "accepted" in the
chat, the agent will tell you where to do it: the board could not check what was said there.

A card accepted before 0.10.0 may show the row **Accepted by an agent, quoting**: until then a project could allow it.

## What an agent asks you

When a choice is yours to make, the agent puts a question on the card: what has to be decided, 2 to 4 options and which one it
advises. The card gets a question mark. You choose in the card window or write your own answer; nothing is chosen for you in advance.
The answer stays on the card under **Decided** and goes to the journal, which every agent reads first.

The board does not wake an agent. If it waits in the chat, tell it that you have answered. If you answer right in the chat, the agent
closes the question with your words, and the card shows that it quotes you.

An open question does not stop a card: the agent is told to do what does not depend on the answer and then to stop.

## What an agent decides by itself

Not every choice becomes a question. So an agent that hands a card over in Verify says what it decided without you: what was left out, a
limit, a behaviour, a library. Without that list the card does not move. You read it in the card window, in the row **Decided by itself**
of the report, before you accept. If you do not agree, send the card back and say what has to be different.

An agent may also say that there was nothing, and the card shows that it said so. The board cannot know what is missing from the list:
your own look at the result is still needed.

## What an agent says about a big task

A card of size Large is handed over with what was done and why, and with what the review found; a card with confidential or personal data also
with its risks. Two or three sentences each, no files: the agent is told not to write any about the work. The spend is about that of a longer
message in the chat. You read it in the card window under **Agent's report**. [More about it](stages.md#agents-report).

## Dates and pauses

Only in a project with [milestones](timeline.md). The board names the nearest ones in its first answer, with their dates and how much is accepted. It tells the agent to put
a new card into the milestone it is a part of, to take the cards of the nearest one first and, if a date will not hold, to say so early: a question on the card, with the
date that would. The dates themselves are yours: an agent cannot move them. The days you have planned for a card it sees and does not change.

While the project is paused or cancelled, the agent hears of it and of your reason before anything else, and it begins no new cards. It is the same with the cards of a
cancelled milestone. A card that is already in Build it may finish and hand over in Verify.

## Who checks the work

An agent that ticks a criterion says what it got: "40 of 40". One that does not hold is marked as failed, "38 of 40", and one
that could not be checked stays open and says why. All of it stands under the criterion in the card. Who did the work and who checked it
is said at the bottom of the window; when several have checked, each criterion has its name.

When the author's own check is not enough, open the card and choose **Who checks** in the table of its window. A single criterion can be
set apart in the card form.

- **Any agent**: no limit, the author may tick it too. This is how it stands until you choose.
- **Another agent**: one that did not do the work. In Verify the button **Ask another agent** copies the words for the chat of that agent.
  It does not take the card, and a person may check instead.
- **A person**: only you.

If you have [pinned](human.md#what-was-accepted-goes-on-holding) something in the section of the card, the agent gets it as `must_hold` when it takes the card, and
before Verify it says of each whether it holds, is broken or is not checked and why. When a test showed it, it names the test.

An agent can ask for a stricter check itself, but cannot make one milder. Agents name themselves, so the board cannot prove that the
second one is another. This guards against haste and mistakes, not against intent. Accepting the card is still up to you.

## Refusals an agent will meet

| `code` | What to do |
|---|---|
| `human_only` | Stop and ask the human |
| `own_decisions_required` | Say in `own_decisions` what it decided without the human; an empty list if there was nothing |
| `return_reason_required` | Say in `reason` what has to be redone |
| `criteria_required` | Propose criteria and add them |
| `result_required` | Say in `results` what came out of the check |
| `criteria_unanswered` | Say in `results` what came out on the criteria named in the message, or why they are not checked. After a return check them again |
| `requirements_unanswered` | Check what was accepted before, `must_hold` in `get_card`, and say in `requirements` what came out: holds, broken, or unchecked with the reason |
| `other_agent_required` | Leave the criterion open: another agent or a human checks it |
| `report_required` | Hand the card over with the parts named in the message: two or three sentences each |
| `wip_limit` | Finish something first, or ask the human what to put off |
| `work_stopped` | Begin nothing new: the project is paused or cancelled, or the milestone of this card is cancelled. What is in Build may be finished and handed over |
| `milestone_closed`, `invalid_milestone` | Name a milestone that goes on, from `start`, or none |
| `card_taken` | Take another card. Take this one over only on your word, or if it is its own work and the key was lost |
| `stale_card`, `stale_version` | Read again and repeat |

## The description of a finished card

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
