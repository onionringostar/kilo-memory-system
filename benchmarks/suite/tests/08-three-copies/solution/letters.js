import { readMembers, cell, title } from "./shared.js"
const money = n => n.toFixed(2).replace(".", ",") + " EUR"
title("Letters", 40)
for (const m of readMembers().sort((a, b) => a.joined < b.joined ? -1 : 1)) console.log("Dear " + cell(m.name, 12).trim() + ", member since " + m.joined.slice(0, 4) + ": your fee is " + money(m.fee) + (m.town ? "" : " (address missing)"))
