# Project context: Gym Workout

A training app for a gym: a member trains from a plan, logs every set, and a coach or admin uploads and assigns plans from a sheet.

## What it does
- **Members** see their plan by day and week, log weight and reps per set, and track completion and body weight.
- **Admins** manage accounts, upload sheets, edit plans in a table editor, copy data between databases, and export plans as XLSX or PDF.

## Stack
- React 18, TypeScript, Tailwind, Vite
- Express server (`server.ts`, `api/`) for privileged work
- Firebase Firestore as the source of truth, Firebase Auth for sessions
- Supabase as an optional mirror
- Telegram bot for reports

## Import and export
Sheets are parsed with automatic column inference and a review step before saving. Exports come in XLSX and PDF and follow one shared column contract, so an exported file can be edited and imported back.
