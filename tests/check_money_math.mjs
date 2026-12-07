// Static & runtime invariants for sanitized money and numeric math in Ledger-App.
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

const CANONICAL_NUM_FNS = new Set(["cents", "bn", "num", "_optNum"])

function stripLineComment(line) {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === "\\" && (inSingle || inDouble)) { i++; continue }
    if (!inDouble && ch === "'") inSingle = !inSingle
    else if (!inSingle && ch === '"') inDouble = !inDouble
    else if (!inSingle && !inDouble && ch === "/" && line[i + 1] === "/") {
      return line.slice(0, i)
    }
  }
  return line
}

test("static invariant: no raw Number(...) calls outside canonical sanitizers (cents/bn/num/_optNum)", () => {
  const violations = []
  let inBlockComment = false
  for (let i = 0; i < scriptLines.length; i++) {
    let line = scriptLines[i]
    if (inBlockComment) {
      const end = line.indexOf("*/")
      if (end === -1) continue
      line = line.slice(end + 2)
      inBlockComment = false
    }
    line = line.replace(/\/\*[\s\S]*?\*\//g, "")
    const start = line.indexOf("/*")
    if (start !== -1) {
      line = line.slice(0, start)
      inBlockComment = true
    }
    const code = stripLineComment(line)
    const fnMatch = code.match(/^\s*function\s+([A-Za-z_$][\w$]*)\s*\(/)
    if (fnMatch && CANONICAL_NUM_FNS.has(fnMatch[1])) continue
    if (/\bNumber\s*\(/.test(code)) {
      violations.push(`script:${i + 1}: ${code.trim()}`)
    }
  }
  assert.deepEqual(
    violations,
    [],
    "Raw Number(...) bypasses boolean/Infinity sanitization. Use num(v), bn(v), cents(v), or _optNum(v) instead:\n" +
      violations.join("\n")
  )
})

test("static invariant: no duplicate Math.round(...*100)/100 or r2() bypassing cents()", () => {
  const violations = []
  for (let i = 0; i < scriptLines.length; i++) {
    const code = stripLineComment(scriptLines[i])
    if (/^\s*function\s+cents\s*\(/.test(code)) continue
    if (/Math\.round\s*\(.*\*\s*100\s*\)\s*\/\s*100/.test(code)) {
      violations.push(`script:${i + 1} (inline *100/100): ${code.trim()}`)
    }
    if (/\bfunction\s+r2\s*\(/.test(code)) {
      violations.push(`script:${i + 1} (duplicate r2): ${code.trim()}`)
    }
  }
  assert.deepEqual(
    violations,
    [],
    "Inline Math.round(...*100)/100 or r2() duplicates cents() without finite/boolean guards. Use cents(...) instead:\n" +
      violations.join("\n")
  )
})

test("runtime invariant: accounting & normalizers reject Infinity, NaN, and booleans", () => {
  const L = loadLedgerApp()

  // cents itself must reject booleans and non-finite values
  assert.equal(L.cents(true), 0)
  assert.equal(L.cents(false), 0)
  assert.equal(L.cents(Infinity), 0)
  assert.equal(L.cents(-Infinity), 0)
  assert.equal(L.cents(NaN), 0)

  // owedOf and moneyIn must ignore Infinity and booleans
  assert.equal(L.owedOf({ pay: "debt", paid: false, rev: Infinity }), 0)
  assert.equal(L.owedOf({ pay: "debt", paid: false, rev: true }), 0)
  assert.equal(L.moneyIn({ pay: "cash", paid: true, rev: Infinity }, "cash"), 0)
  assert.equal(L.moneyIn({ pay: "cash", paid: true, rev: true }, "cash"), 0)

  // balCurrent and epayWalletCurrent must not become Infinity or wipe wallet to 0
  L.balLabelsArr = ["Cat A", "Cat B"]
  const [k0, k1] = L.catKeys()
  L.balBase = {
    [k0]: { amt: 100, since: "2026-01-01T00:00:00.000Z" },
    [k1]: { amt: 50, since: "2026-01-01T00:00:00.000Z" },
    cash: { amt: 0 },
    epay: { amt: 200, since: "2026-01-01T00:00:00.000Z" },
  }
  L.db.sales = [
    { id: "s1", date: "2026-02-01T12:00:00.000Z", pay: "cash", paid: true, cat: 0, rev: Infinity, cost: true, qty: 1 },
    { id: "s2", date: "2026-02-01T12:00:00.000Z", pay: "cash", paid: true, cat: 1, rev: true, cost: 1, qty: 1 },
    { id: "s3", date: "2026-02-01T12:00:00.000Z", pay: "epay", paid: true, cat: 0, rev: Infinity, cost: 1, qty: 1 },
  ]
  L.db.exp = []
  const cur = L.balCurrent()
  assert.equal(cur[k0], 100)
  assert.equal(cur[k1], 50)
  assert.equal(L.epayWalletCurrent(), 200)
  assert.equal(L.balBreakdown(0).total, 100)

  // sumFlows must stay finite when fed Infinity/boolean sales
  const sf = L.sumFlows(L.inflowList(L.db.sales), -Infinity, Infinity)
  assert.equal(sf.cash.rev, 0)
  assert.equal(sf.epay.rev, 0)
  assert.equal(sf.closedRev, 0)

  // Normalizers must reject boolean/Infinity coercion
  const bal = L.normBal({ d: "2026-02-01", [k0]: true, [k1]: -25, cash: Infinity })
  assert.equal(bal[k0], 0)
  assert.equal(bal[k1], 0)
  assert.equal(bal.cash, 0)

  const item = L.normItem({ name: "Widget", st: { n: true, since: "2026-01-01T00:00:00.000Z" }, low: true })
  assert.equal(item.st, undefined)
  assert.equal(item.low, undefined)

  assert.equal(L.normShrink({ name: "Widget", qty: Infinity }), null)
  assert.equal(L.normShrink({ name: "Widget", qty: true }), null)

  const people = L.normPeople({ Alice: { limit: true }, Bob: { limit: Infinity } })
  assert.deepEqual(Object.keys(people), [])

  const bulk = L.normBulk({ id: "b1", u: "g", st: { g: true, since: "2026-01-01T00:00:00.000Z" }, low: true })
  assert.equal(bulk.st.g, 0)
  assert.equal(bulk.low, undefined)
})
