// Static & runtime invariants against Object.prototype key collisions in lookup maps.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadLedgerApp } from "./bench.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
const scriptLines = scripts[scripts.length - 1][1].split("\n")

const LOOKUP_MAP_DECL_RE =
  /\b(?:var\s+)?(by|cnt|hit|seen|stats|itemsBy|custBy|byIt|grouped|existingKeys|kept|prevById|map|custShowAll)\s*=\s*\{\s*\}/

test("static invariant: lookup maps use nullMap() / Object.create(null), never plain {}", () => {
  const violations = []
  for (let i = 0; i < scriptLines.length; i++) {
    const line = scriptLines[i]
    if (LOOKUP_MAP_DECL_RE.test(line) || /\bkeys\s*:\s*\{\s*\}/.test(line)) {
      violations.push(`script:${i + 1}: ${line.trim()}`)
    }
  }
  assert.deepEqual(
    violations,
    [],
    "Plain {} lookup maps collide with Object.prototype keys (constructor, toString, __proto__). Use nullMap() instead:\n" +
      violations.join("\n")
  )
})

test("runtime invariant: customers, sumFlows, quickPickOrder, stockMap, bulkMap, and normPeople tolerate Object.prototype keys", () => {
  const L = loadLedgerApp()
  const protoKeys = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]
  const yesterday = new Date(Date.now() - 2 * 86400000).toISOString()

  L.db.sales = protoKeys.map((k, i) => ({
    id: k,
    date: yesterday,
    name: k,
    cust: k,
    qty: 1,
    cost: 5,
    price: 10,
    rev: 10,
    prof: 5,
    pay: "cash",
    paid: true,
    cat: 0,
    bk: k,
    w: 1,
  }))
  L.db.items = protoKeys.map((k, i) => ({
    id: "i" + i,
    name: k,
    cost: 5,
    price: 10,
    cat: 0,
    st: { n: 10, since: new Date(Date.now() - 5 * 86400000).toISOString() },
  }))
  L.db.bulk = protoKeys.map((k) => ({
    id: k,
    name: k,
    u: "g",
    cost: 10,
    cat: 0,
    sizes: [{ l: "1 g", g: 1 }],
    st: { g: 10, since: new Date(Date.now() - 5 * 86400000).toISOString() },
  }))

  // 1. customers() must not throw on "constructor" / "toString" / "__proto__"
  const cl = L.customers()
  assert.equal(cl.order.length, protoKeys.length)
  for (const k of protoKeys) {
    assert.equal(cl.by[k.toLowerCase()].rows.length, 1)
  }

  // 2. sumFlows() must count every sale, not skip "constructor" / "toString"
  const sf = L.sumFlows(L.inflowList(L.db.sales), -Infinity, Infinity)
  assert.equal(sf.cash.n, protoKeys.length)
  assert.equal(sf.cash.rev, 50)

  // 3. quickPickOrder() must return all items without string-concatenating Function.prototype
  const ordered = L.quickPickOrder()
  assert.equal(ordered.length, protoKeys.length)

  // 4. stockMap() / stockLeft() must subtract 1 from each tracked item including "constructor"
  const sm = L.stockMap()
  assert.equal(Object.getPrototypeOf(sm), null)
  for (const it of L.db.items) {
    assert.equal(L.stockLeft(it, sm), 9)
  }

  // 5. bulkMap() must use null prototype and track all supplies
  const bm = L.bulkMap()
  assert.equal(Object.getPrototypeOf(bm), null)
  for (const b of L.db.bulk) {
    assert.equal(bm[b.id].sold, 1)
  }

  // 6. normPeople() must return a null-prototype map preserving prototype-named customers
  const rawPeople = Object.create(null)
  rawPeople.constructor = { note: "VIP", limit: 100 }
  rawPeople.toString = { note: "Net 7", limit: 50 }
  const np = L.normPeople(rawPeople)
  assert.equal(Object.getPrototypeOf(np), null)
  assert.equal(np.constructor.limit, 100)
  assert.equal(np.tostring.limit, 50)
})
