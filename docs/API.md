# Riser's API

JSON over HTTP at `http://127.0.0.1:4820`, or the next free port. The interface uses nothing else. An error is `{ "error": "…" }` with a 4xx status.

From the computer Riser runs on, no key is needed. From another, turn network access on and send `Authorization: Bearer <access key>`.

| | |
|---|---|
| `GET /api/health` | `{ ok, app: "riser", version }`, with no key |
| `GET /api/updates` | `{ any, full }`: the newest release on GitHub newer than this Riser, of any kind and of the full ones, each `{ version, url }` or `null`. Asked at start and hourly; `RISER_RELEASES=` (empty) asks nothing |
| `GET /api/projects` | Every project, newest first, each with a `list` of its sheets |
| `POST /api/projects` | `{ name }` makes one and returns `{ id }` |
| `GET /api/projects/:id` | The whole project; its version is the `ETag` |
| `PUT /api/projects/:id` | Replaces it. Send the version as `If-Match`: a 409 means someone else saved first, so read it again |
| `DELETE /api/projects/:id` | Moves it to the `Deleted` folder |
| `GET /api/deleted` | What's in `Deleted`, the last first |
| `POST /api/deleted/restore` | `{ id }`, as that lists it, puts one back and returns its `{ id }` |
| `POST /api/projects/:id/duplicate` | `{ name }` |
| `GET /api/projects/:id/file` | The project as one `.riser` file: a zip of its `project.json` and its drawings |
| `POST /api/projects/upload?name=<file>` | A `.riser` file as the body, up to 1 GB: made a project of its own, under its own name or another where that's taken; returns `{ id }` |
| `GET /api/projects/:id/backups` | `{ every, keep, copies }`: the copies kept as it changes, at most every `every` minutes and the latest `keep`, each `{ file, taken, sheets, items }`, the newest first |
| `POST /api/projects/:id/backups/restore` | `{ file, name }` makes that copy a new project, with its drawings, and returns its `{ id }`; the project itself is left as it is |
| `GET /api/projects/:id/summary` | Worked out: counts, runs, cable and containment totals, points, estimate and checks |
| `GET /api/projects/:id/csv/:list` | `takeoff`, `runs`, `order`, `containment`, `points`, `ferrule` or `estimate`; `?panel=<tag>` limits `ferrule` to one outstation |
| `POST /api/projects/:id/bid` | The bid pack as a PDF, also kept in the project's `exports` folder; `?for=client` gives the client's quotation, and `?preview` makes either without keeping it |
| `POST /api/projects/:id/drawings?name=<file>` | The PDF as the body; returns its register entry, which goes in the project's `files` with a sheet for each page |
| `GET /api/projects/:id/drawings/:file` | The PDF |
| `PUT /api/projects/:id/drawings/:file/pages/:page` | A JPEG of a page of a locked PDF, for the bid pack |
| `GET`, `PUT /api/projects/:id/drawings/:file/thumb/:page` | A small JPEG of a page, for the list of projects |
| `GET /api/projects/:id/events` | Server-sent events: `riser`, with Riser's own version, on connecting; `saved`, with the project's version, on connecting and at each save; `closing` when Riser is about to stop |
| `POST /api/quit` | Stops Riser, from its own computer only. Open pages save first; a 409 means one has changes it can't save |
| `GET /api/paper` | `{ company, bid }`: your headed paper, and the terms, assumptions and exclusions new projects start with |
| `PUT /api/paper` | Replaces it |
| `POST /api/projects/:id/library` | New projects start with this one's types, cables, containment and rates |

`src/core/model.ts` describes a project. Places on a sheet are in PDF points from its top left, as it's viewed. An item counts only when its `status` is `adopted`, so a program adding items should send them as `suggested` and leave the answer to a person.

Finding symbols happens in the browser, so the API can't start a search.

## Ferrule's CSV

`System, Tag, Description, Point, Form, Signal, Type, Terminals`: a row for each wired point, and one `comms` row for each networked device.
