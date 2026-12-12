---
description: How to set up a workstation for Agendai, run the quality gate, understand the pre-commit hook and regenerate the documentation and diagrams.
---

# Development

The daily workflow comes down to three things: setup, the checks that run before each commit, and keeping the documentation in step with the code.

## Requirements

- Node.js 24, the same major version as the Docker image.
- Docker and Docker Compose, for the database.
- Google Chrome or Chromium, only when you regenerate the diagrams. See [Diagrams](#diagrams).

## Setup

```bash
cp .env.example .env
docker compose up -d db mailpit
npm install
npm run db:migrate
npm run start:dev -- --env-file .env
```

`npm install` runs the `prepare` script, which points Git at `.githooks/`. Run `npm run prepare` to activate the hooks in a clone where that did not happen.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Runs the API with reload on change. |
| `npm run build` | Compiles `src/` into `dist/`. |
| `npm test` | Runs the unit and smoke tests with Vitest. |
| `npm run test:integration` | Runs the tests against a disposable PostgreSQL. Needs Docker. |
| `npm run lint` | Runs ESLint, including the complexity, depth, parameter and security rules. |
| `npm run typecheck` | Runs the TypeScript compiler without emitting files. |
| `npm run complexity` | Checks the cyclomatic complexity of each function in `src/`. |
| `npm run comments` | Checks the comment budget. |
| `npm run docs` | Regenerates the reference pages and the diagrams. |
| `npm run docs:check` | Checks the Markdown pages against the AI-readiness and style rules. |
| `npm run gate` | Runs lint, typecheck, tests, complexity, comments, the docs check and the static review. |
| `npm run db:generate` | Generates a migration from the Drizzle schema. |
| `npm run db:migrate` | Applies pending migrations to `DATABASE_URL`. |

## Pre-commit hook

Before each commit, the hook in `.githooks/pre-commit` runs two steps:

1. `npm run docs` regenerates `docs/generated/` and `docs/diagrams/`.
2. `npm run gate` checks the code and the documentation. A failure blocks the commit.

When both pass, the hook stages `docs/generated/` and `docs/diagrams/`, so the documentation in the commit always matches the code in it. The hook can only stage whole directories, so changes to docs you did not intend to commit will be included.

If `node` is not on the `PATH`, the hook looks for one under nvm, Volta or fnm. To skip the hook once, use `git commit --no-verify`. Skipping it leaves the documentation out of date, so do that only when you know why.

## Gate output and agent hooks

`scripts/gate.mjs` prints one line when everything passes. A failure prints the check, up to 15 lines and the path of the full log under `.tmp/gate/`. With the `CI` variable set, the full output is printed too.

The agent hooks in `.agents/hooks/` run at these moments:

| Moment | What runs |
| --- | --- |
| Before a write | Secret and comment checks on the new text, then lint, typecheck, related tests, complexity, comments and review for the uncommitted files. |
| After a write | The static review of the written file. |
| Before a commit and in CI | Every check, on every file. |

The prompt scan `.agents/hooks/prompt-secret-scan.mjs` runs on every prompt, in Claude Code and in OpenCode. A 16-digit sequence counts as a card number only when it passes the Luhn check and is not part of a complete UUID. An `sk-` key counts only when it does not continue a word, so a long name that starts with `task-` passes. The pre-write secret check in `scripts/review-best-practices.mjs` applies the same rule. `test/prompt-secret-scan.spec.ts` covers the scan and runs with the gate.

A write is let through when one of the failing checks names that file, because it is part of the fix. Commit and CI have no such exception.

A change to `package.json`, `tsconfig.json`, an ESLint or Vitest config or `scripts/`, or a deleted code file, makes the pre-write run cover the whole project. Writes made through a shell command skip the write hooks, and the commit gate catches them.

## Documentation

Two kinds of documentation live in `docs/`:

- Hand-written pages such as this one. Edit them directly. Keep each page's description between 50 and 160 characters, give each heading a specific name, and make every table complete, using `None` for an empty cell.
- Generated pages under `docs/generated/`. Do not edit them. `scripts/docs/extract.mjs` reads the source, and `scripts/docs/render-markdown.mjs` writes the pages:
  - Endpoints come from the controllers and the access policy.
  - Environment variables come from the Zod schema in `src/shared/config/env.schema.ts`. Add a `.describe()` to a new variable so it appears in the reference.
  - Tables come from the Drizzle schema in `src/shared/database/schema.ts`, read through `getTableConfig`.

`scripts/docs/check.mjs` checks the Markdown pages with a subset of the AI-readiness checks: description length, heading names, empty sections, table completeness, opening pronouns, link text and common AI-writing phrases.

## Diagrams

Diagrams are built with Archify. The generator writes these candidate files to `docs/diagrams/src/`:

- `data-model.erd.json` from the Drizzle schema, and `module-map.tree.json` from the folders under `src/`. The generator rewrites both on every run.
- `system-architecture.architecture.json` and `create-unit-request.sequence.json`, which are written by hand. The generator renders them but does not change them.

Rendering needs two things on your machine:

- Archify: the generator looks for `bin/archify.mjs` under `ARCHIFY_HOME`, which defaults to `~/.agents/skills/archify`.
- A Chrome or Chromium binary: Archify uses it to verify each diagram in a browser. Set `ARCHIFY_CHROME` to its path when it is not on the `PATH`.

Without Archify, the generator still writes the candidate files and prints a warning, but it does not render the HTML and SVG files. Commit the candidates anyway, so the diagrams can be rendered later.

The receipts that Archify writes live in `docs/diagrams/.archify/`, which is ignored by Git.

## Adding a feature

1. Create `src/features/<name>/` with the controller, service, schemas and module. Follow the rules in [Architecture](architecture.md).
2. Import the module in `src/app.module.ts`.
3. Scope every tenant query by `tenantId`, and add a test for the behaviour you change.
4. Run `npm run docs`. The endpoint reference and the module map update on their own. Add a short paragraph to the hand-written page that covers the feature.
5. Run `npm run gate`, then commit.

## Tests

There are two suites:

- `npm test` runs the unit tests and an HTTP smoke test. Neither needs a database, and both are part of the gate.
- Time never passes by itself in tests: `TestClock` in `test/integration/support/clock.ts` moves it, and the worker runs one pass at a time with `runOnce()`.
- `npm run test:integration` starts `postgres:17.12-alpine` through Testcontainers, plus Mailpit for the e-mail test, applies every migration to the empty database and runs `test/integration/`. The suite includes the latency measurement over 10,000 bookings, whose result is printed.

The workflow in `.github/workflows/ci.yml` runs the gate, the build, the integration suite and the migrations on every pull request and on pushes to `main`.
