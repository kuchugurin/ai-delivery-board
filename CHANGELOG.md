# Changelog

What changed for the people and agents who use the board. The version is in `package.json`; the board prints it when it
starts and shows it when you point at its name in the header.

How to read a version `X.Y.Z`: `Z` fixes something; `Y` adds something, and your boards keep working; `X` needs an action
from you, and the entry says which. While `X` is 0, the entry says so under **What you need to do**.

To update: `git pull && npm ci`, then start the board again. Boards of an older schema are upgraded when they are read.

## Unreleased

- **Sections stay short**: an agent sees the sections of the board when it starts and joins one of them. A new name is up to 40
  characters; dates, reasons and quotes go into the record. Longer names that are already on your board keep working.
- **A refusal in the card form is always in sight**: it stands beside the Save button, also when you are at the end of the form.
- **A card goes back with a reason**: whoever moves it from Verify or from accepted work to an earlier stage, a human or an
  agent, says in one line what has to be redone. The line stays on the card, and Costs has a view with all of them. An agent of
  yours that moves cards through the API without the connector has to send `reason`, or it gets `return_reason_required`.
- **Costs answer questions**: what an accepted task usually costs, where the money went (accepted, waiting for you, in work,
  outside cards, thrown away), what each section and week took, what is dearer than usual. Cards and agents have views of their own.
- **The list has groups**: from what waits for your OK down to what is done, or by section, size or person. A heading folds its
  group; empty and repeating values are gone.
- **Projects in the guide**, and a new folder is under the pencil without reloading the page.
- **Plain characters**: every text uses the hyphen and the straight quotes of the keyboard.

## 0.1.0

The first public version.

- **The board**: eight stages from Inbox to Retro, limits on work in progress, costs per card with a forecast, an archive and a trash that
  tell why each card is there and what was in it.
- **Closed until you sign in**: a browser gets no cards before that.
- **Gates for the human**: archive, delete, commit and push need a sign-in: with the code from the terminal the first time, then
  with Windows Hello, Touch ID, a security key or a password, as you choose. Release needs it too, or the human's quoted word, as you choose for each project.
- **Artifacts and checks**: a card moves on only with the documents its stage requires. What looks private or secret is stopped
  before it reaches a public repository.
- **Connector for agents** (MCP): Claude Code, Codex, Cursor, opencode. `npm run connect -- <project>` sets up all of them;
  `--local` keeps it to yourself, `--remove` takes it back and leaves an archive.
- **One card, one agent**: others are refused until the card is free.
- **Pull requests on cards**: state, failed checks and requested changes, read from GitHub.
- **What's new**: what the agents did while you were away, the refusals, and the full log of who changed what.
- **Quiet cards**: the title, the number, the size and the progress. What needs you is an icon that explains itself; the rest is
  switched on in the view.
- **Ways of looking**: one search for every tab, filters, rows by section, task size, data class or person, colours that can be
  switched off, a list whose columns you can size, a menu on every card.
- **Costs on one screen**: what the work has cost and what the open cards will cost with each agent.
- **How it works**: a one-page guide in the header of the board.
