# Quality checklist

Run before every push:

- [ ] `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit` passes
- [ ] `npm run build` passes
- [ ] `npx tsx scripts/import-matrix.ts` - every import case passes
- [ ] `npx tsx scripts/export-roundtrip.ts` - export then re-import yields the same exercises
- [ ] Arabic and English both render, with no leftover raw keys in the UI
- [ ] Nothing was tested against the live database

## Import and export checks
- The import matrix covers documented order, shuffled columns, minimal columns, a missing required column, extra unknown columns, a separate day column, two workout tabs, duplicate rows, Arabic headers, prefilled logs, and mixed Arabic/English headers.
- The round-trip check proves a plan survives export to XLSX and back: same exercises, same order, same fields, and the exporter's own analytics and log sheets are skipped rather than read as a workout.

## Responsive rules
- No horizontal overflow on any screen.
- Tables scroll inside their own container, never the page.
