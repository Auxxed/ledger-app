// Headless Chrome for the browser tests: real taps and typing at phone size.
// No npm packages. Needs Node 22+ and Chrome or Chromium (set CHROME to pick one).
import { after, before } from "node:test"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const TYPES = { ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".js": "text/javascript" }
export const sleep = ms => new Promise(r => setTimeout(r, ms))

let server, base, chrome, profile, socket, nextId = 0
const waiting = new Map(), problems = new Map()

function findChrome() {
  const names = [process.env.CHROME, "google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].filter(Boolean)
  const found = names.find(n => spawnSync(n, ["--version"], { stdio: "ignore" }).status === 0)
  if (!found) throw new Error("No Chrome or Chromium found. Set CHROME to its path.")
  return found
}

function send(method, params = {}, sessionId) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, method })
    socket.send(JSON.stringify({ id, method, params, sessionId }))
  })
}

before(async () => {
  server = http.createServer((req, res) => {
    const name = new URL(req.url, "http://x").pathname.replace(/^\/$/, "/index.html")
    const file = path.join(ROOT, path.normalize(name))
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404).end(); return }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }).end(fs.readFileSync(file))
  })
  await new Promise(r => server.listen(0, "127.0.0.1", r))
  base = `http://127.0.0.1:${server.address().port}/`
  profile = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-test-"))
  chrome = spawn(findChrome(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", ...(process.env.CI ? ["--no-sandbox"] : []), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })
  const url = await new Promise((resolve, reject) => {
    let text = ""
    chrome.stderr.on("data", d => { text += d; const m = /DevTools listening on (\S+)/.exec(text); if (m) resolve(m[1]) })
    chrome.on("exit", () => reject(new Error("Chrome did not start:\n" + text)))
  })
  socket = new WebSocket(url)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  socket.onmessage = m => {
    const d = JSON.parse(m.data), w = waiting.get(d.id)
    if (w) { waiting.delete(d.id); d.error ? w.reject(new Error(w.method + ": " + d.error.message)) : w.resolve(d.result) }
    else if (d.method === "Runtime.exceptionThrown") problems.get(d.sessionId)?.push(d.params.exceptionDetails.exception?.description || "error")
  }
})

after(async () => {
  if (chrome && chrome.exitCode === null) {
    const gone = new Promise(r => chrome.once("exit", r))
    // Ask Chrome to close itself and its helpers; stop it if it doesn't.
    if (socket?.readyState === WebSocket.OPEN) send("Browser.close").catch(() => {})
    else chrome.kill()
    const stop = setTimeout(() => chrome.kill("SIGKILL"), 5000)
    await gone; clearTimeout(stop)
  }
  socket?.close()
  server?.close(); server?.closeAllConnections()
  // Helpers can still be writing here for a moment after Chrome has gone.
  for (let i = 0; profile; i++) {
    try { fs.rmSync(profile, { recursive: true, force: true }); break }
    catch (e) { if (i === 50) { console.error("Left behind: " + profile + " (" + e.code + ")"); break } }
    await sleep(100)
  }
})

// A fresh phone: its own empty storage. store = localStorage to start with.
// Ends by failing if the page threw an error.
export async function phone({ store = {}, init = "" } = {}, run) {
  const { browserContextId } = await send("Target.createBrowserContext")
  try {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId })
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true })
    problems.set(sessionId, [])
    const cdp = (m, p) => send(m, p, sessionId)
    await Promise.all([cdp("Page.enable"), cdp("Runtime.enable"),
      cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }),
      cdp("Emulation.setTouchEmulationEnabled", { enabled: true })])
    // Smooth scrolling is instant here. On a busy computer it can start late, so a tap aimed at a
    // still page lands on whatever has scrolled under it.
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source:
      `{const now=o=>o&&typeof o==="object"?{...o,behavior:"instant"}:o,into=Element.prototype.scrollIntoView,to=window.scrollTo;
        Element.prototype.scrollIntoView=function(o){return into.call(this,now(o))};window.scrollTo=(o,...a)=>to.call(window,now(o),...a)}` })
    // Seed storage once, before the app's own code first runs.
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source:
      `if(location.protocol==="http:"&&!sessionStorage.seeded){sessionStorage.seeded=1;const s=${JSON.stringify(store)};for(const k in s)localStorage.setItem(k,s[k])}${init}` })
    const p = {
      taps: 0,
      async ev(expression) {
        const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
        if (r.exceptionDetails) throw new Error(expression.slice(0, 120) + " → " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
        return r.result.value
      },
      async until(expression, what = expression) {
        for (let i = 0; i < 200; i++) { if (await p.ev(expression).catch(() => false)) return; await sleep(25) }
        throw new Error("Timed out waiting for " + what)
      },
      async open() {
        await cdp("Page.navigate", { url: base })
        await p.until(`location.href===${JSON.stringify(base)}&&document.readyState==="complete"&&typeof render==="function"&&!!document.querySelector("#v").children.length`, "the app to open")
      },
      // Where something is, and whether a finger can really reach it (on screen and not covered).
      box: sel => p.ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.getClientRects().length);if(!e)return null;
        const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);
        return {x,y,w:r.width,h:r.height,reachable:!!h&&(h===e||e.contains(h))}})()`),
      async tap(sel) {
        // Wait until it has kept still for a moment, e.g. while the page is still scrolling to it.
        // Two looks in a row aren't enough: on a slow computer a scroll can pause between frames.
        let b = await p.box(sel)
        for (let still = Date.now(), end = still + 5000; b && Date.now() - still < 150 && Date.now() < end;) {
          const was = b
          await sleep(16); b = await p.box(sel)
          if (b && (was.x !== b.x || was.y !== b.y)) still = Date.now()
        }
        if (!b) throw new Error("Not on the page: " + sel)
        if (!b.reachable) {
          await p.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.getClientRects().length).scrollIntoView({block:"center",behavior:"instant"})`)
          b = await p.box(sel)
          if (!b.reachable) throw new Error("Covered: " + sel)
        }
        p.taps++
        // The click comes a moment after the finger lifts, and later still on a busy computer: wait for it.
        await p.ev(`window.__clicked=0;window.addEventListener("click",()=>{window.__clicked=1},{capture:true,once:true})`)
        await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x, y: b.y }] })
        await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
        await p.until("window.__clicked===1", "the tap on " + sel)
        await sleep(30)
      },
      async type(sel, text) {
        await p.tap(sel)
        await p.ev("document.activeElement.select?.()")
        await cdp("Input.insertText", { text })
        await sleep(20)
      },
      text: sel => p.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText||""`),
    }
    await p.open()
    await run(p)
    const errs = problems.get(sessionId)
    if (errs.length) throw new Error("The page had errors:\n" + errs.join("\n"))
  } finally { await send("Target.disposeBrowserContext", { browserContextId }) }
}
