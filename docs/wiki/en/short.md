# How it works, in one page

Agents do the work, you accept it. Work cannot be accepted until every criterion is checked. The log shows who did what.

## The way of a card

| Stage | Who | What happens | To go further |
|---|---|---|---|
| Inbox | **You** | Write the idea and the acceptance criteria: what must be true for you to accept the work | At least one criterion |
| Discovery, Design | Agent | Finds out what is needed and chooses a solution. A simple task does without it | |
| Plan | Agent | Takes the card and splits the work into steps | Room in Build |
| Build | Agent | Does the work. A second agent cannot take this card | What it decided by itself. For Large, a short report |
| Verify | **You** | Check it and press **Accept**. Not right? **Send back**: the board asks what has to be redone | All criteria ticked |
| Release | **You** | The work is accepted. Press Commit in the card window, then the cloud at the top | |
| Retro | **You** | Write down what you learned. You may skip it and put the card in the archive at once | |

## Projects

| Question | Answer |
|---|---|
| What is a project? | A folder on your computer. The board takes the folders that lie next to its own |
| How do I add one to the list? | <!--edit--> The pencil next to the project name: tick the folder |
| How do I make a new one? | Create a folder next to the board, or clone a repository there. It is under the pencil at once |
| Where are its cards? | In the project itself, in its folder `board`. It appears with the first card |
| How do I connect an agent to it? | Its empty board leads you. Later, in a second terminal: `npx ai-delivery-board@latest connect <project> --write`, then start the agent again |
| How do I take it off the list? | <!--edit--> Untick it. The cards stay: tick it again and they are back |
| How do I see what will be ready, and when? | The tab Timeline: write a result and its day, and the board counts the rest. No dates needed - do not open it |
| My projects are in another folder | Name it once when you start the board: `npx ai-delivery-board@latest D:\work`. It will remember |

## Where to press

| You want to | Where |
|---|---|
| Find a card | The search in the right corner, one for all the tabs |
| Add a card | <!--plus--> The plus next to the search, or Add a card at the bottom of Inbox |
| Edit, move or put away | <!--more--> The three dots on the card, or the right mouse button |
| See only some of the cards | <!--filter--> Filter |
| Switch the colours off | <!--palette--> Colours of the cards |
| Rows, groups, what the cards say | <!--view--> View |
| See the whole board at once | <!--fit--> Fit, after the line next to the search |
| Bring a card back | <!--archive--> Archive and Trash at the top |
| Change a limit | <!--edit--> The pencil at Plan and Build; it comes with the mouse |
| Learn what was done without you | The tab What's new |
| Learn what it costs | The tab Costs: the usual price of a task, where the money went, what is ahead |

## Icons and words

| Icon or word | What it means |
|---|---|
| <!--help--> Question mark | An agent asks you to choose. Open the card and answer |
| <!--lock--> Lock | No acceptance criteria: the card goes no further |
| <!--shield--> Shield | Confidential or personal data |
| <!--external-link--> Arrow | Opens what there is to check |
| <!--circle-dot--> Circle with a name | Who is at work on the card now |
| 1/2 | One criterion of two is ticked |
| #12 | A pull request on GitHub. A triangle next to it: something is wrong there |
| Trivial, Small, Large | Task size: a typo, an ordinary change, anything risky. Large is handed over with a report |
| Agent's report | What the agent decided by itself, what was done and why, what the review found, risks for the data. The agent writes it, you read it in the card window |
| Data class | Confidential and personal data does not go to a public repository, and the agent names its risks |
| WIP limit | How many cards may be in Plan, and how many in Build, at once |

## If the board says no

| You see | Why | What to do |
|---|---|---|
| Only the sign-in, no cards | The board was restarted, or a week has passed | Sign in: PIN, finger, face or password |
| A card does not enter a stage | A criterion or room is missing | Open the menu of the card: it says which |
| Another agent is at work | Only one agent works on a card | Wait, or press Free the card in its window |
| The agent does not see the board | The board is not running, or the agent was not restarted after connecting | Run `npx ai-delivery-board@latest`, then start the agent again |
| Commit or push is refused | The board holds private data, and the repository is public or unknown | Make the repository private. It is private, but not on GitHub: `git config kanban.visibility private` |
