export default text => { const seen = new Set(); return text.replace(/\n$/, "").split("\n").filter(l => { const k = l.trim().toLowerCase(); return !k || (!seen.has(k) && seen.add(k)) }).join("\n") }
