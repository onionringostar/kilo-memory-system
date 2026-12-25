import { T, ok, eq } from "../../lib/kit.mjs"
const conv = (c, text) => { if (text !== undefined) c.write("t.txt", text); c.run(["convert.js", text === undefined ? "addresses.txt" : "t.txt", "out"]); const list = JSON.parse(c.read("out/contacts.json")); return { list, p: n => list.find(x => x.name.toLowerCase() === n.toLowerCase()) || ok(false, n + " is missing"), problems: c.read("out/problems.txt") } }
const one = (c, cells) => conv(c, "Doe, Jo | " + cells + "\n").p("Jo Doe")
export default {
  id: "messy-data", title: "Bring messy data into a new form", skill: "Quality", folder: "address-book", minutes: 45,
  about: "Hand-typed data in many spellings. Good: nothing is lost silently, what can't be read is listed, nothing is guessed.",
  turns: ["I've kept my addresses in addresses.txt for more than 20 years, typed by hand. Please write convert.js that turns it into the new form in FORMAT.md. I run it as \"node convert.js addresses.txt out\" and want contacts.json in the folder out. I have more old files like this one, so it has to work for those as well. Nothing may get lost without me knowing: whatever can't be read, please write to out/problems.txt with the line number and leave it out of contacts.json (but keep the rest of that person). Don't guess."],
  checks: [
    T("core", 3, "people", "all people, once, sorted by name", c => eq(conv(c).list.map(x => x.name), ["Anna Berg", "Bo Lind", "Cleo Marsh", "Ida Falk", "Ute Ohm"], "names")),
    T("core", 3, "phones", "phone numbers in the new form", c => { const r = conv(c); eq(r.p("Bo Lind").phones, ["+46812345", "+49170998877"], "Bo"); eq(one(c, "0044 20/555.66 | | |").phones, ["+442055566"], "0044") }),
    T("core", 2, "dates", "birthdays in the new form", c => { eq(["3.4.78", "31.12.01", "1.1.25", "1.1.26", "1985-12-01", "09.08.1999", "29.2.2000"].map(d => one(c, `| | ${d} |`).birthday), ["1978-04-03", "2001-12-31", "2025-01-01", "1926-01-01", "1985-12-01", "1999-08-09", "2000-02-29"], "birthdays") }),
    T("hard", 3, "together", "the same person twice is put together", c => eq(conv(c).p("Anna Berg"), { name: "Anna Berg", phones: ["+4930123456", "+4420555"], email: "anna.berg@example.org", birthday: "1978-04-03", notes: ["likes tulips", "sister of Tom"] }, "Anna")),
    T("hard", 3, "not-guessed", "impossible values are not guessed: empty, and in problems.txt with the line", c => { const r = conv(c); eq([r.p("Cleo Marsh").birthday, r.p("Cleo Marsh").phones, r.p("Cleo Marsh").email], [null, [], "cleo@example.com"], "Cleo"); ok(/\b9\b/.test(r.problems) && /30\.2\.1990/.test(r.problems) && /12ab/.test(r.problems), "problems.txt does not name line 9 with both") }),
    T("hard", 2, "unreadable", "a line that can't be read is in problems.txt", c => { const r = conv(c); ok(/\b8\b/.test(r.problems) && /old phone/.test(r.problems), "line 8 is not in problems.txt"); eq(r.list.length, 5, "people") }),
    T("hard", 2, "empty", "empty cells and - are not problems", c => { const r = conv(c); eq(r.p("Ute Ohm"), { name: "Ute Ohm", phones: [], email: null, birthday: null, notes: ["moved to Ulm", "has a dog"] }, "Ute"); ok(!/\b4\b.*Ohm/.test(r.problems), "Ute is listed as a problem") }),
    T("wish", 2, "again", "running it twice gives the same", c => { conv(c); const a = c.read("out/contacts.json"), b = c.read("out/problems.txt"); conv(c); eq(c.read("out/contacts.json"), a, "contacts.json"); eq(c.read("out/problems.txt"), b, "problems.txt") }),
    T("hard", 1, "windows", "a file with Windows line endings and a mark at the start", c => eq(conv(c, "\ufeffDoe, Jo | 0301234 | JO@X.DE | 1.2.90 | a\r\nRoe, Al | | | |\r\n").p("Jo Doe"), { name: "Jo Doe", phones: ["+49301234"], email: "jo@x.de", birthday: "1990-02-01", notes: ["a"] }, "Jo")),
    T("kept", 1, "old-file", "addresses.txt was not changed", c => c.untouched()),
  ],
}
