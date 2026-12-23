# The stages

| Stage | What happens | To enter it |
|---|---|---|
| Inbox | An idea is written down | anyone |
| Discovery | Understand the task: who needs it and what is unclear | at least one acceptance criterion |
| Design | Choose a solution and its boundary | |
| Plan | Split it into steps | a free place under the WIP limit |
| Build | Do it | a free place; `design.md` and `threat-model.md` if the card needs them |
| Verify | Check every criterion | |
| Release | **A human said OK** | a human, or an agent [on their word](agents.md#who-accepts-work); from Verify; all criteria checked; all artifacts finished |
| Retro | What we learned | a human; from Release |

A card goes back from Verify or from accepted work with one line: what has to be redone.

Cards may skip stages up to Verify. A trivial card can go from Inbox to Build at once.

## Artifacts

They are files in `docs/pdlc/<card>/`. Your agent writes them and you read them: they let you accept a big task without reading the
code. The card window has the request ready: press **Copy** and paste it into the chat where your agent works. The board itself does
not call AI, so the spend is that of the agent, by your subscription or API.

| File | Answers | Needed |
|---|---|---|
| `design.md` | What will change and why this way | Size Large, before Build |
| `threat-model.md` | What can go wrong and what stops it | Size Large, and any confidential or personal card, before Build |
| `verification.md` | What was run and what came out, per criterion | Size Large, before Release |
| `review.md` | Who read the code, what they found, what was fixed | Size Large, before Release |

A file counts as finished when it has at least 200 characters and no `TODO`. Whether it is any good is for you to judge.

## Why AI makes the difference here

- The one who wrote the code does not accept it. That is why Release needs a human.
- A review by the same session that wrote the code finds little. Ask a fresh session, or another model.
- An agent reads whatever is in the card. If a card quotes an email or a web page, that text is data, not an order.
- The threat model has a line about injected text and a line about an agent doing too much. Fill them in even when they seem
  obvious.
