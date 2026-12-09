# Changelog

## Unreleased
- Dashboard hero follows the member instead of the calendar: it opens on the week he
  last trained and points at the next day in the plan's own order (Torso A finished
  points at Limbs A), derived from progress, logs and sessions rather than a fixed slot.
- The set-logging card is full width on a phone and its expanded body no longer sits
  beside the done-checkbox; the set row uses that width, and the per-set RIR column only
  renders when the sheet gives per-set values instead of repeating the exercise target.
- Per-user website background: the image is saved on the member's own `userAccounts` document (`websiteBackground`) instead of `adminSettings`, which is admin-only and answered a member's upload with `Forbidden`. The member branch of `/api/admin/account-save` validates the data URL, its size and the dim percent, and checks the target document belongs to the caller. The dim slider and Remove go through the same path, and the background hydrates from the account document on any device. The preview harness now mirrors the server's refusal (`scripts/theme-preview/mocks/syncService.ts`) and `scripts/theme-preview/bg-upload-proof.mjs` drives upload, dim and remove on the real Profile screen.
- Arabic pass over the member and admin surfaces: labels, tooltips, login errors, sheet column hints, server error messages.
- Sheet parser: Arabic plural headers (التمارين، التكرارات، الملاحظات) are recognized; an explicit Notes column now wins over a generic Rest/Tempo column.
- Export round-trip: the app's own analytics, set-by-set log, summary and template sheets are skipped on import, so re-importing an exported file no longer adds junk exercises.
- One shared column contract for exports (`src/lib/exportContract.ts`); the XLSX plan headers are built from it.
- Dev-only Firestore emulator hook plus an end-to-end import test that runs against it.

## Earlier
- Arabic console work across the admin panel, plan editor, member view and sheet uploader.
- Removal of the previous project's leftovers (couple-scoped columns, dead endpoints, dead i18n keys).
- Repo docs rewritten for this project.
