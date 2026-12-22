# How it works, in one page

**The idea.** A task is a card. Agents take cards, do the work and hand it over; you accept it. The board does not let anyone
skip a check, and it writes down who did what.

**The way of a card**

1. You write an idea in Inbox: a title and the acceptance criteria, what must be true for you to say OK
   → without criteria the card goes no further
2. An agent takes the card: Plan, then Build. Discovery and Design are for work that has to be understood or designed first
   → the card shows who is at work on it; a second agent is refused, unless it takes the card over and says why
3. The agent hands it over: Verify
   → this means "waiting for you"
4. You check it, tick the criteria and drag the card to Release
   → only a human can accept; the pencil at Release (it comes with the mouse) lets agents accept when they quote your words
5. In the card window press Commit, then the cloud at the top to push. Put accepted work in the archive

**Every day**

- The Verify column: open a card, check it, accept it, or drag it back to Build and write in Next what is wrong.
- What's new: what the agents did without you, and where the rules stopped them.

**The tabs**

- Board: drag cards. The icons on the right: filter, colours with their switch, and view: rows, zoom and what the cards say.
- List: the same cards as a table. A press on a heading sorts it, dragging its edge changes the width.
- Costs: on the left what the work has cost, on the right what the open cards will cost with each agent.
- What's new: the story of each card, the refusals, and the full log.

**Quick ways**

- The search in the right corner is one for all the tabs.
- Archive and Trash are icons at the top: a press on a card shows how it got there and what is in it.
- Add a card at the bottom of Inbox: a title and Enter.
- The right mouse button on a card, or its three dots: edit, move, archive, trash.
- An icon on a card is not clear? Point at it. A lock means no criteria, a shield private data, an arrow what to open for the check.

**Words**

- Task size: how large and risky the work is. Trivial is a typo, Small an ordinary change, Large anything risky; Large needs documents.
- Data class: how private the data is. Confidential and personal cards do not go to a public repository.
- WIP limit: how many cards may be in Plan and Build at once. The pencil at the column changes it; it comes with the mouse.

**Connect an agent.** In the folder of the board run `npm run connect -- <project> --write`, start the agent in the project
again and ask it: "What is on the board?"

**If the board says no**

- Only the sign-in is shown: the board was restarted or a week has passed. Use your PIN, finger, face or password.
- "Another agent is at work": wait, or free the card in its window.
- A stage is closed: the menu of the card says what is missing.
