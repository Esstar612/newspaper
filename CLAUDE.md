# CLAUDE.md

## Working rules
- Show core code and where it will go before writing it.
- Size each PR so a reviewer can comfortably review it. Group related changes into one PR instead of opening one per small fix.
- Keep comments near zero. Add one only when the code can't say it.
- No attribution or co-author lines in BUILD_LOG.md or commit messages.
- No em dashes anywhere.
- No invented numbers. Every figure comes from a file, command output, or a cited source.
- No secrets or server-only keys reachable from client code.
- Ask before pushing, making paid or rate-limited API calls outside normal page loads, or writing to the database. That includes `/api/cron/*` and `/api/admin/*` ingestion, which write to the MongoDB database behind `MONGODB_URI`.

## Sizing
State the tier at the start of each task. When unsure, pick the higher one.
- Risky areas: money or billing, auth or permissions, deleting data, `models/` schema changes, production infrastructure (Vercel config, cron schedules, CI workflows, keys and env), and paid API or eval spend (`/api/ask`, embeddings, `/api/cron/*` and `/api/admin/*` ingestion).
- Docs, comments, or config only (not production infrastructure): no plan review and no Cursor review. Run whatever checks apply.
- Small: one area, roughly under 100 changed lines, none of the risky areas. Examples: copy, a UI fix, a new health or status field, a test. No plan file and no plan review. Where it makes sense, write a test that fails without the change. Run tests and checks, then one Cursor review round of the diff. CI is the gate.
- Medium: a new feature across a few files, none of the risky areas. No plan file and no plan review: put a short plan (a few lines) in the commit message or PR description. One Cursor review round of the diff.
- Risky: anything touching a risky area. The full flow: plan file, plan review loop, and build and code review loop.
- One code reviewer per change, reviewing the diff.

## Plan review loop
1. Save the plan to `docs/plans/<YYYY-MM-DD>-<step>.md`. Every plan step names the test that proves it.
2. Before showing the plan, have the `plan-reviewer` subagent review it. Call the subagent directly; `/plan-review` is for manual use and waits for the user.
3. Apply the required changes. One round is the default: re-review only when the reviewer raises a blocking issue (a "send back" verdict or a correctness bug), up to 3 rounds, then show any unresolved findings.
4. Stop and ask, without deciding, when a finding needs the user's decision.
5. Save every round verbatim to `docs/reviews/<YYYY-MM-DD>-<step>-r<round>.md`, where `<step>` matches the plan file and `<round>` starts at 1.
6. With the final plan, show the final verdict verbatim, the findings applied, and the findings rejected with the reason for each.

## Build and code review loop
1. Write each step's test first and confirm it fails, then implement until it passes.
2. Run `npm test`, `npx tsc --noEmit`, and `npx eslint .`, and fix any failures. The hooks in `.claude/settings.json` already lint each edited file, flag new em dashes, and type check and run the related tests before a turn ends; they do not replace the full runs.
3. Run `scripts/review.sh --plan docs/plans/<file>` (Small and Medium changes have no plan file, so they omit `--plan`). Fix every correctness, rule, test, TypeScript, and plan-drift finding. Small and Medium: one round. Risky: run it again, and stop at "No findings." or when only nitpicks remain, or after 3 rounds.
4. For UI changes, run `npm run dev` and open each affected page in the browser. Confirm it renders with real data and the console shows no errors.
5. Stop and ask when a finding needs the user's decision.
6. Hand over the change with the final review output verbatim, the findings fixed, the findings skipped with the reason for each, the test results, and what was checked in the browser.
7. Every pull request also gets the Claude review (`.github/workflows/claude-review.yml`), which applies the same checklist as `scripts/review.sh`, reads the plan the PR names, and posts inline comments plus one "Claude review" summary. Fix or answer each finding before merging; a new push reviews again. For a Small or Medium change that goes through a pull request, this is its one code review, so skip step 3.

## Hooks
- `.claude/hooks/protect-secrets.sh` blocks edits to `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key` and `.vercel/`. Change those by hand.
- `.claude/hooks/check-file.sh` runs ESLint on each edited source file and flags em dashes on new lines.
- `.claude/hooks/check-before-stop.sh` runs `npx tsc --noEmit` and `vitest related` on the changed files before Claude finishes, and sends failures back to fix.
