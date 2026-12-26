# Riser

A small takeoff tool for building services controls: count devices off PDF drawings, measure the cable back to the outstation along the containment you draw, list the points, price it, and send out the bid as a PDF. One portable program, nothing to install, and it works with no internet.

## Run it

Put `riser.exe` in a folder of its own and double-click it. It opens in your browser. Close its window, or use **Settings > This Riser > Quit Riser**, to stop it. Only one runs at a time: opened again, it asks whether to close the one that's running, which saves first. Projects are kept in a `projects` folder beside the program: a folder each, with the drawings inside, so a project can be copied, zipped or backed up as it is.

Riser keeps a copy of a project as it changes, at most every ten minutes and the latest thirty. **Backups** (the clock at the top right, or a project card's ··· menu) lists them, and restores one as a new project with its drawings, leaving the project itself as it is. **Save as one file** puts a project and its drawings in a single `.riser` file, to keep or send; **Open a file…** on the first page makes it a project again, on this computer or another. A deleted project waits in **Deleted projects…** to be put back. Riser says when a newer version is out on GitHub; nothing of yours is sent.

The program isn't signed, so Windows may ask before running it the first time.

## How it's laid out

A **project** is the whole job, with every floor's drawings as sheets in it. They're counted, costed and bid together, and the first page lists each project's sheets under it.

The workbenches along the top go in order: Drawings, Takeoff, Runs, Points, Estimate and Bid (Alt+1 to 6). Whatever is picked shows in **Properties**, which floats over the drawing with the **Browser** and can be dragged, sized or folded away. The bar along the foot says what the keys do, how many are picked, where the pointer is, the sheet, the zoom and when it was last saved.

Every list is a grid worked like a spreadsheet: type over a cell, use the arrows and Shift, copy to and from Excel, fill down with Ctrl+D (a tag counts up), sort by a heading, and put a sum such as `12*2.5` in a number. Ctrl+Z undoes anything. A doubtful cell is flagged with what it may be, to use with one click.

**Settings** holds what's yours, not a project's: your name, company, logo, address and the terms bids usually have. Set them once and every project uses them.

## A job from start to finish

1. **Drawings.** Drop the PDFs in. For a long document, such as a proposal with the floor plans at its back, Riser asks which pages to add and fills in those that look like drawings. Riser reads each sheet's number, title, revision and stated scale, and keeps the register. A new revision replaces the old sheet: what moved is followed, what's gone is flagged, and what's new is suggested.
2. **Takeoff.** Riser lists the families of tags on the sheet (`VAV-*`, `FCU-*`, `T`). *Take off* suggests every one. Draw a tight box round one symbol and it finds every shape like it, with or without tags, turned and mirrored too. You can set how alike they have to be, and it can look for other sizes and angles. It flags symbols with no tag and tags with no symbol. Nothing counts until you adopt it: **A** adopts, **R** rejects, the arrows move along.
   Drawings have mistakes in them, and that's expected: every symbol is taken off whatever its tag says, and Riser points out a tag used twice, one misspelt, one from another floor, or one missing, with what it was probably meant to be. Type over a tag to correct it. What the drawing says stays beside it, in the grid, in Check and in the bid pack, and the correction survives a new search and a new revision. **Renumber** numbers a type, or those picked, in the order they read to a pattern such as `VAV-04-###`, showing every change before it's made.
3. **What isn't drawn.** Place devices by hand, or one beside every device of another type, such as a supply air sensor to each VAV. They're marked as added all the way through to the bid.
4. **Scale.** Measure a known dimension on each sheet. Riser doesn't trust the title block, since a PDF is often printed or cropped to another size, and it says so in the checks and the bid until you've measured. The scale set shows on the drawing's scale bar, which keeps to round lengths as you zoom, and along the foot. Measure something long: Riser warns when the distance is too short to be accurate, or doesn't agree with the title block.
5. **Runs.** Give a type its cables, from the project's own or a list of usual ones, with an allowance for each length. Every cable starts from the outstation. It can be a *separate run* to each device, a *daisy chain* in and out of one after the next (with its far end back at the outstation, as RS-485 is wired, so the end-of-line termination is in the panel), a *ring* that comes back to where it started, or a *shared radial*: one run to the first of a pair, with a link on to the next, each on cores of its own. Say how many rings or chains to share the devices between, draw *areas* on a sheet (North, South) so the devices in each have their own, or pick devices on the drawing and right-click to put those on one. Where a cable takes only so many devices on one, 32 on RS-485, Riser adds more and says so. Each ring or chain has its own shade and dash on the drawing. A cable can also go to the nearest of another type. *Cable to order* gives each cable's total by floor, with wastage and drums. Draw the **containment** and the cables follow it: each takes the shortest way on to it, along it and off by the outstation. Trays and trunking that touch are joined. Containment is measured and priced itself, or marked as by others, and each length says the most cables along it. A route can still be bent by hand, and a cable can be set to go straight across. Heights aren't modelled: allowances and wastage cover them. Cables to an outstation on another sheet go by a *riser*. Runs of anything else can be drawn by hand.
6. **Points.** Set them once for a type. A device can be wired point by point or sit on the network. *Points for Ferrule* gives a CSV that Ferrule's points import takes as it is.
7. **Estimate.** Sections and numbered lines, each with material, hours, plant, subcontract, wastage and profit. The labour rate, overheads, contingency, discount and VAT are set once, and the *Defaults* rows at the top of the grid fill in for any line without its own. The takeoff fills in the quantities, and lines of your own can be added to any section. A line with no price is flagged and never counted as nothing; 0 is free issue.
8. **Bid.** Two PDFs from the one job, shown as you change them and exported when they're right, both on your own headed paper with your logo and colour. The scope, assumptions, exclusions and reference are typed once and are the same in both:
   - **Client quotation:** a page or two with the scope, what's included, one price, exclusions, terms and somewhere to sign. No rates or schedules. The price is the estimate's, or one you type. While any line is unpriced it says "To be confirmed" rather than a total that's short.
   - **Detailed pack:** quantities, device, cable, containment and points schedules, and the marked-up drawings. Send it with blank rates for a contractor to fill in, with quantities only, with one total, or priced line by line. Your cost and mark-up are never in it.

**Check** lists what would make the bid wrong, by kind or by sheet, and takes you to each.

## On the network

Riser answers only its own computer until you turn on **Settings > Other computers**. Others then open the address shown and give the access key once. It's plain HTTP, meant for an office network and not for the internet. If two people change one project at the same time, the second is asked which to keep.

Everything the interface does goes through an [API](docs/API.md), so other programs can use it too.

## Limits

- Looking for other sizes and angles takes several times as long. A shape drawn quite differently needs its own example.
- A symbol mostly hidden under text or another symbol can be missed, so it's worth a look over each sheet.
- Scanned drawings have no text, so they're counted by symbol only, and tags are typed in.
- Cable lengths are plan lengths plus your allowances. They're for pricing, not for cutting.
- A PDF that needs a password won't open. One locked only against changes works, and goes into the bid as a picture.

## Build it

Needs [Bun](https://bun.sh).

```
bun install
bun run build        # the interface, into dist/web
bun start            # run from source
bun run build:exe    # dist/riser.exe; add --target linux or mac for those
bun run dev          # rebuild as you edit
bun run typecheck
bun test tests
bun run test:ui      # the whole interface in Chrome, on made-up drawings
```

To publish a release, set the version in `package.json` and the notes in `docs/release.md`, then start *Publish a release* by hand from the Actions tab. Its dry run builds and tries the program on Windows and publishes nothing. Nothing runs by itself.

`src/core` is the takeoff itself, with no browser or server in it. `src/server` keeps projects and serves the API. `src/web` is the Svelte interface.

GPL-3.0.
