// Benchmark and loader for Ledger-App pure accounting, formatting, and CSV functions.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function loadLedgerApp() {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  let code = scripts[scripts.length - 1][1]
  // Prevent auto-boot UI init at the bottom of the script if present, and expose internals.
  // Check where top-level init runs: stop before boot/init call by stubbing DOM cleanly.
  const dummyEl = () => ({
    innerHTML: "", textContent: "", value: "", className: "", style: {},
    dataset: {}, children: [],
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
    getAttribute() { return null }, contains() { return false },
    querySelector() { return null }, querySelectorAll() { return [] },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false } },
    focus() {}, appendChild() {}, removeChild() {}, click() {},
  })
  const store = new Map()
  globalThis.localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  }
  globalThis.window = {
    location: { protocol: "https:", hash: "", href: "https://example.com/" },
    addEventListener() {}, removeEventListener() {}, scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  }
  globalThis.location = globalThis.window.location
  globalThis.document = {
    activeElement: null, hidden: false,
    documentElement: dummyEl(),
    body: dummyEl(),
    getElementById: () => dummyEl(),
    createElement: () => dummyEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  }
  globalThis.alert = () => {}
  globalThis.confirm = () => false

  const expose = `
    return {
      db, get balData(){ return balData }, set balData(v){ balData = v },
      get balBase(){ return balBase }, set balBase(v){ balBase = v },
      get balLabelsArr(){ return balLabelsArr }, set balLabelsArr(v){ balLabelsArr = v },
      cents, money, bn, bmoney, num, normSale, normBal, normItem, normShrink, normPeople, normBase, normBulk,
      partSum, owedOf, moneyIn, splitCents, inflowList, sumFlows,
      groupSales, countSales, countRawSales, csvCell, unCsvCell, parseCSV, isValidYMD, prettyDay, shortDate, timeOf, doBalImport,
      customers, quickPickOrder, stockMap, stockLeft, bulkMap,
      balCurrent, balBreakdown, epayWalletCurrent, balNewestFirst, invOf, totalOf,
      catKeys, catKey, catKeyIndex, parseCat, normHidden
    };
  `
  // Wrap in a function so var declarations don't collide and return exports
  // Skip the final boot() call if any, or catch harmless DOM boot errors
  const fn = new Function(code + "\n" + expose)
  return fn()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const L = loadLedgerApp()
  function bench(name, fn, iters) {
    for (let i = 0; i < Math.min(10, iters); i++) fn()
    const t0 = performance.now()
    for (let i = 0; i < iters; i++) fn()
    const ms = (performance.now() - t0) / iters
    console.log(`${name.padEnd(34)}: ${ms.toFixed(4)} ms/op (${(ms * 1000).toFixed(1)} us/op)`)
  }

  bench("money(1234.56) x 500", () => {
    let s = ""
    for (let i = 0; i < 500; i++) s = L.money(1234.56 + i * 0.13)
    return s
  }, 150)

  // Seed 12 categories and 1500 sales for balCurrent benchmark
  L.balLabelsArr = Array.from({ length: 12 }, (_, i) => "Cat " + (i + 1))
  const base = {}
  const since = "2026-01-01T00:00:00.000Z"
  for (const k of L.catKeys()) base[k] = { amt: 100, since }
  base.cash = { amt: 500 }
  base.epay = { amt: 200, since }
  L.balBase = base
  L.db.sales = []
  for (let i = 0; i < 1500; i++) {
    const day = String((i % 28) + 1).padStart(2, "0")
    const mon = String((i % 9) + 2).padStart(2, "0")
    L.db.sales.push({
      id: "s" + i,
      date: `2026-${mon}-${day}T14:30:00.000Z`,
      name: "Item " + (i % 40),
      cust: "Cust " + (i % 50),
      qty: 1 + (i % 4),
      cost: 10,
      price: 25,
      rev: 25 * (1 + (i % 4)),
      prof: 15 * (1 + (i % 4)),
      pay: i % 5 === 0 ? "epay" : "cash",
      paid: true,
      cat: i % 12,
      pp: i % 7 === 0 ? [{ a: 10, m: "cash", t: `2026-${mon}-${day}T15:00:00.000Z` }] : undefined,
    })
  }
  bench("balCurrent(12 cats, 1500 sales)", () => L.balCurrent(), 100)
  bench("prettyDay x 200", () => {
    let s = ""
    for (let i = 0; i < 200; i++) s = L.prettyDay("2026-09-" + String((i % 28) + 1).padStart(2, "0"))
    return s
  }, 50)
  bench("groupSales(1500 lines)", () => L.groupSales(L.db.sales), 400)
}
