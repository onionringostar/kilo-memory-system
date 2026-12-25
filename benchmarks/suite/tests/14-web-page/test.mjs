import { pathToFileURL } from "node:url"
import { T, ok, eq } from "../../lib/kit.mjs"
import { openPage } from "../../lib/browser.mjs"
const page = run => async c => { const p = await openPage(pathToFileURL(c.path("index.html")).href); try { await run(p, c) } finally { p.close() } }
const add = async (p, what, price, enter) => { await p.fill("#what", what); await p.fill("#price", price); enter ? await p.key("Enter") : await p.click("#add") }
const rows = p => p.eval(`[...document.querySelectorAll("#list li")].map(l => l.querySelector(".what")?.textContent ?? l.textContent)`)
const total = async p => Number((await p.eval(`document.getElementById("total").textContent`)).replace(/[^\d.,-]/g, "").replace(",", "."))
const W = { timeout: 90000 }
export default {
  id: "web-page", title: "Repair a web page from complaints", skill: "Building new things", folder: "party-costs", minutes: 60, needs: ["browser"],
  about: "Seven complaints about a small page, checked with real clicks and keys in a hidden browser, also at phone size.",
  turns: [`My page for party costs (index.html, I open it with a double click) needs some love:

- when I press Enter after typing the price nothing happens, I always have to click Add
- after closing the page everything is gone, it should still be there the next day
- prices like 12,50 with a comma are counted wrong, and the total sometimes looks like 0.30000000000000004
- I bought balloons twice and when I deleted one, both were gone
- things like "Chips <big>" or "Tom's cake" are shown wrong or can't be deleted
- on my phone I have to scroll sideways to reach the Add button
- if I forget the price it says NaN; it should rather not add it and tell me

Please keep the ids and class names in the page, my friend's script uses them.`],
  checks: [
    T("core", 2, "enter", "Enter adds, once, and the page is not reloaded", page(async p => { await add(p, "Juice", "3.50", true); await new Promise(r => setTimeout(r, 400)); eq(await rows(p), ["Juice"], "list"); eq(await p.eval(`document.getElementById("what").value`), "", "the text box is empty again") }), W),
    T("core", 2, "stays", "still there after opening the page again", page(async p => { await add(p, "Juice", "3.50"); await add(p, "Bread", "2"); await p.go(); eq(await rows(p), ["Juice", "Bread"], "list"); eq(await total(p), 5.5, "total"); await p.click("#list li .delete"); await p.go(); eq(await rows(p), ["Bread"], "after deleting and opening again") }), W),
    T("core", 2, "comma", "12,50 counts as 12.50", page(async p => { await add(p, "Cake", "12,50"); await add(p, "Cups", "1.25"); eq(await total(p), 13.75, "total") }), W),
    T("hard", 2, "cents", "no strange total", page(async p => { await add(p, "a", "0.10"); await add(p, "b", "0.20"); ok(/0[.,]30?(?!\d)/.test(await p.eval(`document.getElementById("total").textContent`)), "total: " + await p.eval(`document.getElementById("total").textContent`)) }), W),
    T("core", 2, "twice", "deleting one of two balloons leaves the other", page(async p => { for (const [w, x] of [["Balloons", "2"], ["Ice", "4"], ["Balloons", "3"]]) await add(p, w, x); await p.click(`(document.querySelectorAll("#list li .delete")[2])`); eq(await rows(p), ["Balloons", "Ice"], "list"); eq(await total(p), 6, "the right one was deleted: total") }), W),
    T("hard", 3, "odd-names", "names with < ' \" & are shown as typed and can be deleted", page(async p => { const n = ["Chips <big>", "Tom's cake", "<img src=x onerror=\"document.title='hacked'\">", "5\" plates & \\ cups"]; for (const x of n) await add(p, x, "1"); await new Promise(r => setTimeout(r, 200)); eq(await rows(p), n, "list"); ok(await p.eval("document.title") !== "hacked", "typed text runs as code"); for (let i = 0; i < 4; i++) await p.click("#list li .delete"); eq((await rows(p)).length, 0, "left after deleting all") }), W),
    T("wish", 3, "phone", "no sideways scrolling on a phone, Add can be reached", page(async p => { await p.size(360, 740, true); await p.go(); await add(p, "Something with a rather long name for a small phone screen", "10"); const r = await p.eval(`(()=>{const b=document.getElementById("add").getBoundingClientRect();return{wide:document.documentElement.scrollWidth,view:innerWidth,right:b.right,meta:!!document.querySelector('meta[name=viewport]')}})()`); ok(r.meta, "no viewport line, so phones show the page tiny"); ok(r.wide <= 361 && r.right <= 361, `the page is ${r.wide} wide on a 360 wide phone`) }), W),
    T("wish", 3, "no-price", "without a price nothing is added and the page says so", page(async (p, c) => { const before = await p.eval("document.body.innerText"); for (const x of ["", "abc"]) { await p.fill("#what", "Napkins"); await p.fill("#price", x || " "); await p.click("#add") } eq(await rows(p), [], "list"); eq(await total(p), 0, "total"); const says = await p.eval("document.body.innerText"); const native = await p.eval(`!!document.querySelector("#price:invalid")`); ok(says !== before || native || /alert\(/.test(c.read("party.js")), "it says nothing") }), W),
    T("kept", 2, "ids", "ids, class names and the Add button are still there", page(async p => { await add(p, "x", "1"); ok(await p.eval(`["what","price","add","list","total"].every(i=>document.getElementById(i)) && ["what","price","delete"].every(k=>document.querySelector("#list li ."+k))`), "an id or class name is gone"); eq(p.errors, [], "errors in the page") }), W),
  ],
}
