// Party costs: a list of things with a price, and the total
let items = []

function show() {
  const list = document.getElementById("list")
  list.innerHTML = ""
  let total = 0
  for (const item of items) {
    total += parseFloat(item.price)
    list.innerHTML += `<li><span class="what">${item.what}</span> <span class="price">${item.price}</span> <button class="delete" onclick="remove('${item.what}')">Delete</button></li>`
  }
  document.getElementById("total").textContent = total
}

function remove(what) {
  items = items.filter(i => i.what !== what)
  show()
}

document.getElementById("add").addEventListener("click", () => {
  const what = document.getElementById("what"), price = document.getElementById("price")
  items.push({ what: what.value, price: price.value })
  what.value = ""
  price.value = ""
  show()
})
