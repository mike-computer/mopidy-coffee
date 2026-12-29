# Template concepts

Static prototypes, one per UI template, that the user picked from. Open `index.html` in a browser. All songs and artists are invented.

Each folder is the design reference for its template: composition, colour, type, motion and how the queue behaves. The code is throwaway; rebuild it in React instead of porting it.

- `openspec/ROADMAP.md` decides features, not these prototypes. The listener count shown here is not a feature; leave it out. Search and shortcuts go further in the roadmap than in these prototypes: search runs on submit and its results open in a modal popup, not in a page or panel that changes the layout.
- Known weak spots to solve in the real templates:
  - **Pour:** performance on real phones; choosing inks from real covers; on the phone, "Play now" and "Play next" are hidden until a row is tapped.
  - **Line:** the second desktop row reads right to left; tall phone rows; more than about five sources need a colour rule.
  - **Order rail:** loud for all-day use; the first upcoming ticket sits below the fold on a phone.
  - **Deck:** real covers need dithering; between 560 and 1180 px it is a stretched phone layout.
  - **Sleeves:** missing or poor covers; colours need a contrast check.
