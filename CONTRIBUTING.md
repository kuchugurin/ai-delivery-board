# Contributing

Open an issue before a large change, so that we agree on the idea first.

```sh
npm ci
npm run dev
npm run verify     # lint, tokens, types, build, tests, private-data check: the same as CI
```

Two principles decide what goes into the board:

- **Agents populate. Systems collect. Humans decide.** What an agent can fill in, the agent fills in. What git, CI and the logs
  know, the board collects by itself. The human keeps the task, the judgement and the decision.
  *Агенты заполняют. Система собирает. Решает человек.*
- **Every new feature must justify the human attention it consumes.** A field, a mark or a warning that changes no decision stays out.
  *Каждая новая функция должна оправдывать внимание человека, которое она забирает.*

And the rules of the code:

- **The rules of the board live in `src/domain/board.ts`.** The server decides by them and the page warns by them. Do not
  copy a rule anywhere else. A changed rule needs a test and a line in both language versions of the data contract.
- **Every text has two languages**: `t('English', 'Русский')`, called when the text is shown, not when the module loads. If
  you do not know Russian, write the English twice and say so in the pull request.
- **Plain characters**: a hyphen and straight quotes, also in comments. No long dashes and no typographic quotes; a test looks
  for them.
- **Components come from `src/design-system`**, through its public barrel. Colours and sizes are tokens; after editing
  `foundations/tokens/source` run `npm run tokens`.
- **What users or agents will notice** gets a line under "Unreleased" in `CHANGELOG.md` and `docs/ru/CHANGELOG.md`. For a
  release, that section gets the new number, the same one goes to `package.json` (`npm version --no-git-tag-version`), and the
  commit gets the tag `v<number>`.
- **New dependencies** need a reason in the pull request. Versions are exact.
- **Nothing private.** No real cards, names, paths or keys, also in tests and screenshots. `npm run check:private` looks for
  common cases; put your own words into `.private/patterns.txt`, which git ignores.

Not sure where to start? Take an issue marked "good first issue" and say there that you are on it. Questions and ideas go to
[Discussions](../../discussions).

Your change stays yours. By sending it you license it under the [license of this repository](LICENSE), and you let the author of
the board license it on any other terms as well, together with the rest of the code. If your employer owns what you write, ask
them first.

Work done with an AI agent is welcome. You answer for it as for your own: read it, run it, and say in the pull request what
you checked.
