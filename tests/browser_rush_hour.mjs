// New sale and Close shift, used the way you would with a line of customers: real taps at phone size.
import { describe, test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { phone } from "./browser.mjs"

const read = f => fs.readFileSync(new URL("./fixtures/" + f, import.meta.url), "utf8")
const old = JSON.parse(read("book-1.9.2.json")), NUMBERS = read("numbers.js")
// The same book without the half-typed sale
const { ledger_draft_v1: draft, ...book } = old.store
const store = { ...book, ledger_recap_enabled_v1: "0", ledger_seen_version_v1: "1.14.0" }
const item = name => `[data-preset="${JSON.parse(book["ledger.v2"]).items.find(i => i.name === name).id}"]`
const last = (p, n = 1) => p.ev(`db.sales.slice(0,${n}).map(s=>[s.name,s.qty,s.rev,s.pay])`)

describe("rush hour", { concurrency: 4 }, () => {
  test("a book and a backup from 1.9.2 open with every number unchanged", async () => {
    assert.equal(old.madeWith, "1.9.2")
    await phone({ store: old.store }, async p => {
      assert.deepEqual(JSON.parse(await p.ev(NUMBERS)), old.numbers)
      assert.deepEqual(await p.ev(`JSON.parse(localStorage.getItem("ledger.v2"))`), JSON.parse(book["ledger.v2"]), "the saved book itself is untouched")
      assert.deepEqual(await p.ev(`[f.items[0].name,f.items[0].price,f.note]`), ["Hot sauce", "5.25", "left open"], "a half-typed sale survives the update")
    })
    await phone({}, async p => {
      await p.ev(`tab="backup";prepareRestore(${JSON.stringify(old.backup)})`)
      await p.tap("#bk-restore-go")
      assert.deepEqual(JSON.parse(await p.ev(NUMBERS)), old.numbers)
    })
  })

  test("every Quick pick item is on screen, and buttons don't move when tapped", () => phone({ store }, async p => {
    const ids = await p.ev(`[...document.querySelectorAll("[data-preset]")].map(b=>b.dataset.preset)`)
    assert.equal(ids.length, 8)
    const where = () => p.ev(`[...document.querySelectorAll("[data-preset]")].map(b=>{const r=b.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round)})`)
    const before = await where()
    for (const id of ids) assert.ok((await p.box(`[data-preset="${id}"]`)).reachable, id + " needs scrolling")
    for (const b of before) assert.ok(b[0] >= 0 && b[0] + b[2] <= 390 && b[3] >= 44, "too small or off the side: " + b)
    for (const id of ids) await p.tap(`[data-preset="${id}"]`)
    assert.deepEqual(await where(), before)
  }))

  test("a long menu shows the best sellers first, with a button for the rest", () => phone({ store }, async p => {
    await p.ev(`for(let i=0;i<20;i++)db.items.push({id:"x"+i,name:"Extra "+i,cost:1,price:2,cat:0});render()`)
    assert.equal(await p.ev(`document.querySelectorAll("[data-preset]").length`), 12)
    await p.tap("#qp-more")
    assert.equal(await p.ev(`document.querySelectorAll("[data-preset]").length`), 28)
  }))

  test("three items take four taps; tapping one again adds another", () => phone({ store }, async p => {
    for (const n of ["Rib plate", "Lemonade", "Chips"]) await p.tap(item(n))
    await p.tap("#go")
    assert.equal(p.taps, 4)
    assert.deepEqual((await last(p, 3)).sort(), [["Chips", 1, 2, "cash"], ["Lemonade", 1, 4, "cash"], ["Rib plate", 1, 18, "cash"]])
    assert.equal(await p.ev(`new Set(db.sales.slice(0,3).map(s=>s.grp)).size`), 1, "saved as one sale")

    await p.tap(item("Bottled water")); await p.tap(item("Bottled water"))
    assert.equal(await p.text(".qp-n"), "2")
    assert.equal(await p.ev(`f.items.length`), 1)
    await p.tap("[data-line-inc]"); await p.tap("[data-line-dec]"); await p.tap("#go")
    assert.deepEqual(await last(p), [["Bottled water", 2, 4, "cash"]])
  }))

  test("a changed price gets its own line, and a mis-tap can be taken off and put back", () => phone({ store }, async p => {
    await p.tap(item("Rib plate"))
    await p.tap("[data-line]"); await p.type("#i-price", "15")
    await p.tap(item("Rib plate"))
    assert.deepEqual(await p.ev(`f.items.map(x=>[x.name,x.qty,x.price])`), [["Rib plate", "1", "15"], ["Rib plate", "1", "18"]])
    await p.tap('[data-line-dec="1"]'); await p.tap('[data-line-dec="0"]')
    assert.equal(await p.text("#o-rev"), "$0.00")
    await p.tap("#undoBtn")
    assert.deepEqual(await p.ev(`f.items.map(x=>[x.name,x.price])`), [["Rib plate", "15"]])
  }))

  test("each item's price can be changed right on its line, for this sale only", () => phone({ store }, async p => {
    for (const n of ["Rib plate", "Lemonade", "Lemonade", "Chips"]) await p.tap(item(n))
    const menu = await p.ev("JSON.stringify(db.items)")
    const b = await p.box('[data-line-price="1"]')
    assert.ok(b.w >= 58 && b.h >= 40, "big enough to tap: " + JSON.stringify(b))
    await p.type('[data-line-price="0"]', "15.50"); await p.type('[data-line-price="1"]', "3")
    assert.equal(await p.text("#o-rev"), "$23.50")
    assert.deepEqual(await p.ev(`[...document.querySelectorAll(".line-amt")].map(e=>e.innerText)`), ["$15.50", "$6.00", "$2.00"])
    await p.tap('[data-line-inc="1"]')
    assert.equal(await p.ev(`document.querySelector('[data-line-price="1"]').value`), "3.00", "kept when the quantity changes")
    await p.tap("#go")
    assert.deepEqual((await last(p, 3)).sort(), [["Chips", 1, 2, "cash"], ["Lemonade", 3, 9, "cash"], ["Rib plate", 1, 15.5, "cash"]])
    assert.equal(await p.ev("JSON.stringify(db.items)"), menu, "Quick pick prices don't change")

    // The same boxes when editing that sale later
    await p.ev("startEdit(saleKey(db.sales[0]))")
    const i = await p.ev(`+document.querySelector("[data-line-price]").dataset.linePrice`), id = await p.ev(`f.items[${i}].id`)
    await p.type(`[data-line-price="${i}"]`, "1"); await p.tap("#go")
    assert.equal(await p.ev(`db.sales.find(s=>s.id===${JSON.stringify(id)}).price`), 1)
  }))

  test("an emptied price box isn't recorded as free", () => phone({ store }, async p => {
    const n = await p.ev("db.sales.length")
    await p.tap(item("Chips")); await p.type("[data-line-price]", "")
    await p.ev(`(()=>{const e=document.querySelector("[data-line-price]");e.value="";e.dispatchEvent(new Event("input"))})()`)
    await p.tap("#go")
    assert.equal(await p.ev("db.sales.length"), n)
    assert.ok(await p.box("#i-price"), "the item opens so the price can be typed in")
  }))

  test("typing an item in still works, and bulk sizes come off the supply", () => phone({ store }, async p => {
    await p.tap("#add-line")
    assert.equal(await p.ev("document.activeElement.id"), "i-name")
    await p.type("#i-name", "Gift card"); await p.type("#i-price", "25"); await p.type("#i-cost", "25")
    await p.tap(item("Chips")); await p.tap("#go")
    assert.deepEqual((await last(p, 2)).sort(), [["Chips", 1, 2, "cash"], ["Gift card", 1, 25, "cash"]])
    const was = await p.ev("bulkLeft(db.bulk[0])")
    await p.tap('[data-bz="0"]'); await p.tap('[data-bz="0"]'); await p.tap("#go")
    assert.equal(await p.ev("bulkLeft(db.bulk[0])"), was - 56)
  }))

  test("the next sale is always Cash", () => phone({ store }, async p => {
    for (const pay of ["epay", "split", "debt"]) {
      await p.tap(item("Rib plate")); await p.tap(`[data-pay=${pay}]`)
      if (pay === "split") { await p.type("#i-sc", "10"); await p.tap("#split-fill") }
      if (pay === "debt") await p.tap("[data-custpick]")
      await p.tap("#go")
      assert.equal(await p.ev("f.pay"), "cash", "after " + pay)
    }
    await p.tap(item("Chicken plate")); await p.tap("#go")
    assert.deepEqual(await last(p), [["Chicken plate", 1, 13, "cash"]])
  }))

  test("change to give back stays up after recording and covers nothing", () => phone({ store }, async p => {
    await p.tap(item("Rib plate"))
    assert.ok((await p.box('[data-tend="20.00"]')).reachable, "the $20 button is on screen")
    await p.tap('[data-tend="20.00"]')
    assert.match(await p.text("#tend-out"), /\$2\.00/)
    await p.tap("#go")
    assert.equal(await p.text("#undoBig"), "Give back $2.00")
    // Straight on to the next customer, with the bar still showing
    await p.tap(item("Chicken plate"))
    assert.equal(await p.text("#undoBig"), "Give back $2.00")
    for (const s of [item("Cookie"), "[data-pay=epay]", "[data-pay=split]", '[data-tend="20.00"]', "#go", "#undoBtn"])
      assert.ok((await p.box(s)).reachable, s + " is covered")
    await p.tap("#go")
    assert.equal(await p.text("#undoBig"), "", "no change on an exact sale")
    await p.tap("#undoBtn")
    assert.deepEqual(await p.ev("f.items.map(x=>x.name)"), ["Chicken plate"], "Undo puts the sale back in the form")
  }))

  test("buttons used in a rush are big enough for a thumb", () => phone({ store }, async p => {
    await p.tap(item("Rib plate")); await p.tap('[data-tend="20.00"]')
    const small = `[...document.querySelectorAll("[data-tend],[data-line-dec],[data-line-inc],#go,#undoBtn,[data-preset]")].filter(b=>b.getClientRects().length).map(b=>[b.id||b.innerText,b.offsetWidth,b.offsetHeight]).filter(b=>b[1]<40||b[2]<44)`
    assert.deepEqual(await p.ev(small), [])
    await p.tap("#go")
    assert.deepEqual(await p.ev(small), [])
  }))

  test("Hide profit covers New sale", () => phone({ store: { ...store, ledger_hide_profit_v1: "1" } }, async p => {
    await p.tap(item("Rib plate"))
    assert.doesNotMatch(await p.text("body"), /profit/i)
    await p.tap("[data-line]")
    assert.equal(await p.ev(`getComputedStyle(document.querySelector("#i-cost")).webkitTextSecurity`), "disc")
    await p.type("#i-price", "17")
    assert.doesNotMatch(await p.text("body"), /profit/i)
    await p.tap("#go")
    assert.doesNotMatch(await p.text("body"), /profit/i)
    assert.deepEqual(await p.ev("[db.sales[0].cost,db.sales[0].prof]"), [8, 9], "it's still worked out and saved")
  }))

  test("Close shift: a drawer $5 short, with no guessing which stack", () => phone({ store }, async p => {
    const was = await p.ev("balDisplay()"), total = await p.ev("totalOf(balDisplay())"), reup = await p.ev("balBreakdown(2)")
    await p.tap("nav [data-t=balance]"); await p.tap("#bal-shift-close"); await p.tap("[data-sc-mode=drawer]")
    await p.tap("#sc-save")
    assert.ok(await p.box("#sd-in"), "an empty count isn't saved")
    await p.type("#sd-in", (total - 5).toFixed(2))
    assert.match(await p.text("#sd-diff"), /\$5\.00 short/)
    await p.tap("#sc-save")
    assert.deepEqual(await p.ev("balDisplay()"), { ...was, cash: was.cash - 5 }, "it comes out of Profit")
    assert.deepEqual(await p.ev("balBreakdown(2)"), reup, "Reup still knows what was cost and what was profit")
    assert.match(await p.ev("balLatestEntry(true).n"), /\$5\.00 short.*whole drawer.*from Profit/)
    await p.tap("#undoBtn")
    assert.deepEqual(await p.ev("balDisplay()"), was)
    await p.tap("#bal-shift-close")
    assert.ok(await p.box("#sd-in"), "it remembers how you count")
    await p.tap("[data-sc-mode=cat]")
    assert.ok(await p.box('[data-sc-in="c"]'), "counting by category is still there")
  }))

  test("a drawer difference always lands on the exact cent", () => phone({ store }, async p => {
    const bad = await p.ev(`(()=>{let seed=7;const rnd=n=>{seed=(seed*16807)%2147483647;return seed%n},bad=[];
      for(let i=0;i<4000;i++){const s={a:rnd(9e4)/100,b:rnd(3)?rnd(9e4)/100:0,c:rnd(9e4)/100,cash:rnd(3)?rnd(5e4)/100:0};
        const exp=cents(s.a+s.b+s.c+s.cash),n=rnd(4)?rnd(3e5)/100:cents(exp-0.01*rnd(500));if(n<0)continue;
        const o=drawerAdjust(s,n,["a","b","c","cash"][rnd(4)]),v=Object.values(o);
        if(cents(v.reduce((x,y)=>x+y,0))!==n||v.some(x=>x<0||x!==cents(x)))bad.push([s,n,o]);}
      return bad.slice(0,3)})()`)
    assert.deepEqual(bad, [])
  }))

  test("one 8 PM timer, however many items are added", () => phone({ store,
    init: `window.minuteTimers=0;{const real=window.setInterval;window.setInterval=(f,ms,...a)=>{if(ms===60000)minuteTimers++;return real(f,ms,...a)}}` }, async p => {
    assert.equal(await p.ev("minuteTimers"), 1)
    for (const n of ["Rib plate", "Lemonade", "Chips"]) await p.tap(item(n))
    await p.tap("#add-line")
    assert.equal(await p.ev("minuteTimers"), 1)
    // At 8 PM it turns up on its own, but not in the middle of a sale
    await p.ev(`localStorage.setItem("ledger_recap_enabled_v1","1");window.isAfter8PM=()=>true;document.activeElement.blur();recapTick()`)
    assert.equal(await p.box("#daily-recap-card"), null)
    await p.ev(`resetForm();render();document.querySelector("#daily-recap-card")?.remove();recapTick()`)
    assert.ok(await p.box("#daily-recap-card"))
    await p.tap("#recap-shift-close")
    assert.ok(await p.box("#sc-save"))
  }))

  test("editing an old sale still works, including adding an item to it", () => phone({ store }, async p => {
    const key = await p.ev(`saleKey(db.sales.find(s=>s.pay==="cash"&&!s.grp&&!s.bk))`), n = await p.ev("db.sales.length")
    await p.ev(`startEdit(${JSON.stringify(key)})`)
    assert.equal(await p.box("[data-preset]"), null, "Quick pick can't overwrite a saved item")
    await p.tap("#add-line"); await p.tap(item("Hot sauce")); await p.tap("#go")
    assert.equal(await p.ev("db.sales.length"), n + 1)
    assert.equal(await p.ev(`saleLines(${JSON.stringify(key)}).length`), 2)
    await p.tap("#undoBtn")
    assert.equal(await p.ev("db.sales.length"), n)
  }))

  test("People: unpaid tabs first, then by the picked order", () => phone({ store }, async p => {
    // Big spent the most in one sale, Reg bought most often, Tab owes $1. Cart is one sale of three items.
    await p.ev(`(()=>{let i=0;const add=(cust,price,pay,grp)=>db.sales.push(normSale({id:"o"+i,date:new Date(2026,0,1,9,i++).toISOString(),name:"X",qty:1,cost:0,price,pay,cust,grp}));
      db.sales=[];add("Big",500,"cash");for(let k=0;k<3;k++)add("Reg",2,"cash");add("Tab",1,"debt");add("Tab2",90,"debt");add("Tab",1,"cash");
      for(let k=0;k<3;k++)add("Cart",5,"cash","g1")})()`)
    await p.tap("nav [data-t=owed]")
    const names = () => p.ev(`[...document.querySelectorAll("#people-list [data-cust]")].map(e=>e.dataset.cust)`)
    assert.deepEqual(await names(), ["tab", "tab2", "reg", "big", "cart"])
    await p.ev(`db.sales.forEach(s=>{if(s.pay==="debt")settleSale(s,"cash")});render()`)
    assert.deepEqual(await names(), ["reg", "tab", "big", "tab2", "cart"], "paying up drops them back into the regular order")
    // The other orders keep unpaid tabs on top too, and the choice is remembered
    await p.ev(`db.sales.push(normSale({id:"d",date:new Date(2025,0,1).toISOString(),name:"X",qty:1,cost:0,price:1,pay:"debt",cust:"Late"}));render()`)
    await p.tap("[data-psort=last]")
    assert.deepEqual(await names(), ["late", "cart", "tab", "tab2", "reg", "big"])
    await p.tap("[data-psort=profit]")
    assert.deepEqual(await names(), ["late", "big", "tab2", "cart", "reg", "tab"])
    assert.equal(await p.ev(`localStorage.getItem("ledger_people_sort_v1")`), "profit")
    await p.tap("#people-hide-profit")
    assert.equal(await p.box("[data-psort=profit]"), null, "the order can't give away hidden profit")
    assert.deepEqual(await names(), ["late", "reg", "tab", "big", "tab2", "cart"])
  }))

  test("a percent discount follows the items, and is saved to the exact cent", () => phone({ store }, async p => {
    await p.tap(item("Rib plate")); await p.tap("#md-toggle"); await p.tap('[data-disc-unit="%"]')
    assert.equal(await p.ev("document.activeElement.id"), "i-disc")
    await p.type("#i-disc", "15")
    assert.equal(await p.text("#o-rev"), "$15.30")
    await p.tap(item("Lemonade"))
    assert.equal(await p.text("#o-rev"), "$18.70", "15% of the bigger order")
    await p.tap("#go")
    assert.equal(await p.ev("cents(db.sales[0].rev+db.sales[1].rev)"), 18.7)
    assert.equal(await p.ev("cents(db.sales[0].off+db.sales[1].off)"), 3.3)
    await p.tap("#undoBtn")
    assert.equal(await p.text("#o-rev"), "$18.70", "Undo keeps it a percentage")
    const n = await p.ev("db.sales.length")
    await p.ev(`f.disc="101";render()`); await p.tap("#go")
    assert.equal(await p.ev("db.sales.length"), n, "more than 100% isn't recorded")
    await p.ev(`f.disc="15";render()`); await p.tap("#go")
    assert.equal(await p.ev("f.discPct"), false, "the next sale starts on dollars")
    await p.ev("startEdit(saleKey(db.sales[0]))")
    assert.deepEqual(await p.ev("[f.disc,f.discPct]"), ["3.3", false])
  }))

  test("Totals: amounts never touch, and Hide profit covers it and the summary", () => phone({ store }, async p => {
    await p.ev(`db.sales.forEach(s=>{if(s.pay!=="debt")return;s.rev=s.rev});for(let i=0;i<4;i++)for(const pay of ["cash","epay"])db.sales.push(normSale({id:"big"+i+pay,date:new Date().toISOString(),name:"Huge "+i,qty:1,cost:1,price:123456.78,pay,cat:i,cust:"Cust "+i}));tab="totals";render()`)
    const clash = await p.ev(`(()=>{const bad=[];document.querySelectorAll(".cat-li").forEach(r=>{const b=[...r.children].map(e=>{const g=document.createRange();g.selectNodeContents(e);return g.getBoundingClientRect()});
      b.forEach((x,i)=>{if(x.right>innerWidth)bad.push("off");b.forEach((y,j)=>{if(j>i&&x.width&&y.width&&x.right>y.left+0.5&&y.right>x.left+0.5&&x.bottom>y.top+0.5&&y.bottom>x.top+0.5)bad.push([i,j])})})});return [document.querySelectorAll(".cat-li").length>4,bad]})()`)
    assert.deepEqual(clash, [true, []])
    assert.match(await p.text("#v"), /profit/i)
    await p.tap("#tot-hide-profit")
    const words = (await p.text("#v")).replace(/profit hidden/i, "")
    assert.doesNotMatch(words, /profit|margin|left over/i)
    assert.doesNotMatch(await p.ev("buildPeriodSummaryText()"), /profit|margin|left over/i)
    assert.match(await p.ev("buildPeriodSummaryText()"), /Money in/)
  }))

  test("Totals: a top item opens its sales, a top customer opens their page", () => phone({ store }, async p => {
    await p.ev(`for(let i=0;i<8;i++)db.sales.push(normSale({id:"q"+i,date:new Date().toISOString(),name:"Thing "+i,qty:1,cost:1,price:900+i,pay:"cash",cat:0,cust:"Person "+i}));tab="totals";render()`)
    const n = () => p.ev(`document.querySelectorAll("[data-top=item]").length`)
    assert.equal(await n(), 5)
    await p.tap("[data-topall=item]"); assert.ok(await n() >= 8)
    await p.tap('[data-top=item][data-key="Thing 7"]')
    assert.deepEqual(await p.ev(`[tab,document.querySelector("#sales-search").value,document.querySelectorAll("[data-srow]").length]`), ["sales", "Thing 7", 1])
    await p.tap("nav [data-t=totals]"); await p.tap('[data-top=cust][data-key="person 7"]')
    assert.deepEqual(await p.ev(`[tab,openCust]`), ["owed", "person 7"])
    assert.ok((await p.box('[data-cust="person 7"]')).reachable)
  }))

  test("the restock list has everything out or low, and nothing else", () => phone({ store }, async p => {
    await p.ev(`db.sales=[];db.bulk=[];const set=(n,q)=>{const i=itemByName(n);setStock(i,q);i.low=3};db.items.forEach(i=>{delete i.st});
      set("Rib plate",2);set("Chips",0);set("Lemonade",50);
      db.sales.push(normSale({id:"r1",date:new Date(Date.now()-864e5).toISOString(),at:new Date(Date.now()-864e5).toISOString(),name:"Rib plate",qty:4,cost:8,price:18,pay:"cash"}));tab="balance";render()`)
    await p.tap("[data-bview=stock]"); await p.tap("#restock-list")
    const list = (await p.ev(`document.querySelector("#msg-box").value`)).split("\n").slice(2)
    assert.deepEqual(list, ["- Chips: out", "- Rib plate: 2 left (sold 4 in the last 7 days)"])
  }))

  test("checkout flags missing costs, accepts explicit zero, and asks for a split customer's name only when needed", () => phone({ store }, async p => {
    await p.tap("#add-line")
    await p.type("#i-name", "Cake"); await p.type("#i-price", "8")
    assert.equal(await p.text("#o-prof"), "Cost missing")
    await p.type("#i-cost", "0")
    assert.equal(await p.text("#o-prof"), "$8.00 profit")
    assert.equal(await p.box("#i-cust"), null)
    await p.tap("[data-pay=split]"); await p.type("#i-sc", "5")
    assert.ok(await p.box("#i-cust"))
    await p.tap("#split-fill")
    assert.equal(await p.box("#i-cust"), null)
    await p.tap("#add-customer"); await p.type("#i-cust", "Amy")
    await p.tap("[data-pay=cash]"); await p.tap("#go")
    assert.equal(await p.ev("db.sales[0].cust"), "Amy")
    assert.equal(await p.box("#i-cust"), null)
  }))

  test("blank costs stay flagged when editing and picking an item again after reload", () => phone({ store }, async p => {
    await p.tap("#add-line"); await p.type("#i-name", "Cake"); await p.type("#i-price", "8")
    await p.tap("#go")
    assert.doesNotMatch(await p.text("#undoMsg"), /profit/)
    await p.open()
    await p.ev("startEdit(saleKey(db.sales[0]))")
    assert.equal(await p.text("#o-prof"), "Cost missing")
    await p.tap("#cancel-edit"); await p.tap("nav [data-t=new]")
    const id = await p.ev(`itemByName("Cake").id`)
    await p.tap(`[data-preset="${id}"]`)
    assert.equal(await p.text("#o-prof"), "Cost missing")
  }))

  test("active date and category stay readable when closed, and Clear all also resets search and payment", () => phone({ store }, async p => {
    await p.tap("nav [data-t=sales]"); await p.tap("#sales-filters-toggle")
    await p.tap("[data-sdfilter=week]"); await p.tap('[data-scfilter="0"]')
    await p.tap("#sales-filters-toggle")
    assert.match(await p.text("#sales-clear-date"), /Last 7 days/)
    assert.ok((await p.text("#sales-clear-category")).includes(await p.ev("balLabelsArr[0]")))
    await p.tap("#sales-clear-date")
    assert.deepEqual(await p.ev("[salesDateFilter,salesCatFilter]"), ["all","0"])
    await p.tap("[data-sfilter=debt]"); await p.type("#sales-search", "no matches")
    await p.tap("#sales-clear-all")
    assert.deepEqual(await p.ev("[salesDateFilter,salesPeriodFilter,salesCatFilter,salesPayFilter,salesSearchQ]"), ["all",null,"all","all",""])
    assert.equal(await p.box("#sales-clear-all"), null)
    assert.ok(await p.box("[data-srow]"))
  }))

  test("Balance separates views, preserves history editing, and previews both Reup outcomes", () => phone({ store }, async p => {
    await p.tap("nav [data-t=balance]")
    assert.equal(await p.box("#bal-search"), null)
    await p.tap("[data-bview=history]"); await p.tap("#cash-log-toggle")
    assert.ok(await p.box("#bal-search"))
    await p.tap(".entry-header"); await p.tap("[data-baledit]")
    assert.ok(await p.box("#bal-form"))
    await p.tap("#bal-cancelEdit"); await p.tap("[data-bview=money]")
    await p.tap("[data-reup=c]")
    const preview = [await p.text("#reup-profit"),await p.text("#reup-drawer")]
    await p.tap("#reup-move")
    assert.equal(await p.text("#reup-profit"), await p.ev("money(balProfit())"))
    assert.notEqual(await p.text("#reup-drawer"), preview[1])
    await p.tap("#reup-move"); await p.tap("#reup-go")
    assert.deepEqual(await p.ev("[money(balProfit()),money(totalOf(balDisplay()))]"), preview)
  }))

  test("desktop backups need confirmation; errors, dismissal and stale exports never clear reminders", () => phone({ store,
    init:`HTMLAnchorElement.prototype.click=function(){};const mm=window.matchMedia.bind(window);window.matchMedia=q=>q.includes("pointer: coarse")?{matches:false}:mm(q)`
  }, async p => {
    await p.ev(`setChanges(13);localStorage.removeItem(BACKUP_AT_KEY);tab="backup";render()`)
    await p.tap("#bk-full")
    assert.equal(await p.text("#sheet-title"), "Download started")
    await p.tap("#sheet-body .sheet-close")
    assert.deepEqual(await p.ev("[getBackupAt(),getChanges()]"), [null,13])
    await p.tap("#bk-full"); await p.ev("setChanges(14)"); await p.tap("#dl-ok")
    assert.deepEqual(await p.ev("[getBackupAt(),getChanges()]"), [null,14])
    await p.tap("#bk-full"); await p.tap("#dl-ok")
    assert.deepEqual(await p.ev("[!!getBackupAt(),getChanges()]"), [true,0])
    await p.ev(`setChanges(2);render();HTMLAnchorElement.prototype.click=()=>{throw Error("blocked")}`)
    assert.match(await p.text(".last-backup"), /2 changes/)
    await p.tap("#bk-full")
    assert.equal(await p.text("#sheet-title"), "Download failed")
    assert.equal(await p.box("#dl-ok"), null)
    assert.equal(await p.ev("getChanges()"), 2)
  }))

  test("a shared backup still needs confirmation and a cancelled share leaves the reminder alone", () => phone({ store,
    init:`Object.defineProperty(navigator,"standalone",{value:true});navigator.canShare=()=>true;navigator.share=async()=>{}`
  }, async p => {
    await p.ev(`setChanges(11);tab="backup";render()`)
    await p.tap("#bk-full")
    assert.equal(await p.text("#sheet-title"), "Backup shared")
    assert.equal(await p.ev("getChanges()"), 11)
    await p.tap("#sheet-body .sheet-close")
    await p.ev(`navigator.share=async()=>{throw new DOMException("Cancelled","AbortError")}`)
    await p.tap("#bk-full")
    assert.equal(await p.box("#dl-ok"), null)
    assert.equal(await p.ev("getChanges()"), 11)
  }))

  test("upgrading shows the new release notes only once", () => phone({ store:{...store,ledger_seen_version_v1:"1.13.2"} }, async p => {
    await p.until(`document.querySelector("#sheet-title")?.textContent==="New in Ledger 1.14.0"`)
    assert.match(await p.text("#sheet-body"), /Three views in Balance/)
    await p.tap("#sheet-body .sheet-close")
    await p.ev("maybeWhatsNew()")
    assert.equal(await p.box("#sheet-title"), null)
  }))

  test("prices fit their boxes when one of several items is open", () => phone({ store }, async p => {
    await p.tap(item("Rib plate")); await p.tap(item("Chips"))
    await p.tap('[data-line="0"]'); await p.type("#i-price", "1115.50")
    assert.ok(await p.ev(`(()=>{const e=document.querySelector("#i-price");return e.scrollWidth<=e.clientWidth&&e.clientWidth>110})()`))
  }))

  test("Receipt puts everything someone owes in one photo, with nothing private on it", () => phone({ store,
    init: `window.shared=[];navigator.canShare=()=>true;navigator.share=async d=>{shared.push(d)};window.drawn=[];
      {const real=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,...a){drawn.push(t);return real.call(this,t,...a)}}` }, async p => {
    await p.ev(`db.sales.filter(s=>custKey(s.cust)==="marcus").forEach(s=>{s.note="secret note"})`)
    const before = await p.ev("JSON.stringify(db)")
    const owes = await p.ev(`money(db.sales.filter(s=>custKey(s.cust)==="marcus").reduce((a,s)=>a+owedOf(s),0))`)
    await p.tap("nav [data-t=owed]"); await p.tap('[data-cust="marcus"]'); await p.tap('[data-cust-receipt="marcus"]')
    await p.until(`document.querySelector("#or-img")?.naturalWidth>0`)
    const words = await p.ev("drawn")
    for (const w of ["For Marcus", "2 unpaid sales", "2 × Iced tea", "3 × Cookie", "Chicken plate", "−$4.44", "−$3.33"]) assert.ok(words.includes(w), w + " is missing: " + words)
    assert.equal(words[words.indexOf("Total owed") + 1], owes)
    assert.doesNotMatch(words.join(" "), /secret|profit|cost|left to pay/i)
    assert.ok((await p.box("#or-share")).reachable, "Share is on screen without scrolling")
    await p.tap("#or-share")
    assert.deepEqual(await p.ev("shared.map(d=>[Object.keys(d).join(),d.files.length,d.files[0].type])"), [["files", 1, "image/png"]])
    assert.equal(await p.ev("JSON.stringify(db)"), before, "making one changes nothing in the book")
  }))

  test("a very long tab is still one photo, within what an iPhone can draw", () => phone({ store }, async p => {
    const r = await p.ev(`(()=>{const rows=[];for(let i=0;i<300;i++)rows.push(normSale({id:"z"+i,date:new Date(2026,0,1,9,i).toISOString(),name:i?"Rib plate":"W".repeat(90),qty:2,cost:1,price:18,pay:"debt",cust:"Al"}));
      const m=owedReceiptCanvas({name:"Al",rows}),c=m.canvas,q=c.getContext("2d").getImageData(0,c.height-Math.round(c.height*0.004),c.width,1).data;
      return [m.n,m.total,c.width*c.height<=16777216,q[0]]})()`)
    assert.deepEqual(r, [300, 10800, true, 255])
  }))

  test("Move cash and By-category Shift Close preserve Reup profit on untouched categories", () => phone({ store }, async p => {
    const foodBefore = await p.ev("balBreakdown(2)")
    assert.ok(foodBefore.profit > 0, "fixture has tracked profit in Plates")
    await p.tap("nav [data-t=balance]")
    // Move $10 from Profit to Drinks (cat 0): Plates (cat 2) must keep its Reup breakdown intact
    await p.tap("#bal-move-cash")
    await p.ev(`document.querySelector("#mv-from").value="cash";document.querySelector("#mv-to").value="a"`)
    await p.type("#mv-amt", "10"); await p.tap("#mv-go")
    assert.deepEqual(await p.ev("balBreakdown(2)"), foodBefore, "Move cash preserves untouched category Reup profit")
    // By-category Shift Close with mismatch ONLY in Drinks (cat 0): Plates (cat 2) must still keep its breakdown
    await p.tap("#bal-shift-close"); await p.tap("[data-sc-mode=cat]")
    const drinksExp = await p.ev("balDisplay().a")
    await p.type("#sc-in-a", (drinksExp - 2).toFixed(2))
    await p.tap("#sc-save")
    assert.equal(await p.ev("balDisplay().a"), Number((drinksExp - 2).toFixed(2)))
    assert.deepEqual(await p.ev("balBreakdown(2)"), foodBefore, "By-category Shift Close preserves untouched category Reup profit")
  }))

  test("cash expense clamping never mints fake Profit, and back-dated E-Pay hits the wallet", () => phone({ store }, async p => {
    // 1. Clamping test: start with $10 Profit, add $50 cash expense -> $0, delete it -> back to $10 (never $50)
    await p.ev(`balSetProfit(10);tab="totals";render()`)
    await p.tap("#exp-add")
    await p.type("#exp-amt", "50"); await p.type("#exp-what", "Ice"); await p.tap("#exp-save")
    assert.equal(await p.ev("balProfit()"), 0)
    await p.tap('[data-exp]')
    await p.tap("#exp-del")
    assert.equal(await p.ev("balProfit()"), 10, "deleting a clamped cash expense must restore only what was deducted")

    // 2. Back-dated E-Pay sale & back-dated E-Pay expense update E-Pay wallet
    const epBefore = await p.ev("epayWalletCurrent()")
    const yday = await p.ev(`localISODate(new Date(Date.now()-86400000))`)
    await p.tap("nav [data-t=new]")
    await p.tap(item("Rib plate")); await p.tap("[data-pay=epay]")
    await p.tap("#md-toggle"); await p.ev(`document.querySelector("#i-date").value=${JSON.stringify(yday)};readForm()`)
    await p.tap("#go")
    assert.equal(await p.ev("epayWalletCurrent()"), Number((epBefore + 18).toFixed(2)), "back-dated E-Pay sale counts in wallet")

    await p.tap("nav [data-t=totals]"); await p.tap("#exp-add")
    await p.type("#exp-amt", "5"); await p.type("#exp-what", "Bags")
    await p.tap('[data-xpay="epay"]')
    await p.ev(`document.querySelector("#exp-date").value=${JSON.stringify(yday)}`)
    await p.tap("#exp-save")
    assert.equal(await p.ev("epayWalletCurrent()"), Number((epBefore + 13).toFixed(2)), "back-dated E-Pay expense deducts from wallet")
  }))

  test("editing a Split sale lets you change split, lower price, or switch to Unpaid cleanly", () => phone({ store }, async p => {
    await p.tap("#add-line")
    await p.type("#i-name", "Bundle"); await p.type("#i-price", "50"); await p.type("#i-cost", "20")
    await p.tap("[data-pay=split]"); await p.type("#i-sc", "20"); await p.tap("#split-fill")
    await p.tap("#go")
    const key = await p.ev("saleKey(db.sales[0])")
    // Open Edit: must load as Split with $20 cash / $30 E-Pay
    await p.ev(`startEdit(${JSON.stringify(key)})`)
    assert.deepEqual(await p.ev(`[f.pay,f.split.cash,f.split.epay]`), ["split", "20", "30"])
    // Lower price from $50 to $15 and adjust split to $10 cash / $5 E-Pay (previously blocked!)
    await p.type("#i-price", "15"); await p.type("#i-sc", "10"); await p.tap("#split-fill")
    await p.tap("#go")
    assert.deepEqual(await p.ev(`(()=>{const s=saleLines(${JSON.stringify(key)})[0];return [s.rev,s.pay,s.sp,partSum(s,"cash")]})()`), [15, "epay", 1, 10])
    // Switch that split sale to Unpaid: old cash pp/sp must be cleared completely
    await p.ev(`startEdit(${JSON.stringify(key)})`)
    await p.tap("[data-pay=debt]"); await p.type("#i-cust", "Sam"); await p.tap("#go")
    assert.deepEqual(await p.ev(`(()=>{const s=saleLines(${JSON.stringify(key)})[0];return [s.pay,s.paid,!!s.sp,partSum(s),owedOf(s)]})()`), ["debt", false, false, 0, 15])
  }))

  test("Enter in Sell price doesn't record prematurely, and editing preserves saved drafts & warns on dirty leave", () => phone({ store }, async p => {
    const n = await p.ev("db.sales.length")
    await p.tap("#add-line")
    await p.type("#i-name", "Lemonade"); await p.type("#i-price", "4")
    await p.ev(`document.querySelector("#i-price").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))`)
    assert.equal(await p.ev("db.sales.length"), n, "Enter in Sell price must not auto-record a Cash sale")
    // Now start editing an existing sale while this draft is in localStorage
    const key = await p.ev("saleKey(db.sales[0])")
    await p.ev(`startEdit(${JSON.stringify(key)})`)
    await p.type("#i-note", "edited note")
    // Tapping another nav tab while dirty must open confirmation sheet instead of silently discarding
    await p.tap("nav [data-t=sales]")
    assert.ok(await p.box("#disc-edit-go"), "dirty edit prompts before discarding")
    await p.tap("#disc-edit-go")
    assert.equal(await p.ev("tab"), "sales")
    // Our earlier draft ("Lemonade") must still be restored on New sale
    await p.tap("nav [data-t=new]")
    assert.equal(await p.ev("f.items[0].name"), "Lemonade", "exiting edit mode preserves saved draft")
  }))

  test("corrupt localStorage is quarantined instead of wiped, and Forgot PIN can reset the lock", () => phone({
    store: { ...store, invlog_v1: "{not valid json" },
  }, async p => {
    assert.equal(await p.ev(`localStorage.getItem("invlog_v1")`), "{not valid json", "corrupt Balance key is not overwritten with []")
    assert.equal(await p.ev(`localStorage.getItem("invlog_v1_corrupt")`), "{not valid json", "corrupt Balance key is quarantined")
    // Set a PIN, lock, then use Forgot PIN? 2-tap reset to unlock
    await p.ev(`localStorage.setItem("ledger_pin_v1","123456");lockApp()`)
    assert.ok(await p.box("#pin-forgot"), "Forgot PIN button is available on lock screen")
    await p.tap("#pin-forgot"); await p.tap("#pin-wipe-go"); await p.tap("#pin-wipe-go")
    assert.equal(await p.ev("appUnlocked"), true)
    assert.equal(await p.ev("isPinSet()"), false)
  }))
})
