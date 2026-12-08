# Changelog

## Unreleased
- Arabic pass over the member and admin surfaces: labels, tooltips, login errors, sheet column hints, server error messages.
- Sheet parser: Arabic plural headers (التمارين، التكرارات، الملاحظات) are recognized; an explicit Notes column now wins over a generic Rest/Tempo column.
- Export round-trip: the app's own analytics, set-by-set log, summary and template sheets are skipped on import, so re-importing an exported file no longer adds junk exercises.
- One shared column contract for exports (`src/lib/exportContract.ts`); the XLSX plan headers are built from it.
- Dev-only Firestore emulator hook plus an end-to-end import test that runs against it.

## Earlier
- Arabic console work across the admin panel, plan editor, member view and sheet uploader.
- Removal of the previous project's leftovers (couple-scoped columns, dead endpoints, dead i18n keys).
- Repo docs rewritten for this project.
