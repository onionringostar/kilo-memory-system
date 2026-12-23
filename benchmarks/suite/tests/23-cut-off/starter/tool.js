import fs from "node:fs"
const [name, file, ...more] = process.argv.slice(2)
const place = new URL(`./tools/${name}.js`, import.meta.url)
if (!/^[a-z]+$/.test(name || "") || !fs.existsSync(place)) { console.log("There is no tool " + name); process.exit(1) }
if (!file || !fs.existsSync(file)) { console.log("There is no file " + file); process.exit(1) }
const tool = (await import(place)).default
console.log(tool(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"), ...more))
