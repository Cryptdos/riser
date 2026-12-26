# Working on Riser

Read this first. Riser is a takeoff tool for building services controls: devices counted off PDF drawings, the cable measured, the points listed, priced and bid. It follows Ferrule's structure, and since 26 Dec 2026 Ferrule's way of working too, kept lighter (the user's word, 21:57: *same process as Ferrule*). Ferrule (`Cryptdos/ferrule`) is a reference to read, never to change.

## Where the work is

**v1.4 is in QA.** Nothing is built or published until the user starts a build. **The list is `docs/enhancements-v1.4.md`:** what testing finds, as entries. No plan is being built; a build's step 0 names its plan here.

- **The cycle:** the user tries a release and says what he finds. That's QA: each finding is logged on the list as an entry, in his words, and nothing is changed in the code. When he says so, the entries for a build are reviewed together (the design review: a concept or mock-up where the look is new, for him to rule on) and set out in a plan. Then the build: its PRs one after another, the release, a short QA note, and stop. **Nothing is built that isn't an entry.** A better idea, or a widening of an entry, goes in the plan's §6 for the user, not into the build.
- **Versions:** `1.4.<n>`, the last number counting the PRs under 1.4, so a release says which PR it was made at. 1.4.0 and 1.4.1 came before PRs were counted; the first PR is 1.4.2. **Each PR moves the version in `package.json` on by one.** Releases are `v1.4.<n>`, made only at a build. 1.5 starts only on the user's word, at a significant change or milestone.
- **Entries** are numbered from E1 for v1.4, and named *v1.4 E1* in code, tests and commits. An entry says what's wanted, thinly: where its code is (pointers to check, as read when it was logged, not a design), what the user said, what's ruled, and what to look at once built. **Ruled** is the user's word; **as drafted** he's seen and left, so build it as written. Never build a struck-through entry, or one marked *not ruled*.
- **Ticking:** an entry is ticked `- [x]` with *Built: PR n.* after its title, in the PR that builds it.
- **The plan** (`docs/design-v1.4.x.md` for the first build, then `-x2` and on): §1 what to read, §2 ground rules (the PRs, the version they start from, any rule turned round), §3 the PRs in order and what each builds, §4 each entry as it will be built, §5 calls for the user, §6 *Changed during build* (small calls, and parked entries as bullets starting `**Parked`), §7 what follows. Where the list and the plan disagree, the list wins and the plan is corrected.
- **Settled, not to creep back** (the user's rulings, 2026): a drawing's mistakes are taken off as they are and corrected by hand, never chased with the designer; heights are left to allowance and wastage; no fit-for-purpose checks on cables, and a cable is a name with its price, drum and device limit; features that add steps or technical detail must earn their time on the way to the end result.

## How a build runs

- **A few PRs by theme,** in the plan's order, into `main`. **Each entry a commit of its own,** named for it (*v1.4 E1: a Linux build*), with its tests. A PR is merged with a **merge commit**, never squashed, so one entry can be taken out on its own. Keep `v1.0` level with `main` after a merge.
- **Before each PR:** `bun run typecheck`, `bun test tests`, `bun run build`, the whole interface test (`bun tests/ui.ts`), and a look at the change in the app (puppeteer screenshots). While an entry is being built, only its own tests and those near it.
- **A fix is made to fail first,** in a test where it can be. One that can't be is parked, with what was tried.
- **No stop inside a build.** Where something would once have stopped it (something costly to reverse, an entry that can't be built as written, entries that contradict each other), the entry is parked in §6 and the build carries on with what doesn't depend on it.
- **After the last PR:** `docs/release.md` gets a *New in 1.4.<n>* section in plain words; the publish job runs, a dry run first; the release's files are fetched and checked; the user gets the link. Then **the QA note,** short and from scratch: one line for each thing to try and what to see, plain fixes under *Fixed, to confirm*, what was parked and why, and *Calls for you*. Then the report, and stop. Nothing more is built without the user's word.
- **Publishing:** sessions get HTTP 403 from the releases API, so the job publishes: `gh api -X POST repos/Cryptdos/riser/actions/workflows/publish.yml/dispatches -f ref=main -F 'inputs[dry_run]=true'`, watched through (`gh api "repos/Cryptdos/riser/actions/workflows/publish.yml/runs?per_page=1"`, then the run's `status` and `conclusion`), then again with `false`. It refuses a version already on the releases page. Today it builds and tries Windows only; v1.4 E1 adds Linux.
- No workflow runs on a PR yet: the checks above are run here before each one goes up.

## Rules

- **The repo is public.** Nothing proprietary in code, tests, docs, commits, PRs or releases: no client drawings, names or drawing numbers, no firm's logo or details, no rates, nothing from the user's reference folders (read-only) or from a client's documents, takeoffs and screenshots made from them included. Generic examples only (FCU, VAV, EF). A case from the user's own project is rebuilt in a test with generic tags; his projects stay out of the repo. Scratch scripts are `tests/*.scratch.ts`, kept out by `.git/info/exclude`. If something proprietary is found already pushed, say so before any history is rewritten.
- **Chats stay private:** no links to Claude sessions or chats in commits, PR bodies, comments or files, whatever a default attribution says. Commits end with one `Co-Authored-By: Claude <model> <noreply@anthropic.com>` line only; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)` only.
- **No library is added** unless an entry says so.

## Where the code is

- `src/core/`: `model.ts` (the project and `checkProject`), `runs.ts` (each device's cable back to its outstation; chains, rings and shared radials; areas), `containment.ts` (the network cables follow, devices shared between loops), `presets.ts` (the usual cables and points), `tags.ts` (tags and what's doubtful about them), `checks.ts` (Check), `estimate.ts`, `points.ts`, `bidpdf.ts` (the bid pack).
- `src/server/`: `main.ts` (its flags, network access), `app.ts` (the API and a project's events), `storage.ts` (projects on disk, backups), `access.ts` (the access key).
- `src/web/`: `editor.svelte.ts` (the open project, undo, saving, what's picked), `components/` (`Viewer`, `Properties` with `PropGrid`, `DataGrid`, a bench each).
- Tests: `tests/core.test.ts`, and `tests/ui.ts`, the whole interface driven by puppeteer on a sheet `tests/sheet.ts` draws.

## Checking your work

- The interface first (`bun run build`), then a server on a scratch folder: `bun src/server/main.ts --projects /tmp/rproj --no-open --port 4821`.
- Interface checks: puppeteer-core with `/usr/bin/google-chrome`; close the browser at the end of the script.
- The program: `bun run build:exe` (Windows), `bun scripts/build.ts --exe --target linux`.
