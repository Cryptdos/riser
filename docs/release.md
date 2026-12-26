A takeoff tool for building services controls: count devices off PDF drawings, measure the cable, list the points, price it and send the bid. One portable Windows program, nothing to install.

**To run it:** unzip, then double-click `riser.exe`. It opens in your browser. It isn't signed, so Windows may ask before running it the first time.

**New in 1.4.1**

- **Properties keep to what you picked.** A project opened from one of its sheets on the list of projects went back to the sheet's properties at every change, such as + Cable. Now a type, an item or a run stays picked while you work on it.

**New in 1.4**

- **Areas split the cabling.** Draw a box round part of a sheet and name it, North or South say: from the sheet's properties (+ Area) or by right-clicking the drawing. The devices in each area get rings and chains of their own, split further only where a cable takes no more devices on one. Devices outside every area are shared out as before. Two boxes with the same name make one area of a part that isn't square.
- **RS-485 as it's wired:** a daisy chain whose far end comes back to the outstation, so the end-of-line termination is in the panel and not hidden in the field. Choosing an RS-485 cable sets it, and it's measured like a ring.
- **Rings told apart on the drawing:** each ring or chain of a cable has its own shade and dash, cables that go the same way are drawn side by side, and pointing at one gives its name.
- **How they were shared out is said:** under Rings or Chains, *Worked out* gives how many there are and the devices on each, which areas split them, and a warning where a cable's limit (32 on RS-485) made more than were asked for.
- A cable made a ring or chain starts at 1 m on each length rather than 3 m. Projects you already have keep the allowances they were given.
- Leaving part of a sheet out of the search is now **+ Leave out**, so it isn't mixed up with **+ Area**.

**New in 1.3.1**

- **Reviewing goes on with A, A, A.** However a suggestion is adopted or rejected (A or R, the review bar, its properties or its right-click menu), the next one is picked and shown, ready for the next A or R.
- **More cables, and any cable.** Belden 9841, 9842 and 8723 (or equivalent) and BS 5308 instrumentation cable from 1 to 20 pair are on the list. Type into a cable's box to find one ("5308 10", "9841", "2pr"), or type a cable that isn't on the list, such as an LV power cable, and it's added to the project.
- Messages in the corner no longer get in the way of a click on what's under them.

**New in 1.3**

- **Drawings with mistakes in them are taken off as they are.** Every symbol is counted whatever its tag says, and Riser points out the doubtful ones: a tag used twice, one misspelt, one from another floor, one missing. Type over a tag to correct it: what the drawing says stays beside it, in the grid, in Check and in the bid pack, and the correction survives a new search and a new revision.
- **Renumber,** as Ferrule does it: number a type, or the ones picked, in the order they read and to a pattern such as VAV-04-###, seeing every change before it's made.
- **Ferrule's property grid:** its own drop-down lists, suggestions beside a value, a value from elsewhere shown faint with Reset where it's been set by hand, buttons on a heading such as + Cable, and stepping through several picked items.
- **Ferrule's data grid:** a doubtful cell is flagged with what it may be ("You may want VAV-01-004: Use it"), drop-down columns show their ▾, IO types are coloured badges, Check's count is on each row, and there's Pick all and Fill down.
- **Your data looked after:** the copies Riser keeps of a project can be restored as a new project from Backups; a project can be saved as one .riser file and opened on any other computer; deleted projects can be put back.
- **Project cards** with a picture of the first sheet, what's waiting for review, and its sheets to open straight from the list.
- **Export** gathers every CSV and the one-file project in one menu.
- **Riser tells you when a newer one is out,** as Ferrule does, from GitHub's releases page. Nothing of yours is sent.
- Ferrule's appearance settings (font, paper colour behind the drawing, buttons with names or icons), a sheet overview while zoomed in, windows that size from any edge, and Check grouped by kind.

Projects from 1.0 to 1.3 open as they are: put the new `riser.exe` over the old one.
