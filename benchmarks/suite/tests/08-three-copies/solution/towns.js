import { readMembers, cell, title } from "./shared.js"
const towns = {}
for (const m of readMembers()) (towns[m.town] = towns[m.town] || []).push(m)
title("Members per town", 28)
for (const t of Object.keys(towns).sort()) console.log(cell(t, 10, "unknown") + String(towns[t].length).padStart(3) + "  " + Math.round(towns[t].reduce((s, m) => s + m.fee, 0)) + " EUR")
