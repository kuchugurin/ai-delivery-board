# Changelog

What changed for the people and agents who use the board. The version is in `package.json`; the board prints it when it
starts and shows it when you point at its name in the header.

How to read a version `X.Y.Z`: `Z` fixes something; `Y` adds something, and your boards keep working; `X` needs an action
from you, and the entry says which. While `X` is 0, the entry says so under **What you need to do**.

To update: start the board again, `npx ai-delivery-board@latest` takes the newest version. In a clone: `git pull && npm ci`, then start it
again. Boards of an older schema are upgraded when they are read.

## Unreleased

**What has changed**

- **The Russian page uses Russian words for the spend and for the sizes of tasks.** The tab "Costs" and the sizes Trivial, Small and Large have plainer names there; the English
  page stays as it is. In the file of the board and for agents nothing changes: `trivial`, `small`, `full`. A table with the sizes in either language can be imported.
- **In the tables of the spend, cards are sorted by size from large to small** and back, not by the alphabet.

## 0.16.0

**What is new**

- **The demo speaks Russian too.** `npx ai-delivery-board@latest demo` opens the same cards in Russian on a computer set to Russian, and in English on any other; `--lang en` and
  `--lang ru` choose by hand. Each language keeps what you have tried in a folder of its own.
- **The cards place themselves on the timeline.** Every card that is not accepted stands on the days when its turn comes, by the order of the board and your pace of the last three
  weeks. Accept a card, add one or move a date, and the others move at once. Pull a card to days of your own and it stays there, with the others around it. A card that ends after
  its milestone is red. While there is no pace yet, the cards share the days evenly, and the page says that this is no forecast.
- **"Fold" above the timeline** leaves only the milestones, each with one bar from the first work to the forecast. The same button brings the cards back.

**What has changed**

- "Place in turn" is gone from the menu of a milestone: the cards do it by themselves. Days you have set stay; "Back to the automatic days" in the menu of a card lets them go.

## 0.15.1

**What is fixed**

- **Connecting an agent takes git only from the full folders of `PATH`**, as the board does since 0.15.0. If your `PATH` held "." or a relative folder, a `git` that lay
  in the project you were connecting could be started.
- **When there is no git or gh on the computer**, the board does not look for them once more in the current folder.

## 0.15.0

**What is new**

- **Calm work is accepted with one press.** ([The guide](docs/wiki/en/human.md#several-at-once)) On **Waiting for you** the cards that another agent has checked, with the checks themselves unchanged and nothing
  broken that was accepted before, stand as one line. Open it: everything the agents have decided by themselves is there, any card can be opened or left out, and **Accept 5** accepts the
  rest. It stays your press: an agent cannot do it. **Accept together** in the head of the **Verify** column leads there from the board.
- **Every other card says why it waits by itself**, in one word: large, sensitive data, changed the checks, checked by itself, code is not ready.
- **If a card changes while you read**, the others are accepted, and it stays with a note of what has changed.
- **The history of a card** says who accepted it and with how many others.
- **On a small screen** the titles in this list have room again: the project stands under the title.
- **Security: a project you have downloaded cannot start its own programs through the board.** Until now, on Windows, a `git.exe` in the folder of a project was started as soon as
  its board was opened, and on any system so was a program named in the config of its repository. Now git and gh are found by `PATH` alone and never in a `node_modules`, and
  looking at a project runs nothing that it brings and goes nowhere over the network.
- **An agent cannot get rid of a pinned criterion**, also before the work has begun: only you rewrite it, remove it or move its card to another section.
- **A board file kept in Git LFS or git-crypt** counts as changed only when it was changed.
- **The page of the board runs and loads only its own files**: the browser is told to refuse everything else.
- **On a phone** the guide in a window is read from top to bottom instead of being cut at the side, and the **Costs** tab does not slide sideways.
- **For programs.** `POST /api/tenants/<project>/accept` accepts several cards, `checked` in the answer of the board says who checked what waits, and a line of
  `history` may have `together`. All of it is in the [contract](docs/DATA-CONTRACT.md#6-rules), rule 18.

**What you need to do**

- Update if you open projects of other people on Windows, or repositories you got as an archive.

## 0.14.0

**What is new**

- **A card is not handed over in silence.** An agent moves it to Verify only when it has said something about every criterion: what came out, or why it is not
  checked. The refusal names the criteria that are missing.
- **After a return, old checks say that they are old.** What was checked before the rework is marked **before the rework** and does not count until somebody
  checks it again. If your own mark or a mark of another agent is left from that time, the line by the **Accept** button names it.
- **What you have accepted goes on holding.** ([The guide](docs/wiki/en/human.md#what-was-accepted-goes-on-holding)) When you accept work, press the pin beside a criterion that has to stay true. Every agent that later
  works in the same section says before the hand-over whether it still holds. Work that breaks it is not accepted: you send it back or, if the business has changed, change the
  requirement or drop it with a reason. All of them stand on the new tab **Requirements**, with what showed each: a test that can be run again, another agent, or only the word of the agent.
- **An agent names its test.** A criterion says which test gave the result, if there was one.
- **You see when the agent has changed the checks themselves.** If it has removed or rewritten lines of earlier tests, or touched CI, linters or the rules for
  agents, the line by the **Accept** button says so and names the files. New tests do not count, and nothing is blocked.
- **The window of a card opens higher and wider**, and what is in it takes the whole width. A width you have set yourself stays.
- **On a phone the list of projects is there.** The buttons of the header had pushed it off the screen; now it has a line of its own.
- **For programs.** A criterion may have `test`, `pin` and `before_return`, a card may have `requirements`, a pull request `touched`;
  `POST /api/tenants/<project>/requirements/<R-1>` changes or drops a requirement. All of it is in the [contract](docs/DATA-CONTRACT.md#14-pinned-requirements).

**What you need to do**

- Nothing. An agent that hands a card over by a script of yours gets `criteria_unanswered` if it says nothing about a criterion: let it send a `result`. Once you have
  pinned something, it gets `requirements_unanswered` in that section until it sends `requirements`.

## 0.13.0

**What is new**

- **The timeline answers whether you are in time, and if not, what would help.** ([The guide](docs/wiki/en/timeline.md)) Every milestone has one word: `8 days to spare`, `just in time`, `8 days short`. The forecast lies on
  the scale under the date. Under a milestone that is short of time there are steps, and each says at once what it would give.
- **Everything is moved by hand.** A milestone is set by a press on a day, a card is dragged higher, lower and into another milestone, the days of a card are drawn with the mouse. The
  menu of the right button says what each item does. There is undo (Ctrl+Z), zoom by Ctrl and the wheel, full screen (F) and a window with the legend.
- **Why a date has moved can be said in your own words.** The list of causes has **Something else**: what happened and on what day. All the moves of a milestone are in its menu,
  **How it moved**.
- **All the projects on one scale.** A row for a project: its nearest date, what is late and how much waits for you. What goes on plan is folded into one row.
- **A sheet for the customer.** One page as a PDF: what is ready, what will be and by what day, what has moved and why. No cards, no costs, no names of agents. You see it before you save
  it, and any milestone can be left out.
- The tab Timeline is there for whoever leads the project before the first milestone too. No dates needed - do not open it.
- Agents see the days you have planned for a card and do not change them.
- **A board without cards says where to begin.** Three steps stand on the page: the folder of the project, the command that tells your agents about the board, the first
  words to an agent. The page sees that the command has been run and says when the agent has come. With the first card the steps are gone.
- **What waits for you is decided in one place.** "Waiting for you" is now a page: the list on the left, the card or the question on the right, with everything you need to
  accept it, send it back or answer. After you accept a card the next one opens by itself. The number of what waits is on the tab of the browser too.
- **You accept a card without scrolling through it.** "How to check" is right under the title, with a button that opens the page; then the criteria with what the check
  showed, then what the agent decided by itself. Accept and Send back stay at the bottom of the window. Stage, size, date and spend are in a table below.
- **Ready words for the chat of the agent.** The board does not wake agents. When you have sent a card back or answered a question, it gives you a line to copy: which card,
  and what to redo. **Ask another agent** does the same for a check by somebody who has not done the work.
- **A plan with dates comes from Excel.** The empty table has a second sheet: what will be ready and by what day. You see every milestone and every card before anything is
  added, a mistake is named by its row and column, and a milestone that is on the board already keeps its date. The export puts the milestones into the file too.
  When the plan changes, bring it again: only what is new is added, and a milestone is known even when its number is another one now. A table of another program is read as
  well, where a task is called `Summary` or `Task name`. When more than one sheet would do, you choose it at the top of the window, and what was not read is named.
- **The hand-over record is now called the agent's report**, and it begins with what the agent decided by itself.
- **What you accepted is not lost when a criterion changes.** A criterion that you change or take out after the card was accepted stays on it as it was, with its result.
- **For programs.** `hand-overs` also says who did the work and what has been written since the last return; `GET /api/folders`
  and `GET /api/tenants/<project>/first-steps` are new; `connect` takes `--root <folder>`; `import` takes `milestones`; a card may have `former_criteria`. All of it is in the
  [contract](docs/DATA-CONTRACT.md).

**What is fixed**

- **Your decision goes through while agents write to other cards.** Before, any change on the board could refuse it. When this very card has changed since you opened it,
  the board says what is different, and you accept after that.

## 0.12.0

**What is new**

- **Dates, if you need them.** A milestone says what will be ready and by what day. You put cards into it, and the new tab Timeline shows how much is accepted, whether the
  date holds and what waits for you; the bars draw themselves from the moves of the cards. To begin: **View** on the board, **Set dates...**. A project without
  milestones looks and works as before. [What will be ready, and when](docs/wiki/en/timeline.md).
- **A date somebody counts on does not move in silence.** Pin it, and it moves only with a cause, while the first date stays beside it. When a date moves to a later
  day, the board proposes to move the later ones too: those that are not pinned are ticked already, pinned ones you tick yourself.
- **A forecast by your own pace.** The day by which the cards will be accepted if you go on as in the last three weeks, and a safer day beside it. When there is too little to
  go by, the board names no day; the hint on the milestone says why.
- **Pause and cancel.** Once a project has a milestone, you can pause it or cancel it: that is in the menu over the list of milestones. One milestone can be cancelled too.
  Agents read your reason and begin no new cards; what is in Build they may finish and hand over. Nothing on the board is deleted.
- **For agents and programs.** `start` names the nearest milestones, a card has the field `milestone`, and there are new refusals, `work_stopped` and `milestone_closed`. The file and
  the command are in [section 13 of the contract](docs/DATA-CONTRACT.md#13-the-timeline).

**What is fixed**

- **A date is taken as you type it.** 5.1.2027 is the fifth of January: a dot, a slash, a dash or a space goes on to the next part. Before, the 12 of 5.1.2027 was taken for
  December, in every date field of the board.

## 0.11.0

**What is new**

- **Accept and Send back are buttons.** They stand at the top of a card in Verify, with what keeps it from being accepted: the first criterion that is not met,
  in its own words. The list of stages and dragging work as before.
- **What waits for you is one press away from any tab.** The button "Waiting for you" beside the tabs counts the cards to accept and the questions of agents.
  Its list keeps what can be accepted now apart from what cannot. When nothing waits, there is no button.

**What is fixed**

- **"At the first try" counts only what you have decided on.** Cards that still waited in Verify were counted as passed: "7 of 7" could stand there with three
  accepted. Now a card counts from the day you accept it or send it back.

## 0.10.0

**What you need to do**: only if you let agents accept on your word (the pencil in the header of Release). That is gone: move the cards in Verify to
Release yourself. Boards that had it switched on open as before.

**What is new**

- **Only you accept work, with no exceptions.** The setting "Also by an agent, on my word" is removed, together with its address in the API and the `word`
  of `move_card`: the board could not check that you had said it. Quotes on cards accepted earlier stay.
- **A guide to the harness around your agents.** [Checks that catch a mistake before you do](docs/wiki/en/harness.md): keys, tests, libraries, dangerous
  code, another agent. With ready commands, and a way to see each of them fail.
- **Any time on every sheet of the costs.** 7 days, 30 days, a month, a quarter, half a year, a year or all the time: one switch for My costs, the project,
  Cards and Rework. A month, a quarter, half a year and a year begin with their first day and are compared with the same days of the one before.
- **What a time means on each sheet.** On Cards stand the cards accepted in it, each at its whole price, and those worked on and not accepted yet. On
  Rework stand the returns made in it, each with all it has cost since.
- **The costs say when there is too little to go by.** A forecast needs three accepted cards of the same size: before, a small card could get the price of a
  single large one. An average and a median are said from five accepted cards, on every sheet. Until then there is a dash, and it is said what is missing.
- **What was counted is said beside the number**: all the accepted cards, those with spend, those that were checked.

**What is fixed**

- A time is compared only with one that the work filled. A project that began in the middle of the last month showed growth that was not there.
- On a phone the search field covered the button that fits the board to the screen. It now has a row of its own.
- In What's new the button of refusals counted lines, not refusals, and could differ from the number above it.

## 0.9.0

**What you need to do**: open Costs and press **Count again** once. The price of returns is counted from the logs of the agents, and the past gets it only then.

**What is new**

- **What a card costs.** The sheet Cards of the costs shows the average, the median and the price nine of ten cards stay under, how many cards stand at which
  price, and the same by model, section and size. Each card has its forecast, its returns and what they have cost beside its price.
- **What rework costs.** The sheet Returns is now called Rework. It shows how many cards pass the check at the first try, what was spent on a card after it had
  been sent back, for what reason, and with which model, in which section and at which size that happens more often.
- **Which folders are outside the projects.** `npx ai-delivery-board@latest costs --outside` lists the folders with work that belongs to no project of the
  server. The list stays on this computer.
- **A tile of the costs in all the room of the sheet.** Press the button in its upper right corner. The arrows, on the tile and on the keyboard, go
  from one tile to the next; Esc brings all of them back.

**What is fixed**

- A new key for the same server or the same LiteLLM keeps what was said before: `--map`, `--rest`, `--moved` and the day from which it counts.
- The costs have no line of service text above the tiles any more. When they were counted and how much is bound to projects is behind the sign (i).
- The guide looks like the rest of the board: a switch instead of tabs, and lines only between the rows.

## 0.8.0

**What you need to do**: if this computer sends costs to a server, run `npx ai-delivery-board@latest costs` once: the hourly program renews itself and counts
the past anew by the corrected rules.

**What is new**

- **Cards from Excel and back.** The button Excel above the board brings tasks from the workbook of the board, from a table of another board or from your own:
  you see every task and where it will stand, and tick what you want. The same button takes the cards away. What is on the board is not changed, and a file
  accepts nothing.
- **A board that has moved to a server is found by itself**: its past spend goes along without `--moved`.

**What is fixed**

- Work on a board that is not here, such as a trial one, no longer lands on your cards with the same numbers.
- The price of a subscription is shared by tokens between your projects and all the other work of the program. Before, the projects carried all of it, also
  when most of the work was elsewhere. What went outside is a line of its own.
- The prices of all your subscriptions are written down in one window.

## 0.7.0

**What you need to do**: nothing.

**What is new**

- **Take your costs away as a file.** The button "Export" on the sheet "My costs" gives a book of Excel with a sheet for every table, a report on
  paper (PDF, from the print window), a CSV with all the work line by line, a JSON for your own programs, and FOCUS 1.5, the open format FinOps
  tools read. It takes what you look at: the same time and the same project. The file is made in your browser and goes nowhere else.

## 0.6.0

**What you need to do**: nothing.

**What is new**

- **Costs for a board on a server.** `npx ai-delivery-board@latest costs <address> <code>` reads the logs of the agents on this computer once an
  hour and sends numbers only: the card, the model, the tokens and the hour, and of work outside its projects just the tokens of a day. `costs --dry` shows them first, `costs --stop` ends it.
- **LiteLLM can send the costs too**, for those whose agents already work through it: `costs <address> <code> --litellm <address>`. One program beside
  it sends the numbers of everybody, and a session that a computer has sent as well is counted once.
- **The Costs tab begins with a chart of all the spend**, by days, weeks or months, and you divide it by models, by results or by sections. Point at a
  column to read its day. The lists under it wear the same colours, and the dearest tasks open with a click.
- **Subscription, API and tokens stand side by side.** The six numbers over the chart choose what the whole tab is about. In the lists a full tone is
  work done by subscription, a light one is paid by the token; the name of a column sorts by it.
- **My costs: all your projects on one sheet**, first on the Costs tab. What the money went to by projects, models and programs, what one accepted
  task takes, what is waiting for you, and which part of all the work the board could count at all. Tasks open with a click, also of another project.
- **Write down what your subscription costs**, and see it beside an estimate of the work done with it. A program with a price counts as paid by
  subscription, so there is no rule to write in a file.
- **A new price does not count the past anew.** The board remembers what the prices were: a change begins on the day it comes.
- **You lay out its tiles yourself.** Drag a tile anywhere, also to an empty place, and pull any edge or corner for the size. The others make way
  as you go. Your browser remembers it, for all the projects, and for a narrow window apart. The agents and the returns are tiles of the same sheet now.

## 0.5.0

**What you need to do**: nothing. A board started from a clone works as before and keeps its things where they were.

**What is new**

- **One command, and nothing to clone**: `npx ai-delivery-board@latest demo` opens the demo, `npx ai-delivery-board@latest` in the folder with
  your projects starts the board on them, and `npx ai-delivery-board@latest connect <project>` connects the agents. 1.3 MB, no other packages.
- **An update touches nothing of yours.** Settings, the sign-in, the database and its copies are in `.ai-delivery-board` in your home folder.
- **The board opens the browser by itself**, unless you say `--no-open`.
- **It has a name: OnMyOK.** AI Delivery Board stays under it, and the package and the repository are still called `ai-delivery-board`.

## 0.4.0

**What you need to do**

- **Start a new talk with your agents after the update.** An agent that hands a card over in Verify now has to say what it decided without
  you; one that does not know this gets a refusal that tells it what to do. Your own scripts pass `own_decisions` with the move, an empty list if
  there was nothing; for a Large card also `solution` and `review`, and for confidential and personal data `risks`.
- **The tool `prepare_artifacts` and the address `POST …/cards/<id>/artifacts` are gone**, and so is the refusal `artifacts_required`.
- **If somebody reads `board/tasks.json` past the board**, a script or a person on another computer: from the first write after the update the
  texts of accepted cards are not in it, there is a reference in their place. The file has schema 3, and an older board refuses to open it.

**What is new**

- **No more files about the work.** A Large card used to need four of them, `design.md`, `threat-model.md`, `verification.md` and `review.md`. Now
  the agent says the same in two or three sentences when it hands the card over: what was done and why, what the review found, and with
  sensitive data the risks. You read it in the card, and the search finds it by any word. Nothing stops you at the acceptance: cards that
  already wait in Verify can be accepted as they are. Files you already have stay where they are.
- **The board keeps every hand-over** in its own database, `data/board.db`: the report, how each criterion stood, whether the card was accepted or
  sent back. One file for all projects, nothing to install.
- **The texts of accepted cards are in that database too**, and the board file stays small: a real one went from 3 MB to 0.9 MB. In the card, in the
  search and for agents nothing changes.
- **A copy every day** of every board and of the database, for the last 7 days, in `data/copies/`. `KANBAN_COPIES` can name a folder on another disk.
- **People, teams and access are in the tables of the database**, for the day when the board has more than one user. Today it has one, and
  nothing on the page changes.
- **What the agent decided by itself** stands in the card before you accept it: what was left out, a limit, a behaviour, a library. The
  agent may say that there was nothing, and the card shows that too.
- **An agent asks you on the card**: when a choice is yours to make, it puts a question there with 2 to 4 options and says which one it
  advises. A question mark on the card and a filter show what waits for you. You choose or write your own answer; it stays on the card
  under **Decided**, and agents find it in the journal. Start a new talk with your agent so that it learns about it.
- **State and Next are read at a glance**: a long line is shown as a list of its facts, also on the cards you already have. Agents are told
  to write one short sentence there and to keep the rest in the record.

## 0.3.0

**What you need to do**

- If an agent of yours checks criteria through the API without the connector, it has to send `result` with `done: true`: what it got,
  in one line. Without it the answer is `result_required`. Agents on the connector learn this by themselves.

**What is new**

- **A criterion says what came out of the check**: "40 of 40" or "38 of 40", and who checked. "Does not hold" and "not
  checked yet" are different now, and neither lets the card into Release.
- **You choose who checks a criterion**: whoever did the work, another agent, or only a human. An agent can ask for a stricter check
  but not for a milder one.
- **A refusal says whether its rule can be changed**, and where: the "i" next to it in What's new. The help has the whole list.
- **A card keeps the forecast of its first day**: when it enters Build for the first time, the board writes down what such cards
  usually take, and nothing changes it afterwards. The card shows it next to what was spent, and after acceptance says whether that
  was less than usual, as usual or more. Cards that were already in work stay without one.
- **A forecast no longer looks exact**: "about $14, usually $8-23" in place of "$14.05".
- **Artifacts explain themselves**: what they are for, who writes them, and a request to copy into the chat of your agent. It takes the
  place of the button that made empty templates; the agent makes them by itself.
- **Agents keep the list of criteria short**, usually 3 to 7, and propose to split the card when it grows. Nothing is refused.
- **A card can name the card it fixes**, and that one shows where its defects were repaired.
- **Hermes is one agent under both of its names**, the one it gives itself and the one from its settings. It cannot check its own work
  as "another agent".
- **The card window opens in the middle**, as wide as its content. Its fields stand in groups: the task, its acceptance, the work, its
  links and spend. In the form a long criterion is shown whole.
- **The zoom of the board is in the row of icons again**, after a line, and not inside **View**. In a narrow window the icons stand
  above the tabs and are no longer cut off.
- **Quieter**: explanations are in short points and no longer in one block, and there are no black frames; the focus of the keyboard is blue.

## 0.2.0

**What you need to do**

- If an agent of yours moves cards through the API without the connector, it has to send `reason` when a card goes back from Verify
  or from accepted work. Without it the answer is `return_reason_required`.
- Press **Count again** in Costs once: spend is counted more exactly, and the numbers may become a little lower.

**What is new**

- **Sections stay short**: an agent sees the sections of the board when it starts and joins one of them. A new name is up to 40
  characters; dates, reasons and quotes go into the record. Longer names that are already on your board keep working.
- **A refusal in the card form is always in sight**: it stands beside the Save button, also when you are at the end of the form.
- **A card goes back with a reason**: whoever moves it from Verify or from accepted work to an earlier stage, a human or an
  agent, says in one line what has to be redone. The line stays on the card, and Costs has a view with all of them.
- **Costs answer questions**: what an accepted task usually costs, where the money went (accepted, waiting for you, in work,
  outside cards, thrown away), what each section and week took, what is dearer than usual. Cards and agents have views of their own.
- **An Excel template**, for a team that does not need the board yet: a kanban that builds
  itself from one table with the tasks, the date each reached a stage and the spend of each month; analytics, what changed since last month, and a
  filled example. The link is in the README.
- **A new license**: [FSL-1.1-ALv2](LICENSE) instead of the Sustainable Use License. Work and home use stays free, setting the board
  up for a client is allowed in so many words, and each version becomes Apache 2.0 two years after it comes out. Version 0.1.0
  stays under its old license.
- **Grey text is easier to read** in both themes: at least 4.5 to 1 against every background it stands on.
- **You and an agent on one card**: the form sends only what you changed and follows the agent in the rest. If both changed the
  same field, it says which one before anything is overwritten.
- **The board refreshes itself** every half a minute while you look at it, also when git has brought back an older file. If it
  cannot be read, the page says so.
- **Nothing typed is lost**: with an unsaved form the project, the language and the tab do not go away without a word.
- **Keyboard**: Enter opens a card and takes you into its window, Escape brings you back. The menu of a card also moves it up and
  down in its column.
- **Spend is counted more exactly**: an answer that Claude Code repeats in the log of a resumed session is counted once. A
  forecast for an agent looks at the cards where it did most of the work. When everything was paid by API, Costs no longer speaks of a
  subscription.
- **Commit and push look closer** at what would become public: repositories behind an ssh alias or a network folder, cards the
  commit itself belongs to, and what an agent stages while the check is running.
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
