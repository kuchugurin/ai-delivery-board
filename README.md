# OnMyOK

English · [Русский](docs/ru/README.md)

**A task board for people whose code is written by AI agents.**

A free board for one person. An agent takes a card, does the work and writes down what the check showed. Only you can accept it. The
board also shows what it cost. It runs on your computer, and the cards live in the project's repository. On npm it is called
`ai-delivery-board`.

Author of the approach and the board - https://kuchugurin.com

![One minute on the board: an agent takes a card and a second one is refused; the first may not ease a criterion or accept its own work; the other agent finds 38 emails after 40 payments; a human sends the card back with a reason, the second check gives 40 emails after 40 payments, and the human accepts it](docs/img/demo.gif)

Click the picture to see it in full size. The cards and the costs are made up, and a script speaks for the agents through the real
connector. The refusals are what the board answers.

| Where a rule stopped an agent | What the work costs |
|---|---|
| ![What's new: three refusals by the rules](docs/img/whats-new.png) | ![Costs: spent, the usual price of a task, what is ahead](docs/img/costs.png) |

**New here?** [Start](#start) below, then [how it works, in one page](docs/wiki/en/short.md). The same page opens from the board:
**How it works**, the question mark in the header.

## Three questions it answers

Agents write code faster than one person can follow. You can check each answer below in the code.

| | How the board answers | Where to look |
|---|---|---|
| **Who does what, and is it done?** | A card goes through eight stages, with a limit on work in progress. One agent holds a card, hands it over with the report its size requires, and a person accepts it | [The rules](src/domain/board.ts), [one card, one agent](server/claims.ts), [the agents' tools](server/mcp-tools.ts) |
| **What can go wrong?** | Through the board agents cannot delete, commit or push; accepting stays with a person. Confidential work does not reach a public repository. Every change and every refusal is in a log | [Risks and limits](SECURITY.md), [the check before a push](server/exposure.ts), [the log](server/activity.ts) |
| **What does it cost?** | Tokens and dollars per card, by agent and model, from the agents' own logs. Open cards get a forecast from the cards already accepted | [Costs and forecast](src/domain/economics.ts), [reading the logs](server/usage) |

## How it differs from boards that start agents

Boards such as [Multica](https://github.com/multica-ai/multica) hand work out: you assign an issue to an agent, and it starts by
itself, on a machine you connect. This board starts nobody. You talk to your agent as you do now, and the board holds the line on
what counts as done.

Multica leaves the last word to a person too, but as a default: an agent there can change the status of an issue itself. Here it is a
rule of the server: an agent that tries to accept a card is refused.

| What you need | What to take |
|---|---|
| Agents that start by themselves, also on a schedule or from a chat | Multica |
| One pool of agents for a whole team, with roles and access | Multica |
| What each run, agent and task has cost | Either: both count it |
| What a task will roughly cost, before the work starts | This board |
| Criteria an agent cannot make easier and a card it cannot accept, whatever it was told | This board |
| Cards as a file in the project's repository, with no server to install and no account | This board |

What is said about Multica comes from its README and [documentation](https://multica.ai/docs), read on 27 December 2026.

## A rule to start with: an agent does not make its own task easier

Once Build has started, an agent cannot rewrite or remove an acceptance criterion. Taking the card back to Plan does not help: the
board remembers every stage the card has been in. Nor can an agent, at any stage, lower the data class, make the task smaller or
change who accepts it. It may add criteria and check them; the rest is up to you. When it tries more, it is told:

> Work has started, so only a person can rewrite or remove a criterion. If one is wrong, use ask_human. You can still add new ones.

![A card with its acceptance criteria and the agent's report](docs/img/board.png)

[The rule](src/domain/board.ts) is `agentEditRefusal`, and [a test](tests/gates.test.ts) tries the way through Plan. It holds for
everything that goes through the board; an agent that edits the file itself goes past it, see [Risks and limits](SECURITY.md).

## Start

You need [Node.js](https://nodejs.org) 22.15 or newer and [git](https://git-scm.com). `node -v` and `git --version` show what
you have. If something is missing: `winget install OpenJS.NodeJS.LTS Git.Git` on Windows, `brew install node git` on macOS, the
two sites above on Linux. Then open a new terminal.

1. **Look around in the demo.** In any terminal:

   ```sh
   npx ai-delivery-board@latest demo
   ```

   → npm asks once whether to install the board (press Enter), and the browser opens it. Type the `Sign-in code` from the terminal: a
   board with made-up cards, your projects are not touched. The cards are in Russian on a computer set to Russian and in English on any other;
   `--lang en` and `--lang ru` choose by hand. Open `K-010`: the tests are green, but one criterion failed the check.
   Press Send back and say what to redo. Ctrl+C in the terminal stops the demo
2. **Start the board on your projects.** In the folder where they are:

   ```sh
   npx ai-delivery-board@latest
   ```

   → the terminal is now named `OnMyOK` and shows a line `Sign-in code`. Leave this terminal open: the board runs in it. The
   folder is remembered, so next time the same command works from anywhere
3. **Sign in.** The page asks for the code from that terminal; until then it shows no cards
   → the page asks how you want to sign in from now on: PIN, finger or face, or a password. The code is not needed again
4. **Connect your first project.** The page leads you in three steps: choose the folder of the project, run the command that the page gives
   you in a second terminal, say the first words to your agent. The command tells Claude Code, Codex, Cursor and opencode about the board:

   ```sh
   npx ai-delivery-board@latest connect <project>            # shows what will change
   npx ai-delivery-board@latest connect <project> --write    # writes it
   ```

   → the agent proposes the first task, and the board opens with it. The cards are in the project, in `board/tasks.json`. More projects:
   the pencil next to the project picker

**Start the board yourself, in your own terminal.** An agent that starts it sees the sign-in code.

Something went wrong? See [If something is wrong](docs/wiki/en/first-steps.md#if-something-is-wrong).

## What it does

- **A connector for agents.** Claude Code, Codex, Cursor, opencode: one command per project, nothing to install.
- **One card, one agent.** Two agents do not take the same card: the second one is refused and told who is at work.
- **Only a person.** Release, archive, delete, commit and push need somebody who has signed in: PIN, finger or face, or a password. No
  setting opens them to an agent.
- **A report with every big task.** A card of size Large does not reach you until the agent has said what was done and why, and what the
  review found; with sensitive data, also the risks. Two or three sentences each, kept in a database and found by any word. No files.
- **What's new.** What the agents did while you were away, card by card, and where a rule stopped them. Under it is a log of every
  change and every refusal: who, which model, what changed.
- **Your way of looking.** Quiet cards that say only what you ask for, one search for every tab, filters, rows by section, task size or person, colours you can switch off, a list with columns you can size.
- **Pull requests.** A card finds its pull request on GitHub by the card id and shows its state and checks.
- **Public repositories.** The board does not commit or push cards with confidential or personal data to them.
- **Costs.** Read from the logs of Claude Code, Codex and opencode: what an accepted task usually costs, how much went into
  accepted work and how much past it, which cards are dearer than usual, and what the open ones will cost with each agent. When
  one session works on several cards, the split between them is [approximate](docs/DATA-CONTRACT.md#which-card).
- **Dates, if you need them.** Milestones with a day, a forecast from the pace at which you accept cards, and a pause during which
  agents begin nothing new. All your projects on one scale, and a one-page PDF for the customer. No dates needed? Leave the tab
  alone: [what will be ready, and when](docs/wiki/en/timeline.md).
- **English and Russian**, switched in the header.

## No board yet? Start with a table

The same approach as an Excel file: [ai-delivery-board-en.xlsx](docs/excel/ai-delivery-board-en.xlsx?raw=true). One table holds
the tasks: what you accept each by and how you check, the date it reached a stage, what you got and who accepted it. A return is a
row of its own with a reason, the spend is one number a month. A kanban builds itself from this and shows which cards wait for a
person; two more sheets count the price of an accepted task, the share of fixes in it and what changed since last month. It comes
with a filled example; nothing to install, no macros. A stage takes a date by the same rules: no criterion, no further than Inbox;
nobody has accepted, no Release.

What it cannot do: stop someone who pastes over a cell, share the work between agents and read what they spent. That is what the
board is for. When you get there, the button Excel above the board brings the tasks over.

## Settings

- **Projects in another folder.** Name it once, and the board remembers it: `npx ai-delivery-board@latest D:\work`.
- **Where the board keeps its own things**: the folder `.ai-delivery-board` in your home folder. Settings, the sign-in, the database and its daily
  copies are there; the cards are in your projects. Another place: the variable `KANBAN_HOME`.
- **Prices and billing.** Copy [the example](config/economics.example.json) to `config/economics.json` in that folder and edit the copy.
- **Agents.** Which ones, what they can do and who accepts work: [Connecting an agent](docs/wiki/en/agents.md).
- **Update.** Stop the board and start it again: `@latest` takes the newest version. [What changed](CHANGELOG.md).
- **From the code**, to read or change it:

   ```sh
   git clone https://github.com/kuchugurin/ai-delivery-board
   cd ai-delivery-board
   npm ci
   npm run dev
   ```

  Such a board keeps its things in its own folder and lists the projects next to it; the commands are `npm run demo` and
  `npm run connect -- <project>`. To go from it to `npx` with everything you have, copy its folders `config` and `data` into
  `.ai-delivery-board`.

## Documentation

- [How it works, in one page](docs/wiki/en/short.md)
- [How to work with the board](docs/wiki/en/README.md): first steps, the stages, the human's day, dates, connecting an agent, the harness around your agents
- [Data contract](docs/DATA-CONTRACT.md): the file, the rules, the API
- [Security](SECURITY.md): what the rules protect from and what they do not
- [What changed](CHANGELOG.md), and how to update
- [Contributing](CONTRIBUTING.md)

## How it is built

React, TypeScript and Vite. One Node process on `127.0.0.1` serves the page, the API and the connector: inside Vite in a clone, by
itself in the npm package, which brings no other packages with it. Cards are a JSON file in each
project; the texts of accepted cards and the agents' reports are in one SQLite file of the board. There is no database server to
install.

```
src/domain/          the rules, shared by the server and the page
server/              files, API, connector (MCP), sign-in, activity log, agents' reports, git, the check before a push, usage logs
src/kanban/          the board, the card, the list, costs, what's new
src/design-system/   the design system: tokens and Ctb* components
```

## License

[Functional Source License 1.1](LICENSE), FSL-1.1-ALv2. In short, and the license text decides.

**You may:**

- use the board at work and at home, for any number of projects and people;
- read the code, change it and pass it on, changed or not, together with the license and the copyright line;
- set it up and adapt it for a client who works with it, also for pay;
- use it in teaching and research that are not commercial.

**You may not** offer it to others in a paid product or service that takes the place of the board or does much the same.

**Two years after a version comes out** it becomes open source under Apache 2.0, and this limit is gone. Until then the board is
"fair source": the code is public, but this is not an "open source" license as the OSI defines it. What you make with the
board, your cards, documents and code, is yours. The npm packages it uses keep their own licenses.
