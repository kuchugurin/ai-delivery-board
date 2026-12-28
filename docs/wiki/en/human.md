# The human's part

## Only you can

- move a card into Release and Retro, or back out of them: [who accepts work](agents.md#who-accepts-work);
- archive, delete, change WIP limits;
- lower a data class, make the task size smaller, change who accepts the work;
- pin what has to hold in later tasks too, change it or drop it: [what was accepted goes on holding](#what-was-accepted-goes-on-holding);
- set milestones and move their dates, pause or cancel a project: [what will be ready, and when](timeline.md);
- commit and push from the board.

Each of these is a decision someone must answer for. An agent that tries gets a refusal, and the refusal is in the log.

## Where the rules are changed

| Rule | Where to change it |
|---|---|
| How many cards at once in Plan and Build | the pencil in the header of the column, for each project |
| Who checks a criterion | **Who checks** in the table of the card window |
| What every later task has to keep | the pin beside a criterion when you accept the work; then the tab **Requirements** |
| What the agent's report has to say | it depends on the task size and the data class: the pencil in the card window |

The rest is always on, for you too: only you accept, a card without a criterion stays in Inbox, Release is entered only from Verify, with
every criterion checked, and a return has a reason. These rules are written in `src/domain/board.ts`.

There are no roles: whoever has signed in on the page is the person.

## A daily routine

Begin with the button **Waiting for you** beside the tabs: it says how many cards and questions wait for your decision, and the tab of the browser has the
same number. It opens a list: first the questions that stop an agent, then what can be accepted now, then what does not hold yet; in a project
with dates also the milestones whose cards are all accepted. What you choose opens beside the list, and you decide it there: once it is accepted, the next one
opens by itself. When nothing waits for you, there is no button; if an agent still has to hear of what you decided, it says **Tell the agent**.

1. **Questions.** A question mark on a card: an agent has come to a choice that is yours. Open the card, choose an option or write your
   own answer. The agent does not see it by itself: the board gives you the words for its chat, copy them. **Filter**, "Waiting for your answer", shows all such cards. What
   you decided stays in the card under **Decided**.
2. **Verify column.** Open a card. "How to check" is right under the title: where to look and what you should see, and **Open the page** takes
   you there. Do it yourself; do not accept from the description. A number with a warning sign means that its pull request has
   failed checks or that reviewers asked for changes.
3. **Agent's report.** Its first row, **Decided by itself**, is what the agent chose without you: would you have chosen the same? A big or
   sensitive card also says what was done and why, what the review found and what can go wrong with the data. Are the findings closed?
4. **Accept.** Under each criterion stands what the check showed; a red cross means it does not hold. The line at the bottom of the window
   says who did the work and who checked it. If that is one and the same agent, **Ask another agent** copies the words for the chat of the
   other. Check the criteria and press **Accept** in the same line. While something is not met the button is locked, and what is
   missing stands beside it. **The agent has changed the checks** names earlier tests and rules it has touched: ask why, or look at the difference.
   **Broken, though accepted before** means that the work spoils what you had pinned.
5. **Commit.** The card window shows the prepared commit and its files. Look through the list: is there anything foreign?
   Press **Commit**, then push: the cloud in the header. If other agents are at work in the same folder, the window says so.
6. **Not accepted?** Press **Send back**: the card goes to where it was handed over from, usually Build. The board asks what has to be
   redone. It does not wake the agent: the card gives you the words for its chat, copy them. All answers together are in Costs,
   **Rework**, with what each return has cost: the same reason twice is a rule you have not written down.
7. **What's new.** The number on the tab counts the cards agents have touched since you last looked. Open **Refusals**: if they
   repeat, an agent misunderstands the process or is trying to get around it. The "i" next to a refusal says whether the rule can be
   changed and where. **Full log** says who changed what, and when. A
   warning about a broken chain means that the log was edited outside the board.

## Several at once

When agents hand over more than you can open one by one, **Waiting for you** puts the calm work into one line, **Checked by another agent**. A card is there when another agent or a
person has checked every criterion, its code is on GitHub or ready to commit and has not changed the earlier checks, and nothing that was accepted before is broken.

The board says so too: **Accept together · 6** in the head of the **Verify** column opens this line. It only opens it, nothing is accepted yet.

Open the line. Under each card stands what the agent has decided by itself: that is what you read. Press a title to see the whole card, and come back with **To the list**. Untick what you want to
look at by itself. **Accept 5** accepts the rest, and the history of each card says that it was accepted with others.

If an agent changes a card while you read, the others are accepted and this one stays, with a note of what has changed.

The rest stands under **Accept one by one**, with the reason in one word: *large*, *sensitive data*, *changed the checks*, *checked by itself*, *code is not ready*. *Code not seen* means that the
board found neither a pull request nor files to commit for this card, so it cannot say whether the checks were changed.

## What was accepted goes on holding

New work can break what you accepted a month ago, and nobody will tell you. So when you accept, press the pin beside a criterion that has to stay true: "The price in
the email is the price on the site". From then on every agent that works in the same section of the board gets it with its card and says before the hand-over whether it
still holds. Pin what would hurt if it broke, not everything: each pin is one more check in every task. Up to 30 hold at once in one section.

In the card you see **What was accepted before holds**, right under the criteria. What holds is folded into one line.

- **Broken**: **Accept** is locked. Send the work back. If it is the business that has changed, press **Change** or **Drop** beside it and say why in one line: the reason
  and the former words stay on the tab **Requirements**. Moving the card to another section does not help: what it has broken goes with it.
- **Not checked**: the agent says why. You can accept, but it stays to be seen, on the card and on the tab.

The tab **Requirements** comes with the first pin. For each one it says whether it holds, what showed it and on which card. **test order-mail** can be run again; **by the
word of the agent** cannot, so ask for a test where it matters. The board does not run tests itself. If you take back the card a requirement was accepted with, the tab
says **K-012 is in work again** until somebody shows that it holds.

## Find your way on a large board

- **The search** in the right corner is one for all the tabs: the board and the list keep the cards it finds, Costs and What's
  new keep the lines about them. It also looks through the agents' reports.
- **Filter** (the funnel): task size, data class, section, who accepts, cards that wait for your answer, cards an agent is at work on,
  cards without criteria.
- **Colours** (the palette): the switch, what a colour stands for (section, size or data class) and the list of the values. A
  press on a value leaves only its cards, one more brings the rest back.
- **Zoom**, after the line: smaller, larger, and the whole board at once.
- **View** (the sliders): the rows of the board and what the cards say. Without any setting that is the title, the
  number, the size and how many criteria are checked; the section, data class, who accepts and the date can be switched on.
- **The icons of a card**: a question mark means a question to you, a lock no criteria, a shield confidential or personal data, an arrow out of a square what to
  open for the check. Point at an icon and it explains itself. The note and the setting of a column appear the same way.
- **The menu of a card**: the right mouse button or its three dots. A stage that is closed says why. The menu also moves a card up and
  down in its column.
- **The card window** opens in the middle. What a decision needs comes first; the stage, size, dates and what the work has cost are in the
  table below, and the arrow beside the cost shows the whole of it. Drag the edge of the window for another width; the board
  remembers it. Enter on a card opens it too, and Escape closes it.
- **An agent at the same card**: what it writes appears while you look. If you and the agent change the same field, the form says so
  before it saves.

- **The tiles of Costs** stand as you like. Take one by its title and put it anywhere: a dashed frame shows where it will stand, and the others make
  way. Pull any edge or corner for another size. A round arrow above them puts everything back.
  The button in the upper right corner opens the tile in all the room there is; there the arrows go from one tile to the next, and Esc brings back all of them.
- **The time of Costs** is one switch above the tiles, for all the sheets: from 7 days to all the time. A per cent beside a number compares it with the
  same days of the month, quarter, half or year before.

All of this changes only what you see, and only in this browser.

## Cards and Excel

The button **Excel** above the board exports the cards as a table and imports them from one: from the [workbook](../../excel/ai-delivery-board-en.xlsx?raw=true),
from a table of another board, or from your own. First you see every task of the file, where it will stand and why not where the file says; what is
ticked becomes new cards. Tasks are read from one sheet; if more than one would do, you choose it in the window. Nothing on the board changes, and a file accepts
nothing. No table yet? "Empty table" in the same window gives one to fill in.
A plan with dates comes the same way: see [What will be ready, and when](timeline.md#begin).

## Once a week

- Archive what was released. Write one line in Retro: what to do differently.
- Costs tab: press **Count again**. Look at three things: what waits for you to accept it, what went past the cards, and what is dearer
  than usual. The tile **Ahead** says what the open work would cost with each agent.
- Trash what has been in Inbox for a month. The reason stays with the card. **Trash** (an icon in the header) shows for each card why, when and by
  whom it was dropped, and everything that was in it.
