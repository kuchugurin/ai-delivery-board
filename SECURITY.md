# Security

## Reporting a vulnerability

Use **Report a vulnerability** on the Security tab of this repository. Please do not open a public issue. Fixes go into
the latest version on `main`; there are no older supported versions.

## What the board assumes

It is a tool for **one person on their own computer**. The server listens on `127.0.0.1` only. Do not put it behind a proxy,
a tunnel or `--host`: it has one user and no access control between people.

## What the rules protect from

| Risk | Answer |
|---|---|
| Somebody at your computer opens the address of the board | A browser gets nothing before the human has signed in: no cards, no project names, no files. When the session ends, the page is covered |
| An agent accepts its own work, deletes or archives cards | These need a human session, and no setting opens them to an agent. The code is one-time and printed to the terminal; five wrong tries change it and lock it for a minute. After that the human may switch on the device (a PIN, a finger or a face each time) or a password |
| An agent weakens a card to pass a gate | It cannot lower the data class, make the task size smaller, change who accepts it, rewrite criteria once the card has been in Build, or touch a pinned one at any time |
| Another site writes to the board through your browser | `Host` and `Origin` are checked, the session is a header and not a cookie, bodies must be JSON, and the page refuses to be shown inside another one. The connector refuses every request that has an `Origin` |
| An agent reaches a project it does not work on | The connector's address opens one project |
| Card text carries orders for an agent (prompt injection) | The contract calls card text data; the fields are listed in `untrusted_text`; the gates do not depend on what an agent believes |
| A stranger's pull request passes for the work on a card | One from a fork is not matched by its title or branch, only by a number written on the card. Agents get no text from it |
| Card text runs as code in the page | It is rendered as text; only `http` and `https` become links; project files open sandboxed |
| Secrets leak through the file viewer | Env files, keys, credential files, hidden folders and anything outside the project are refused. The server gives out only the page itself, not the folder it runs from |
| Sensitive cards or agent logs reach a public repository | The board checks what a commit or push carries and refuses if the repository is public or unknown |
| History is quietly rewritten | The activity log is a hash chain and the What's new tab shows where it breaks. That finds a careless edit, not a forger: whoever can write to the file can rebuild the chain or cut lines off its end. Commit the log, and git will show it |
| A project you have downloaded brings programs of its own | Opening its board starts none of them. git and gh are found by the full paths of `PATH`, never in the folder of the project or in a `node_modules`, and git is told not to run what the config of a repository names and to go nowhere over the network. A commit you press runs the hooks and filters of that repository, as in a terminal |
| A dependency or an action is hijacked | Exact versions from the lock file, audit in CI, actions pinned by commit, no secrets in CI |

## What they do not protect from

**An agent that runs under your account can do what you can.** It can edit `board/tasks.json` directly, rebuild the
activity log, run `git push` itself, or read the sign-in code if it started the server or can read your terminal. The board
makes the right way easy and the wrong way visible; it is not a sandbox. If you need a hard border:

- run agents under another OS account, in a container or in a VM;
- protect `main` on the git host: pull requests only, required checks, no force push;
- give agents tokens that cannot push to `main`.

**A password is the weaker way to sign in.** An agent that finds it in a file, a chat or a browser profile signs in as you. The
device does not have this weakness. Neither helps against a program that replaces `config/sign-in.json` and makes the
board restart; the board says every change of these settings in the terminal.

**Nothing you say in a chat accepts work.** Until 0.10.0 a project could let agents accept by quoting you, and the board could not check the
quote. Boards that had this switched on are now accepted by hand, like the others.

The board has no key for agents: any program under your account can call the API or the connector and gets an agent's rights,
reading included. The sign-in closes the page, not the files: `board/tasks.json` lies in the project folder.
Holding a card keeps honest agents apart; it does not stop one that wants to take the card over.
The board also does not check that a report is good or true, only that it is given, and it does not verify the name an agent
gives itself.

## Data

- Cards and logs stay in your project folders.
- The board keeps its own things in `.ai-delivery-board` in your home folder, and a board started from a clone in the folder of the clone.
  `data/`, `config/` and `archive/` below are there.
- `data/board.db` holds the texts of accepted cards and what was said at the hand-overs of **all** projects, the
  confidential ones too, and `data/copies/` holds copies of the boards and of the database for the last 7 days. None of it is encrypted, and git ignores the
  folder. Taking a project off the board does not delete its lines: delete the file and the copies if they must not stay.
- The database has tables for people, roles and access. The board has one user and does not check them yet: they protect nothing today.
- The board calls out in three cases: `git push`, when you press Push; `gh repo view`, to learn whether a repository is
  public before something sensitive is committed or pushed; and `gh api graphql`, to read the state of pull requests while the
  board is open or an agent asks. The last one can be switched off: `git config kanban.pulls off` in the project.
- `board/activity.jsonl` and `board/usage.json` hold session ids and spend. `npm run connect` adds them to
  `.gitignore` if the project is in a git repository, and says so if it is not.
- `config/sign-in.json` holds a salted scrypt hash of the password and the public keys of your devices. Git ignores it.
- `npm run connect -- <project> --remove` leaves a copy of the project's cards and logs in `archive/`. Git ignores
  it. Delete it yourself if the data must not stay on this computer.
