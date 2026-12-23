import { readMembers, cell, title } from "./shared.js"
const money = n => n.toFixed(2) + " EUR"
const open = m => m.fee - m.paid
const list = readMembers().filter(m => m.paid < m.fee).sort((a, b) => open(b) - open(a) || a.name.localeCompare(b.name))
title("Open fees", 32)
for (const m of list) console.log(cell(m.name, 14, "-") + cell(m.town, 8, "-") + money(open(m)))
console.log(list.length + " members, " + money(list.reduce((s, m) => s + m.fee - m.paid, 0)))
