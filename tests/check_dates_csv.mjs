// Static & runtime invariants for calendar date validation and Balance CSV import.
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

test("static invariant: no bare /^\\d{4}-\\d{2}-\\d{2}$/ regexes outside isValidYMD", () => {
  const violations = []
  let insideIsValidYMD = false
  for (let i = 0; i < scriptLines.length; i++) {
    const line = scriptLines[i]
    if (/^\s*function\s+isValidYMD\s*\(/.test(line)) insideIsValidYMD = true
    if (!insideIsValidYMD && /\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\//.test(line)) {
      violations.push(`script:${i + 1}: ${line.trim()}`)
    }
    if (insideIsValidYMD && /^\s*\}/.test(line)) insideIsValidYMD = false
  }
  assert.deepEqual(
    violations,
    [],
    "Bare /^\\d{4}-\\d{2}-\\d{2}$/ accepts impossible calendar dates like 2026-02-30. Use isValidYMD(ymd) instead:\n" +
      violations.join("\n")
  )
})

test("runtime invariant: isValidYMD and unCsvCell handle edge cases cleanly", () => {
  const L = loadLedgerApp()
  assert.equal(L.isValidYMD("2024-02-29"), true)
  assert.equal(L.isValidYMD("2026-02-28"), true)
  assert.equal(L.isValidYMD("2026-02-29"), false)
  assert.equal(L.isValidYMD("2026-02-30"), false)
  assert.equal(L.isValidYMD("2026-04-31"), false)
  assert.equal(L.isValidYMD("2026-13-01"), false)
  assert.equal(L.isValidYMD("2026-00-10"), false)
  assert.equal(L.isValidYMD(""), false)
  assert.equal(L.isValidYMD(null), false)

  for (const s of ["=SUM(A1)", "+123", "-45", "@cmd", "\ttab", "\rcr", "plain", "'quoted"]) {
    const parsed = L.parseCSV(L.csvCell(s, true))[0][0]
    assert.equal(L.unCsvCell(parsed), s, `Failed CSV round-trip for ${JSON.stringify(s)}`)
  }
})

test("runtime invariant: doBalImport rejects impossible calendar dates, avoids mutating categories on empty/invalid CSV, rounds cents, and round-trips formula triggers", () => {
  const L = loadLedgerApp()
  L.balLabelsArr = ["Cat A", "Cat B", "Cat C", "Cat D"]
  L.balData = []
  L.balBase = null

  // 1. Impossible calendar dates + extra category column must NOT import rows or mutate categories
  const badCsv = [
    "Date,Cat A,Cat B,Cat C,Cat D,Cat E,Profit,Inventory,Total,Notes",
    "2026-02-30,10,20,30,40,50,5,150,155,bad feb",
    "2026-13-45,10,20,30,40,50,5,150,155,bad month",
  ].join("\n")
  L.doBalImport(badCsv)
  assert.equal(L.balData.length, 0, "Impossible calendar dates must not be imported")
  assert.equal(L.balLabelsArr.length, 4, "Invalid CSV with 0 accepted rows must not expand categories")

  // 2. Valid CSV with sub-cent values and tab/CR formula-neutralized note round-trips cleanly
  const tabNote = "\tleading tab"
  const eqNote = "=SUM(A1:A2)"
  const goodCsv = [
    "Date,Cat A,Cat B,Cat C,Cat D,Profit,Inventory,Total,Notes",
    `2026-02-28,12.349,0,0,0,5.555,12.35,17.90,${L.csvCell(tabNote, true)}`,
    `2024-02-29,1,2,3,4,5,10,15,${L.csvCell(eqNote, true)}`,
  ].join("\n")
  L.doBalImport(goodCsv)
  assert.equal(L.balData.length, 2)
  const [k0] = L.catKeys()
  const feb28 = L.balData.find((e) => e.d === "2026-02-28")
  const leap = L.balData.find((e) => e.d === "2024-02-29")
  assert.ok(feb28, "Valid date 2026-02-28 should be imported")
  assert.ok(leap, "Valid leap day 2024-02-29 should be imported")
  assert.equal(feb28[k0], 12.35, "Imported category amounts must be rounded to cents")
  assert.equal(feb28.cash, 5.56, "Imported profit must be rounded to cents")
  assert.equal(feb28.n, tabNote, "Tab-prefixed csvCell must round-trip cleanly")
  assert.equal(leap.n, eqNote, "Formula-prefixed csvCell must round-trip cleanly")
})
