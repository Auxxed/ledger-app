# Ledger

A sales book for the hour you're actually selling. A booth, a pop-up, a food stand, a side hustle. You log the sale on your phone, and Ledger keeps the profit, who still owes you, and the cash in the drawer.

No account and no subscription. After one visit it opens with no connection. The book stays in the browser on that device.

**Try it:** [auxxed.github.io/ledger-app](https://auxxed.github.io/ledger-app/) (Ledger 1.14.0)

On a fresh open, tap **See it with sample data**. That fills the app with a made-up stand so you can click around. Your own numbers are not touched, and nothing you do in the demo is saved.

The pictures below are that sample data only. The yellow bar means you're looking at made-up numbers.

<table>
  <tr>
    <td><img src="docs/sample-totals.png" alt="Sample totals for the month, with cash and E-Pay kept separate" width="320"></td>
    <td><img src="docs/sample-quick-pick.png" alt="New sale with three sample items picked and the change due from a $50 bill" width="320"></td>
  </tr>
  <tr>
    <td><img src="docs/sample-sales.png" alt="Sample sales grouped by day, including cash, E-Pay, and an unpaid sale" width="320"></td>
    <td><img src="docs/sample-balance.png" alt="Sample cash drawer split by category, with Close shift" width="320"></td>
  </tr>
</table>

The Quick pick picture shows an order for a rib plate, a lemonade, and chips, paid with a $50.

## Who it's for

- People selling in person, including when the venue Wi-Fi is bad.
- Anyone keeping a few cash stacks (drinks, food, and so on) plus an E-Pay wallet.
- Anyone who wants a spreadsheet or a backup file for their own records, without signing up for anything.

## What you can do

- **Quick pick.** The items you sell sit at the top of New sale as buttons. Tap one to add it, tap again for another, and record the sale as cash, E-Pay, unpaid, or a split. Every new sale starts on Cash.
- **Price per item.** Each item in the sale has its own price box. Change it for this customer and your Quick pick price stays as it was. Blank costs count as $0; New sale flags them before you record. Enter 0 for a genuinely free item.
- **Payment and details.** Tap **+ Customer** for a paid sale. The name box opens automatically if anything is unpaid. Open **Details** for a discount, date or note.
- **Change.** Tap what they handed you, and the change to give back stays on screen in large numbers after you record the sale.
- **Sales.** Every sale, grouped by day. Search, and filter by how it was paid, the date, or the category. Tap an active date or category to remove it, or **Clear all** to reset the search and filters.
- **People.** Customers by name, unpaid tabs first and then sorted by frequent buyers, recently active, or most profitable, what they still owe, partial payments, and a short note. **Receipt** puts everything someone still owes into one photo you can send them.
- **Totals.** Week, month, or year. Cash and E-Pay stay separate. Category totals, expenses, and what's left over after them. Tap a top item or customer to see more.
- **Balance.** **Money** shows physical cash by category, profit and the E-Pay wallet. Preview how Reup changes your drawer before confirming. **Stock** tracks quantities and restocking. **History** has today's cash log and daily balances.
- **Close shift.** Count the whole drawer as one total, or each category's cash on its own, against what Ledger expects.
- **Stock.** Tell it how many you have. The count comes down as you sell, and a dot shows when you're low. The restock list writes out what to buy, ready to copy or send.
- **Discounts.** Take off a dollar amount or a percentage. It's divided across the items in whole cents.
- **Splits that add up.** A split sale is divided in whole cents, so the parts come back to the exact total.
- **Hide profit.** A toggle on Sales, People, and Totals hides the profit figures there, on New sale, and in the shared summary.
- **A PIN,** if you want the page locked when you set the phone down. A forgotten PIN cannot be recovered, so keep a backup.

You can also rename categories, hide ones you don't use, and switch between a dark theme and a light one.

## See it with sample data

1. Open the [live app](https://auxxed.github.io/ledger-app/) or run it locally (below).
2. On the welcome card, tap **See it with sample data**.
3. If you already have sales of your own, open the gear icon (Settings), find **Show it off**, and tap **Start demo**.
4. Walk through New sale, Sales, People, Totals, and Balance. The sample stand sells things like lemonade and plates.
5. Tap **Exit demo** when you're done. Your own book is still there. Reloading the page also drops the demo.

While the demo is on, backup, restore, and the PIN lock are switched off.

## Put it on your home screen

On iPhone, open the live link in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome and choose Install app, or Add to Home screen.

Load the page once while you have a connection. After that, the icon opens the same book offline.

## Your numbers stay on this device

Sales, Quick pick items, expenses, customer notes, balances, category names, the theme, a half-typed sale, and (if you set one) a salted hash of your PIN are stored in this browser's localStorage. The PIN itself is not stored.

Nothing in the app sends that book to a server. The service worker only saves this app's own files (the page, the manifest, and the icons) from the same site, so Ledger can open again with no connection. There is no account and no analytics.

Share, copy, and download run only when you tap them, and the copy goes where you send it.

The book lives in one browser on one device. It does not sync. Clearing the site's data, switching browsers, or losing the phone drops the book unless you kept a backup.

## Backups and spreadsheets

Open the gear icon. **Back up everything** writes one JSON file with your sales, Quick pick items, expenses, Balance, and category names. Check Downloads, Files or the app you shared to, then tap **Confirm saved**. Starting or dismissing a download doesn't reset the reminder. Settings shows your last backup date and the number of changes since then. If the file doesn't show up, use **Copy instead** and paste the backup into a note or an email to yourself.

Under **More backup options**:

- A password-protected backup. Ledger scrambles it on your device. Restoring asks for the password.
- A sales spreadsheet (CSV), a Balance spreadsheet, and an expenses spreadsheet. These open in Excel, Numbers, or Google Sheets. The sales spreadsheet is a record. Restoring the book uses the JSON backup.
- You can add Balance rows from a balance CSV. Duplicate rows are skipped, and what you already have is not replaced.

Restore shows you what's in the file before anything is replaced, and you get a few seconds to undo it. After a run of changes with no new backup, Ledger nudges you to make one.

## Run it on your computer

From this folder:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

Use a local server rather than double-clicking `index.html`. The offline cache is a service worker, and browsers only allow that on http or https.

## Tests

```sh
for f in tests/check_*.mjs; do node "$f"; done   # dates and CSV import, money math, Hide profit, lookup maps
node --test tests/property_check.mjs
node --test tests/browser_rush_hour.mjs   # taps through New sale and Close shift in headless Chrome or Chromium
python3 tests/verify_invariants.py
```

CI runs the first three on every push to main and on pull requests. The browser test also opens a sample book made in 1.9.2 and checks that every number still matches. The property tests and the Python script check that money splits stay exact to the penny. The Python script needs [Z3](https://github.com/Z3Prover/z3) (`pip install z3-solver`).

## License

[MIT](LICENSE). Copyright 2026 Nicholas Cushman.
