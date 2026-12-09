// Runtime checks for the Sales page "Hide profit" toggle.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function loadSalesHarness() {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  const code = scripts[scripts.length - 1][1]

  const els = new Map()
  const makeEl = (id) => ({
    id,
    innerHTML: "",
    textContent: "",
    value: "",
    className: "",
    style: {},
    dataset: {},
    children: [],
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return null },
    contains() { return false },
    querySelector() { return null },
    querySelectorAll() { return [] },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false } },
    focus() {},
    appendChild() {},
    removeChild() {},
    click() {},
  })

  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  globalThis.window = {
    location: { protocol: "https:", hash: "", href: "https://example.com/" },
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  }
  globalThis.location = globalThis.window.location
  globalThis.document = {
    activeElement: null,
    hidden: false,
    documentElement: makeEl("html"),
    body: makeEl("body"),
    getElementById(id) {
      if (!els.has(id)) els.set(id, makeEl(id))
      return els.get(id)
    },
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  }
  globalThis.alert = () => {}
  globalThis.confirm = () => false

  const expose = `
    return {
      db,
      get salesHideProfit(){ return salesHideProfit },
      setSalesHideProfit,
      get salesPayFilter(){ return salesPayFilter },
      set salesPayFilter(v){ salesPayFilter = v },
      get openSale(){ return openSale },
      set openSale(v){ openSale = v },
      get openCust(){ return openCust },
      set openCust(v){ openCust = v },
      vSales, renderSalesList, vOwed, renderPeopleList
    };
  `
  const app = new Function(code + "\n" + expose)()
  return { app, document: globalThis.document, store }
}

test("Sales page Hide profit toggle hides profit & cost everywhere while preserving total owed", () => {
  const { app, document, store } = loadSalesHarness()
  const today = new Date().toISOString()

  app.db.sales = [
    { id: "s1", date: today, name: "Widget", cust: "Alice", qty: 2, cost: 10, price: 25, rev: 50, prof: 30, pay: "debt", paid: false, cat: 0, pp: [{ a: 15, m: "cash", t: today }] },
    { id: "s2", grp: "g2", date: today, name: "Item A", cust: "Alice", qty: 1, cost: 8, price: 20, rev: 20, prof: 12, pay: "debt", paid: false, cat: 0 },
    { id: "s3", grp: "g2", date: today, name: "Item B", cust: "Alice", qty: 1, cost: 4, price: 10, rev: 10, prof: 6, pay: "debt", paid: false, cat: 1 },
    { id: "s4", date: today, name: "Gadget", cust: "Alice", qty: 1, cost: 5, price: 15, rev: 15, prof: 10, pay: "cash", paid: true, cat: 0 },
  ]

  // Default: profit is shown
  assert.equal(app.salesHideProfit, false)
  assert.ok(app.vSales().includes('id="sales-hide-profit"'))

  document.getElementById("sales-search").value = "Alice"
  app.openSale = "s1"
  app.renderSalesList()
  const normalHtml = document.getElementById("sales-list").innerHTML
  assert.ok(normalHtml.includes("profit"))
  assert.ok(normalHtml.includes("Your cost"))

  // Turn Hide profit ON (All filter + customer search)
  app.setSalesHideProfit(true)
  assert.equal(app.salesHideProfit, true)
  assert.equal(store.get("ledger_hide_profit_v1"), "1")
  assert.ok(app.vSales().includes("Profit hidden"))

  app.renderSalesList()
  const hiddenAll = document.getElementById("sales-list").innerHTML
  assert.ok(!/profit/i.test(hiddenAll), "Hidden mode must not show profit")
  assert.ok(!/Your cost/i.test(hiddenAll), "Hidden mode must not show Your cost")
  assert.ok(hiddenAll.includes("$95.00"), "Should still show total revenue")
  assert.ok(hiddenAll.includes("$65.00") && hiddenAll.includes("still owed"), "Should show total still owed")

  // Expanded multi-item sale must also hide cost & profit
  app.openSale = "g2"
  app.renderSalesList()
  const hiddenMulti = document.getElementById("sales-list").innerHTML
  assert.ok(!/profit/i.test(hiddenMulti))
  assert.ok(!/\bcost\b/i.test(hiddenMulti))
  assert.ok(hiddenMulti.includes("$20.00 each"))

  // Unpaid filter + Hide profit ON shows total owed in summary and day header
  app.salesPayFilter = "debt"
  app.renderSalesList()
  const hiddenDebt = document.getElementById("sales-list").innerHTML
  assert.ok(!/profit/i.test(hiddenDebt))
  assert.ok(!/\bcost\b/i.test(hiddenDebt))
  assert.ok(hiddenDebt.includes("$65.00") && hiddenDebt.includes("still owed"))
  assert.ok(hiddenDebt.includes("$65.00</b> owed"))

  // Turn Hide profit OFF restores profit & cost
  app.setSalesHideProfit(false)
  assert.equal(store.get("ledger_hide_profit_v1"), "0")
  app.renderSalesList()
  const restored = document.getElementById("sales-list").innerHTML
  assert.ok(restored.includes("profit"))
  assert.ok(restored.includes("cost $8.00"))
})

test("People page Hide profit toggle hides customer & per-sale profit while preserving total owed", () => {
  const { app, document, store } = loadSalesHarness()
  const today = new Date().toISOString()

  app.db.sales = [
    { id: "s1", date: today, name: "Widget", cust: "Alice", qty: 2, cost: 10, price: 25, rev: 50, prof: 30, pay: "debt", paid: false, cat: 0, pp: [{ a: 15, m: "cash", t: today }] },
    { id: "s2", date: today, name: "Gadget", cust: "Alice", qty: 1, cost: 5, price: 15, rev: 15, prof: 10, pay: "cash", paid: true, cat: 0 },
  ]

  // Toggle button exists on People page
  const owedViewOff = app.vOwed()
  assert.ok(owedViewOff.includes('id="people-hide-profit"'))
  assert.ok(owedViewOff.includes("Hide profit"))

  // Default: profit is shown on customer card and expanded paid sale rows
  app.openCust = "alice"
  app.renderPeopleList()
  const peopleNormal = document.getElementById("people-list").innerHTML
  assert.ok(peopleNormal.includes("$40.00 profit"), "Customer card shows total profit when visible")
  assert.ok(peopleNormal.includes("$10.00 profit"), "Paid sale row inside customer shows profit when visible")
  assert.ok(peopleNormal.includes("$35.00"), "Customer card shows amount owed")

  // Turn Hide profit ON: profit disappears on both customer card and paid sale rows, owed remains
  app.setSalesHideProfit(true)
  assert.equal(store.get("ledger_hide_profit_v1"), "1")
  assert.ok(app.vOwed().includes("Profit hidden"))
  app.renderPeopleList()
  const peopleHidden = document.getElementById("people-list").innerHTML
  assert.ok(!/profit/i.test(peopleHidden), "People list must not show profit when hidden")
  assert.ok(peopleHidden.includes("$35.00"), "Amount owed remains visible")
  assert.ok(peopleHidden.includes("$65.00"), "Total spent remains visible")

  // Turn Hide profit OFF: profit comes back
  app.setSalesHideProfit(false)
  app.renderPeopleList()
  const peopleRestored = document.getElementById("people-list").innerHTML
  assert.ok(peopleRestored.includes("$40.00 profit"))
  assert.ok(peopleRestored.includes("$10.00 profit"))
})
