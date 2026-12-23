export default (text, n = 13) => text.replace(/\n$/, "").replace(/[a-z]/gi, c => { const b = c < "a" ? 65 : 97; return String.fromCharCode((((c.charCodeAt(0) - b + Number(n)) % 26) + 26) % 26 + b) })
