# Rules for working on this project

1. **Firestore first.** All plan, account and settings writes go through the server or `src/lib/gymService.ts`. Supabase is a mirror and never the source of truth.
2. **Never test against real data.** The live database is read-only. Import and write tests run against a local emulator or a test project only.
3. **Every visible string goes through `t()`.** Arabic and English both ship; a raw key in the UI is a bug.
4. **No `window.confirm`.** Confirmation is an in-panel two-step control, because automated clicks cannot dismiss a native dialog.
5. **Export and import share one contract.** Column names, order and headers come from `src/lib/exportContract.ts`; never type headers inside a writer.
6. **Verify on the deployed build.** A change is only live when the served bundle hash contains it.
