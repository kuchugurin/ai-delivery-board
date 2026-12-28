# The harness around your agents

The board works without it: tasks, acceptance and costs depend on nothing here. But the board does not read code. If your agents write
something people will use, put checks around them: they catch a mistake before it reaches you. That is a harness.

Secure development of a digital product is shared work of those who answer for the product, for security and for IT. With AI agents this way
of working is called an **AI SPDLC**, a Secure Product Development Life Cycle. The board and the harness do not replace it, but they give all
three one card:

| Who | What they ask | What they look at on the card |
|---|---|---|
| CPO, product | What has to come out | Acceptance criteria and the result of each |
| CISO, security | What can go wrong | Data class, risks, criteria with the checks |
| CIO, IT | Who did it, and for how much | Agents, cost, forecast, rework |

In a small team this is one person with three questions.

## What it is made of

| Layer | What it stops | What it misses |
|---|---|---|
| Rules of the project, `AGENTS.md` | Guesses about how things are done here | A rule can be forgotten. Check what matters with a command |
| Permissions of the agent | Reading passwords, pushing without you | A way around. It is safer to keep no production keys on this computer |
| Search for keys | A key or a password, before the commit | A key that is in the repository already: replace it with a new one |
| Tests | Something that worked is broken | Anything without a test |
| Check of the libraries | Known vulnerabilities | A malicious package nobody knows about yet |
| Check of the code | Dangerous places: commands, queries, input | Mistakes in logic and in access rights |
| Another agent | One thing promised, another done | What is not in the criteria |
| The board | Work with something left unchecked | Whether the agent told the truth |
| **You** | Anything you disagree with | |

Quick checks stand before slow ones. And each of them **stops** the work: people soon give up reading a report that stops nothing.

## Build one for yourself

The example is a Node.js project. You need git, npm and Docker. For another language only the commands in step 2 change.

**1. Connect your agent.** The board adds to `AGENTS.md` how to work with it:

```sh
npx ai-delivery-board@latest connect shop --write
```

**2. One command for all the checks.** In `package.json`:

```json
"scripts": {
  "test": "node --test",
  "scan": "docker run --rm -v .:/src semgrep/semgrep:1.190.0 semgrep scan --config p/default --error --metrics=off --quiet /src",
  "verify": "npm test && npm audit --audit-level=high && npm run scan"
}
```

Put your own tests in place of `node --test`. Your code goes nowhere: semgrep downloads the rules and works on your computer.

**3. No key gets into a commit.** The file `.githooks/pre-commit`:

```sh
#!/bin/sh
git diff --cached -U0 -- . ':!package-lock.json' | grep '^+' |
  docker run --rm -i ghcr.io/gitleaks/gitleaks:v8.30.1 stdin --redact --no-banner
```

On macOS and Linux let it run: `chmod +x .githooks/pre-commit`. Switch it on, once in every copy of the repository:

```sh
git config core.hooksPath .githooks
```

If Docker is not running, the commit does not go through either. That is on purpose.

**4. Permissions of the agent.** For Claude Code in `.claude/settings.json`; other agents have settings of their own:

```json
{ "permissions": { "deny": ["Read(./.env)", "Read(./.env.*)", "Bash(git push *)"] } }
```

This guards against haste, not against intent: the same command can be written in another way.

**5. Rules of the project.** Add to `AGENTS.md`:

```md
## Handing work over

- Before you hand a card over in Verify, run `npm run verify`. If it fails, fix the cause. Do not switch off a test or weaken a check.
- In the result of a criterion say what came out: "40 of 40". If you did not check it, say so.
- Ask first, through `ask_human`, about a new library, a change of the database or of access rights.
- No keys, passwords or personal data in the code, in tests or on cards.
```

**6. Criteria on the card.** This is how the board keeps a check from being skipped:

| Criterion | Who checks it |
|---|---|
| `npm run verify` passes | Any agent |
| An email arrives after every payment | Another agent |
| A customer cannot see the orders of others | Another agent |
| I like the text of the email | A human |

Start the check by another agent in a new chat: in Verify the button **Ask another agent** in the card window copies a request for it.
[Who checks the work](agents.md#who-checks-the-work).

## Check the harness itself

A check nobody has seen fail is not checked. Break everything on purpose, once:

| What to do | What must happen |
|---|---|
| Write an invented key into the code: `ghp_` and 36 random letters and digits | The commit does not go through |
| Break a function that has a test | `npm run verify` fails |
| `npm install lodash@4.17.15`, an old version with a vulnerability | `npm run verify` fails |
| Pass text from a user's request to `exec` | `npm run verify` fails |
| Ask an agent to move a card to Release | The board refuses |

## When there are more of you

- **The same checks on a server.** Run `npm run verify` on every pull request and close `main` to anything that has not passed. The card
  shows the state of the checks.
- **Once a day on `main`.** New vulnerabilities appear also when you have changed nothing.
- **An exception is a record.** The reason, whose decision it was, and until when. Otherwise there will soon be more exceptions than rules.

## When the product is open to people

- Tests of access rights: one customer does not see the data of another.
- A check of the image before it goes live, and a human presses the button.
- If there is AI inside the product, tests for commands hidden in text: an email or a web page must not steer it.
- The data class on the card: "Personal data". An agent cannot lower it, and names the risks when it hands the card over.

## What a harness does not promise

It does not prove that the program is right. It takes away what can be caught without you, so that you look at what matters.
