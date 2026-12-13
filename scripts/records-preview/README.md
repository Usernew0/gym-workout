# The preview harness

One page that renders the gym cards on their own, so a change can be looked at without the app,
without an account and without a network. It is a build-time tool: nothing here ships.

`entry.tsx` builds the page, one `<Card title="...">` per case, with fixture data written next to it.
`index.html` and `vite.config.mjs` are the wrapper.

## Build it

    npx vite build --config scripts/records-preview/vite.config.mjs

The output lands in `scripts/records-preview/dist/` and is served as a static site. It is built from
the working tree, so a rebuild is needed after every change.

## Shoot one card, in both languages

    node scripts/records-preview/shoot.mjs "The final pair" /tmp/final-pair

That writes `/tmp/final-pair-en.png` and `/tmp/final-pair-ar.png` at 390 wide and 2x, which is the
width these screens are reviewed at. The card is found by its title text, so the argument has to
match the title in `entry.tsx`; a section that is not there prints which language failed and why.

Arabic is set through the same storage key the app reads (`love_app_lang`), so the shot is the real
component in the real direction, not a translated copy.

## The stacked pair

`"The final pair · the recording card and the day's list, on one screen"` renders the recording card
directly above the list of the day's saved workouts, from the same fixture. It exists because the two
surfaces write the same set differently and that difference is only visible together:

- the recording card is a form, so it follows the page's direction: in Arabic the set number sits at
  the right edge and the fields run right to left;
- the list's set line is an expression inside a sentence, so it reads left to right in both
  languages, because its unit is Latin and the numbers are the content.

Both show the weight and its unit as one island with the sign beside it, and the island must read
`kg ×`, never `× kg`. The island carries `whitespace-nowrap` and `shrink-0` because at 390 it
otherwise breaks between the unit and the sign.

After touching either surface, rebuild, shoot that section, and look at both pictures: the set rows
for the bidi order and the island, and the line under the counts for the number's own case.

## Looking at a picture

`tools read --file-path <file>` renders it. Check the decimal and the two-digit weights, not just a
round number: `82.5` and `60` are where an island usually breaks.
