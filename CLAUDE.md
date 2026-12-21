@AGENTS.md

## Rules for this project

- **Receipt / payment numbers are automatic and never editable.** Every new Payment (Paid) or Receipt (Received)
  entry gets a fresh number read from the ledger itself with `nextEntryNo()` (`lib/utils/nextEntryNo.ts`) at the
  moment it is saved - never a number carried in a form field or computed from a list the API may have capped.
  The "Receipt no." / "Payment no." boxes are shown read-only. Entries saved together in one go share one number.
  An existing entry keeps its number; it is not retyped when edited. (Bill / invoice numbers typed by the user
  on Sale / Purchase bills are different and stay editable.)
- The API returns at most 1000 rows per request. Any query that needs *every* row (a sum, a maximum, a next
  number) must pass `all: true` to `useSupabaseQuery`, or use `fetchAllRows`.
