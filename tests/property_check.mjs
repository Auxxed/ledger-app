// Property-based tests for Ledger-App accounting, CSV, running balance, and sanitizers.
import test from "node:test"
import assert from "node:assert/strict"
import { loadLedgerApp } from "./bench.mjs"

const L = loadLedgerApp()

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test("splitCents conserves exact cent total, respects caps, and handles negative/NaN/Infinity", () => {
  const rng = mulberry32(2026)
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(rng() * 10)
    const caps = Array.from({ length: n }, () => Math.round(rng() * 50000) / 100)
    const capSum = caps.reduce((a, b) => a + Math.round(b * 100), 0)
    const total = Math.round(rng() * (capSum + 5000)) / 100
    const parts = L.splitCents(total, caps)
    assert.equal(parts.length, n)
    const gotCents = parts.reduce((a, b) => a + Math.round(b * 100), 0)
    const wantCents = Math.min(Math.round(total * 100), capSum)
    assert.equal(gotCents, wantCents)
    for (let i = 0; i < n; i++) {
      assert.ok(parts[i] >= 0)
      assert.ok(Math.round(parts[i] * 100) <= Math.round(caps[i] * 100))
    }
  }
  // Edge cases: negative, NaN, Infinity
  assert.deepEqual(L.splitCents(-50, [10, 20]), [0, 0])
  assert.deepEqual(L.splitCents(NaN, [10, 20]), [0, 0])
  assert.deepEqual(L.splitCents(Infinity, [10, 20]), [0, 0])
})

test("balCurrent single-pass matches per-category balBreakdown oracle across random sales", () => {
  const rng = mulberry32(888)
  L.balLabelsArr = ["Cat A", "Cat B", "Cat C", "Cat D", "Cat E", "Cat F"]
  const keys = L.catKeys()
  const base = { cash: { amt: 250 }, epay: { amt: 100, since: "2026-03-01T00:00:00.000Z" } }
  for (let i = 0; i < keys.length; i++) {
    base[keys[i]] = { amt: Math.round(rng() * 500), since: i === 5 ? "corrupt-date" : `2026-0${1 + i}-01T00:00:00.000Z` }
  }
  L.balBase = base
  L.db.sales = []
  for (let i = 0; i < 300; i++) {
    const mon = String(1 + Math.floor(rng() * 9)).padStart(2, "0")
    const day = String(1 + Math.floor(rng() * 28)).padStart(2, "0")
    const rev = Math.round(rng() * 20000) / 100
    const pay = ["cash", "epay", "debt"][i % 3]
    const pp = rng() > 0.6 ? [{ a: Math.round(rev * 40) / 100, m: rng() > 0.5 ? "cash" : "epay", t: `2026-${mon}-${day}T15:00:00.000Z` }] : undefined
    L.db.sales.push({
      id: "s" + i, date: `2026-${mon}-${day}T12:00:00.000Z`,
      name: "X", cust: "", qty: 1, cost: rev / 2, price: rev, rev, prof: rev / 2,
      pay, paid: pay !== "debt", cat: i % keys.length, pp,
    })
  }
  const cur = L.balCurrent()
  for (let i = 0; i < keys.length; i++) {
    const bd = L.balBreakdown(i)
    assert.ok(Math.abs(cur[keys[i]] - bd.total) < 1e-6, `Mismatch on ${keys[i]}: ${cur[keys[i]]} vs ${bd.total}`)
  }
})

test("bn/normSale reject Infinity and booleans; groupSales/countSales tolerate Object.prototype keys", () => {
  assert.equal(L.bn(Infinity), 0)
  assert.equal(L.bn(-Infinity), 0)
  assert.equal(L.bn(true), 0)
  assert.equal(L.bn(false), 0)

  const sale = L.normSale({ id: "constructor", price: 20, qty: 2, rev: "", prof: false, pay: "cash" })
  assert.equal(sale.rev, 40)
  assert.equal(sale.prof, 40)

  const grouped = L.groupSales([
    { id: "constructor", rev: 10, prof: 5 },
    { id: "toString", rev: 20, prof: 8 },
    { id: "hasOwnProperty", grp: "valueOf", rev: 15, prof: 6 },
  ])
  assert.equal(grouped.length, 3)
  assert.equal(L.countSales([{ id: "constructor" }, { id: "toString" }]), 2)
  assert.equal(L.countRawSales([{ id: "constructor" }, { grp: "__proto__" }]), 2)
})

test("prettyDay rejects impossible calendar dates and parseCSV round-trips csvCell with formula neutralization", () => {
  assert.equal(L.prettyDay("2026-02-30"), "2026-02-30")
  assert.equal(L.prettyDay("2026-04-31"), "2026-04-31")
  assert.notEqual(L.prettyDay("2026-02-28"), "2026-02-28")

  // CSV formula neutralization + roundtrip
  const vals = ["=SUM(A1:A2)", "Hello, \"world\"\nline 2", "+1234", "plain"]
  const line = vals.map(v => L.csvCell(v, true)).join(",")
  const parsed = L.parseCSV(line)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0][0], "'=SUM(A1:A2)")
  assert.equal(parsed[0][1], 'Hello, "world"\nline 2')
  assert.equal(parsed[0][2], "'+1234")
  assert.equal(parsed[0][3], "plain")
})

test("normHidden always keeps at least one visible category (commit 80267b3)", () => {
  L.balLabelsArr = ["A", "B", "C", "D"]
  const h = L.normHidden([true, true, true, true])
  assert.equal(h.filter(x => !x).length >= 1, true)
  assert.equal(h[0], false)
})
