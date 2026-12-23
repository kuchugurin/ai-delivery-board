# For AI agents working on this repository

Read [CONTRIBUTING.md](CONTRIBUTING.md) first; its rules apply to you.

- `npm run verify` must pass before you say that something works. Report failures with their output.
- Rules: `src/domain/board.ts`. API: `server/api.ts`. Connector: `server/mcp.ts`, `server/mcp-local.ts` and
  `server/mcp-tools.ts`. Contract: `docs/DATA-CONTRACT.md` and `docs/ru/DATA-CONTRACT.md`, changed together.
- Do not weaken a gate, a check or a test to make something pass. If a rule is in the way, say so and stop.
- Do not read or print `.private/`, `config/economics.json` or `config/projects.json`: they are the owner's.
- Do not commit or push unless you were asked to.

To use the board for your own tasks, see [Connecting an agent](docs/wiki/en/agents.md).
