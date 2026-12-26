# Riser v1.4: the list

*Started 26 Dec 2026, on the user's word (21:57): from now on Riser is worked as Ferrule is. What testing finds is logged here as entries, and a build is made only when the user starts one, by a plan of its own.*

**How this list works:**

- An entry says what's wanted, thinly: where its code is (as read when it was logged: pointers to check, not a design), what the user said, what's ruled, and what to look at once built.
- Entries are numbered from E1 for v1.4, and named *v1.4 E1* in code, tests and commits.
- **Ruled** is the user's word; **as drafted** he's seen and left, so it's built as written. An entry marked *not ruled* isn't built until he rules on it.
- An entry is ticked `- [x]` with *Built: PR n.* after its title, in the PR that builds it.
- Nothing is built that isn't an entry here.
- **Before the list:** 1.4.0 (areas that split rings and chains, RS-485 chains back to the outstation, each ring and chain its own shade, the *Worked out* line) and 1.4.1 (Properties keep to what's picked) were built straight from the QA of 1.3, before entries were kept.

## From the QA of 1.4.1

- [ ] **E1. A Linux build with every release.** *Feature. The publish job (`.github/workflows/publish.yml`): it builds `riser.exe` on Windows, tries it with the whole interface test, zips and publishes it, and nothing for Linux. `scripts/build.ts --exe --target linux` already makes `dist/riser-linux`. Network access: `src/server/main.ts` (`--host`, and an access key set in Settings first), `src/server/access.ts`, the README's* On the network. *The user's words (26 Dec 2026, 21:57):* make sure you publish a Linux build along with the Windows build. Eventually the plan is a Linux server running Riser, reached over the network for working together.
  - **What's wanted.** Every release carries the Linux program beside the Windows one, built and tried in the publish job as the Windows one is.
  - **Not ruled yet, for the design review:**
    - The publish job builds the Linux program on Linux, starts it, runs the whole interface test against it as it does `riser.exe` on Windows, and publishes `riser-<version>-linux.zip` (the program, README and LICENSE) beside `riser-<version>-windows.zip`.
    - A server has no browser of its own, and network access needs the access key that's set in Settings on the computer itself. So started with `--host 0.0.0.0` and no key yet, Riser makes one, keeps it as Settings would, and prints it with the address.
    - The README gets *Running it on a server*, as Ferrule's has: started listening on the network with no browser of its own, kept running as a service, and what the access key guards.
  - **To look at once built.** The release has both files. The Linux one, unzipped on a Linux machine and started with `--host 0.0.0.0 --no-open`, says its address and key, and another computer opens a project with that key.
  - **Later, not this entry:** working together on one project. Ferrule's v0.10 brings changes for several people at once, to be copied into Riser when they come (the user, 21:57).

## Not entries yet

*Ideas from earlier rounds, kept so they aren't lost. None is built until the user makes it an entry.*

- Sending a takeoff to Ferrule over its API, then an MCP agent.
- Comparing two revisions of a sheet side by side.
- One list of everything doubtful in a project.
- A device library window.
- Project folders: Ferrule's first, then brought over.
- Interim valuations (percent complete, retention): left out of 1.0 on purpose.
