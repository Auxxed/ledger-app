// Regression tests for accounting, offline service worker, and persistence safety fixes.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadLedgerApp } from "./bench.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const swSource = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8")

test("epayWalletCurrent counts back-dated E-Pay sales (balAt), split E-Pay (bt), and back-dated E-Pay expenses (bt)", () => {
  const L = loadLedgerApp()
  const bootTime = "2026-06-10T10:00:00.000Z"
  const yesterday = "2026-06-09T12:00:00.000Z"
  const afterBoot = "2026-06-10T10:05:00.000Z"

  L.balBase = {
    a: { amt: 0, since: bootTime },
    b: { amt: 0, since: bootTime },
    c: { amt: 0, since: bootTime },
    catD: { amt: 0, since: bootTime },
    cash: { amt: 0 },
    epay: { amt: 50, since: bootTime },
  }
  L.db.sales = [
    // Back-dated E-Pay sale logged after boot
    L.normSale({ id: "e1", date: yesterday, balAt: afterBoot, name: "Plate", qty: 1, cost: 5, price: 20, pay: "epay", paid: true, cat: 0 }),
    // Back-dated split debt with E-Pay partial payment logged after boot
    L.normSale({
      id: "e2", date: yesterday, name: "Drink", qty: 1, cost: 1, price: 30, pay: "debt", paid: false, cat: 0,
      pp: [{ a: 10, m: "epay", t: yesterday, bt: afterBoot }],
    }),
  ]
  L.db.exp = [
    // Back-dated E-Pay expense deducted from wallet after boot
    { id: "x1", date: yesterday, bt: afterBoot, amt: 15, what: "Supplies", m: "epay", bal: true },
  ]
  // 50 starting + 20 E-Pay sale + 10 split E-Pay - 15 E-Pay expense = 65
  assert.equal(L.epayWalletCurrent(), 65)
})

test("service worker uses stale-while-revalidate and refuses to cache captive-portal HTML", async () => {
  const listeners = Object.create(null)
  const cacheMap = new Map()
  const mockCache = {
    async addAll(assets) {
      for (const a of assets) {
        cacheMap.set(a, new Response("<title>Ledger</title><h1 id=\"hdr-title\">Ledger</h1>", {
          status: 200, headers: { "content-type": "text/html" },
        }))
      }
    },
    async match(req) {
      const key = typeof req === "string" ? req : new URL(req.url).pathname.endsWith("/") ? "./" : "./index.html"
      const hit = cacheMap.get(key)
      return hit ? hit.clone() : null
    },
    async put(req, res) {
      const key = typeof req === "string" ? req : new URL(req.url).pathname.endsWith("/") ? "./" : "./index.html"
      cacheMap.set(key, res)
    },
  }

  let fetchImpl = async () => new Response("<html><title>Venue Wi-Fi Login</title></html>", {
    status: 200, headers: { "content-type": "text/html" },
  })
  // Simulate basic same-origin Response (Node's Response.type defaults to "default")
  const makeBasicRes = (body, ct = "text/html") => {
    const r = new Response(body, { status: 200, headers: { "content-type": ct } })
    Object.defineProperty(r, "type", { value: "basic" })
    return r
  }

  const sandboxSelf = {
    location: { origin: "https://example.com" },
    addEventListener(type, fn) { listeners[type] = fn },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  }
  const fn = new Function("self", "caches", "fetch", "Response", "AbortController", "URL", "setTimeout", "clearTimeout", swSource)
  fn(
    sandboxSelf,
    { open: async () => mockCache, keys: async () => [], delete: async () => true },
    (req, opts) => fetchImpl(req, opts),
    Response,
    AbortController,
    URL,
    setTimeout,
    clearTimeout
  )

  // Install seeds cache
  let installP
  listeners.install({ waitUntil: (p) => { installP = p } })
  await installP

  // Now simulate captive portal returning HTTP 200 Wi-Fi login page
  fetchImpl = async () => makeBasicRes("<html><title>Starbucks Wi-Fi</title><body>Sign in</body></html>")
  let respP, bgP
  listeners.fetch({
    request: { method: "GET", mode: "navigate", url: "https://example.com/" },
    respondWith: (p) => { respP = p },
    waitUntil: (p) => { bgP = p },
  })
  const served = await respP
  await bgP
  assert.match(await served.text(), /<title>Ledger<\/title>/, "must immediately serve cached Ledger app")
  const cachedAfter = await cacheMap.get("./").clone().text()
  assert.match(cachedAfter, /<title>Ledger<\/title>/, "captive portal 200 HTML must NEVER overwrite cached index.html")
  assert.doesNotMatch(cachedAfter, /Starbucks Wi-Fi/)

  // Valid updated Ledger HTML SHOULD refresh cache in background
  fetchImpl = async () => makeBasicRes("<!doctype html><title>Ledger</title><h1 id=\"hdr-title\">Ledger UPDATED</h1>")
  listeners.fetch({
    request: { method: "GET", mode: "navigate", url: "https://example.com/" },
    respondWith: (p) => { respP = p },
    waitUntil: (p) => { bgP = p },
  })
  await respP
  await bgP
  const cachedUpdated = await cacheMap.get("./").clone().text()
  assert.match(cachedUpdated, /Ledger UPDATED/, "valid Ledger HTML should update the cache")
})
