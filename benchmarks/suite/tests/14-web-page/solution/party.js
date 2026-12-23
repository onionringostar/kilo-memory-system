const $ = id => document.getElementById(id)
let items = []
try { items = JSON.parse(localStorage.getItem("party") || "[]") } catch {}

function show() {
  $("list").replaceChildren(...items.map((item, i) => {
    const li = document.createElement("li")
    const part = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; li.append(e); return e }
    part("span", "what", item.what); part("span", "price", item.cents / 100 === 0 ? "0.00" : (item.cents / 100).toFixed(2))
    part("button", "delete", "Delete").onclick = () => { items.splice(i, 1); keep() }
    return li
  }))
  $("total").textContent = (items.reduce((s, i) => s + i.cents, 0) / 100).toFixed(2)
}
function keep() { localStorage.setItem("party", JSON.stringify(items)); show() }

document.querySelector("form").addEventListener("submit", e => {
  e.preventDefault()
  const what = $("what").value.trim(), price = $("price").value.trim().replace(",", ".")
  if (!what || !/^\d+(\.\d{1,2})?$/.test(price)) { $("message").textContent = "Please type what it was and a price like 12.50"; return }
  $("message").textContent = ""
  items.push({ what, cents: Math.round(price * 100) })
  $("what").value = $("price").value = ""
  $("what").focus()
  keep()
})
show()
