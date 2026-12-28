# First steps

Not installed yet? [Start](../../../README.md#start) in the README.

1. Start the board in your own terminal, in the folder where your projects are: `npx ai-delivery-board@latest`. It opens http://localhost:7771.
   → the terminal is now named `OnMyOK` and shows `Sign-in code`, eight characters. It is a window of its own or the
   Terminal tab of your IDE, wherever you ran the command. The code is never in the chat with an agent
2. The page asks you to sign in. Enter the code, the last one in the terminal. Until then it shows no cards.
   → the window **How to sign in** opens. Switch on your PIN, finger or face (Windows Hello, Touch ID), a password, or both, and
   you will not need the code again. The session lasts 7 days or until the board restarts; the person icon opens the settings
3. The page shows three steps. **Choose a folder**: the one with the freshest work is offered, the rest are one press away.
   → the first step closes. Nothing in the project has changed yet
4. **Run the command** from the page in a second terminal, in any folder. "Which files change" says what it adds to the project;
   "Only for me" keeps all of it out of git.
   → the page sees that it is done and goes on by itself. If an agent was left out, the page names it
5. **Start the agent in the folder of the project** and give it the words from the page. An agent that is already running has to be started
   again. It asks whether to trust `kanban`: allow it.
   → the page says that the agent is connected, and when it proposes the first task, the board opens
6. Press the card. The agent has written what it is about; change it or add what is missing:
   - **Task size**: Trivial (a typo), Small (an ordinary change), Large (big or risky; the agent hands it over with a short report);
   - **Data class**: Public, Internal, Confidential, Personal data. It decides whether the card may reach a public repository;
   - **Acceptance criteria**: what must be true for you to accept the work. Without them the card stays in Inbox.

No agent at hand? Press **Open the empty board**, then **Add a card** at the bottom of Inbox, type a title and press Enter. **Connect an
agent** in the empty Inbox brings the steps back, and after the first card there is [the same command](agents.md) in the terminal.

The next project is under the pencil next to the project picker: tick its folder, then choose it in the picker, and the same three steps open.

## If something is wrong

| You see | Do this |
|---|---|
| "node" or "git" is not recognized | It is not installed, or the terminal was open while you installed it. Open a new terminal |
| "running scripts is disabled on this system" (Windows) | PowerShell blocks `npx`. Type `npx.cmd` in its place, or use Command Prompt |
| The page shows only the sign-in | The board was restarted, or a week has passed. Sign in again |
| PIN, finger or face is not offered | Browsers do it only at http://localhost:7771, not at 127.0.0.1 |
| A second finger cannot be added | One record is the whole computer, with every fingerprint, face and PIN it knows. Add the finger in the settings of the system |
| The password is lost | Sign in with the code from the terminal and set a new one |
| The code does not work | It is used once. After five wrong tries a new one is printed and sign-in waits a minute |
| Port 7771 is taken | The board is already running in another terminal. To run one more, such as the demo: `--port 7772` |
| The picker shows folders that are not your projects | The board was started in another place first. Name the right folder once: `npx ai-delivery-board@latest <folder>` |
| "The board file cannot be read" | `board/tasks.json` was edited by hand and is broken. Take it back from git or from `.ai-delivery-board/data/copies/` in your home folder, which has the last 7 days; the board does not write over it |
| "The description of this card is not in the database of this board" | The card was accepted on another computer, or `data/board.db` was lost. Put back the database from that computer or from `data/copies/` |
| Commit or push says the repository is public or unknown | The board holds a confidential or personal card. For a private repository outside GitHub: `git config kanban.visibility private` |
