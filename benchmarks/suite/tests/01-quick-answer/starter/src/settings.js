import fs from "node:fs"
const file = name => JSON.parse(fs.readFileSync(new URL(`../config/${name}.json`, import.meta.url), "utf8"))
// the settings of the chosen shop win over the defaults
export function settings(shop = "test") { return { ...file("defaults"), ...file(shop) } }
