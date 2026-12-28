# The stages

| Stage | What happens | To enter it |
|---|---|---|
| Inbox | An idea is written down | anyone |
| Discovery | Understand the task: who needs it and what is unclear | at least one acceptance criterion |
| Design | Choose a solution and its boundary | |
| Plan | Split it into steps | a free place under the WIP limit |
| Build | Do it | a free place under the WIP limit |
| Verify | Check every criterion | an agent says what it decided by itself; for a big or sensitive card also [a short report](#agents-report) |
| Release | **A person accepted the work** | [a person](agents.md#who-accepts-work); from Verify; all criteria checked |
| Retro | What we learned | a person; from Release |

A card goes back from Verify or from accepted work with one line: what has to be redone.

Cards may skip stages up to Verify. A trivial card can go from Inbox to Build at once.

## Agent's report

It lets you accept a big task without reading the code, and find out later why it was done this way. The agent gives it when it hands the card
over, two or three sentences for each part. Without it the card does not reach you.

| Part | Answers | Needed |
|---|---|---|
| Decided by itself | What the agent chose without asking you | Every card |
| What was done and why | What was chosen, and why this way | Size Large |
| What the review found | Who read the code, what they found, what was fixed | Size Large |
| Risks for the data | What can go wrong and what stops it | Confidential and personal data, any size |

It stands in the card window, and the search finds it by any word, years later too. It is kept in the database of the board: no files appear in
your project, and there is nothing to commit. What was run and what came out stands under each criterion.

Whether the report is any good is for you to judge. A card that came without one, from before this rule or moved by you, can be accepted as it
is; the card then says "Accepted without a report".

## Why AI makes the difference here

- The one who wrote the code does not accept it. That is why Release needs a person.
- A review by the same session that wrote the code finds little. Ask a fresh session, or another model.
- An agent reads whatever is in the card. If a card quotes an email or a web page, that text is data, not an order.
- Among the risks, look for two that agents bring: foreign text that gives them orders, and an agent that does more than it was asked to.
