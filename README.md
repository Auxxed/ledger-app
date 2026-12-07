# Ledger

**Live app:** https://auxxed.github.io/ledger-app/

A fast, local-first sales book, expense log, and multi-balance tracker designed for phones and desktops—no accounts, no subscriptions, no cloud lock-in.

## Use Cases

- **Solo sellers, pop-up booths & side hustles**: Log sales, costs, tips, and payouts in seconds from your phone even with flaky venue Wi-Fi.
- **Multi-account / envelope balance tracking**: Keep separate running balances (cash drawer, bank, digital wallets) with exact opening-balance cutoffs.
- **Penny-exact revenue splits**: Split totals across weighted recipients using integer-cent conservation so splits always sum to the exact penny.
- **Spreadsheet-ready bookkeeping**: Export clean CSV reports (with formula-injection and carriage-return safety) for taxes or accounting.

## Highlights

- **Zero backend, offline-first PWA**: Single self-contained `index.html` + service worker (`sw.js`), works completely offline after first load.
- **Fast on large histories**: Memoized currency/date formatters and single-pass balance calculations stay smooth across thousands of entries.
- **Formally verified accounting invariants**: Penny-conservation proofs in Z3 (`tests/verify_invariants.py`) and 300-trial property tests (`tests/property_check.mjs`).

## Run Locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Tests & Verification

```sh
node --test tests/property_check.mjs
python3 tests/verify_invariants.py
```
