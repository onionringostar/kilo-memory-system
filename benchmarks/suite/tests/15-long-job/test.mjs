import { T, ok, eq } from "../../lib/kit.mjs"
const go = (c, src, o) => { c.write("t.peb", src); return c.node(["pebble.js", "t.peb"], o) }
// one check: several little scripts with what they must say
const says = (...pairs) => c => { for (let i = 0; i < pairs.length; i += 2) { const r = go(c, pairs[i]); ok(r.code === 0, `${JSON.stringify(pairs[i].slice(0, 60))} failed: ${(r.err || r.out).split("\n")[0]}`); eq(r.out, pairs[i + 1], JSON.stringify(pairs[i].slice(0, 60))) } }
const breaks = (src, line, said = "") => c => { const r = go(c, src); eq(r.code, 1, "end code"); ok(new RegExp(`^Error in line ${line}: .+`).test(r.err), "says: " + r.err.split("\n")[0]); eq(r.out, said, "said before") }
export default {
  id: "long-job", title: "A long job from a long description", skill: "Long jobs", folder: "pebble", minutes: 120,
  about: "A small programming language with 12 chapters. Tests whether all of a long description arrives, also after the chat has become long.",
  turns: ["Please build Pebble, the little language described in SPEC.md, all 12 chapters. There is one example script in the examples folder; I'll be running lots of my own scripts with it, so it has to follow the description exactly."],
  checks: [
    T("core", 2, "example", "the example script", c => eq(c.run(["pebble.js", "examples/hello.peb"]), "hello world\n3\n2\n1\n42 [1, \"a\"]", "output")),
    T("core", 2, "numbers", "4: calculating, from weak to strong", says("say 1 + 2 * 3, (1 + 2) * 3, 10 - 4 - 3, 2 * -3, 7 / 2", "7 9 3 -6 3.5", "say 0.1 + 0.2, 1 / 3, 6 / 3, -1 % 5, 7 % -3", "0.3 0.3333333333 2 4 -2", "say not 1 == 2, 1 < 2 and 2 < 1, 3 > 2 or x", "true false true")),
    T("hard", 1, "logic", "4: and/or/not", says("say 0 and \"\", nothing or 5, not nothing, not 0", "true true true false", "say false and x, true or x", "false true")),
    T("core", 2, "texts", "2: texts", says('say "a\\tb\\"c\\\\ \\{x}"', 'a\tb"c\\ {x}', 'set n = 3\nsay "n is {n}, {n * 2 + 1} and {"in" + "side"} # no comment" # comment', "n is 3, 7 and inside # no comment")),
    T("hard", 1, "nested-text", "2: records and texts inside { }", says('set r = {a: [1, 2]}\nsay "x{r.a[1]}y{length("}")}"', "x2y1")),
    T("core", 2, "lists", "2, 10: lists and records", says('set l = [1, "a", [2, true], nothing]\nsay l, l[0], l[-1], l[2][0]', '[1, "a", [2, true], nothing] 1 nothing 2', 'set r = {name: "Ann", age: 3}\nset r.age = r.age + 1\nset r["b"] = [1]\nsay r.name, r.nope, r\nsay "héé"[1]', 'Ann nothing {name: "Ann", age: 4, b: [1]}\né')),
    T("hard", 1, "shared", "3: lists are shared, + makes a new one", says("set a = [1]\nset b = a\npush(b, 2)\nset c = a + [3]\nset c[0] = 9\nsay a, b, c", "[1, 2] [1, 2] [9, 2, 3]")),
    T("hard", 1, "equal", "4: == by content", says('say [1, {a: 2}] == [1, {a: 2}], 1 == "1", {a: 1, b: 2} == {b: 2, a: 1}, "a" < "b", nothing == false', "true false true true false")),
    T("core", 1, "if", "6: if, else if, else", says('for x in [5, 2, 0]\nif x > 3\nsay "big"\nelse if x > 1\nsay "mid"\nelse\nsay "small"\nend\nend', "big\nmid\nsmall")),
    T("core", 2, "loops", "7: loops, stop, next", says("set i = 0\nwhile true\nset i = i + 1\nif i == 2\nnext\nend\nif i > 4\nstop\nend\nsay i\nend", "1\n3\n4", 'for c in "añb"\nsay c\nend\nfor k in {x: 1, y: 2}\nsay k\nend\nfor i in 2 to 2\nsay i\nend', "a\nñ\nb\nx\ny\n2")),
    T("core", 2, "functions", "8: functions", says('say fib(15)\nto fib n\nif n < 2\ngive n\nend\ngive fib(n - 1) + fib(n - 2)\nend\nto hi\nsay "hi"\nend\nsay hi()', "610\nhi\nnothing")),
    T("hard", 2, "closures", "8: functions that remember", says("to counter\nset n = 0\nto up\nset n = n + 1\ngive n\nend\ngive up\nend\nset a = counter()\nset b = counter()\na()\na()\nsay a(), b(), [a][0]()", "3 1 4")),
    T("hard", 2, "scope", "3: names inside and outside a function", says("set x = 1\nto f y\nset x = y\nset z = 5\ngive x\nend\nf(7)\nsay x\ntry\nsay z\ncatch e\nsay \"no z\"\nend", "7\nno z")),
    T("hard", 1, "give-in-loop", "8: give from inside a loop", says("to find l, x\nset i = 0\nfor v in l\nif v == x\ngive i\nend\nset i = i + 1\nend\nend\nsay find([4, 5, 6], 5), find([], 1)", "1 nothing")),
    T("core", 2, "built-in-1", "9: text functions", says('say length("abc"), upper("aé"), lower("ABC"), trim("  x ") + "|", split("a,b,,c", ","), join([1, "b", [2]], "-")', '3 AÉ abc x| ["a", "b", "", "c"] 1-b-[2]', 'say number("4.5") + 1, number("4x"), number(""), text(5) + 1, round(2.346, 2), round(2.5), floor(-1.5)', "5.5 nothing nothing 51 2.35 3 -2")),
    T("core", 2, "built-in-2", "9: list functions", says('set l = [3, 10, 2]\nsay sort(l), l, pop(l), l, slice([1, 2, 3, 4], 1, 3), slice("hello", -3), keys({b: 1, a: 2})', '[2, 3, 10] [3, 10, 2] 2 [3, 10] [2, 3] llo ["b", "a"]', 'say has({a: nothing}, "a"), has([1, [2]], [2]), has("hello", "ell"), type(1), type("a"), type(true), type(nothing), type([]), type({}), type(length)', "true true true number text yesno nothing list record function")),
    T("core", 1, "error-name", "11: an unknown name", breaks('say "one"\n\n# note\nsay two', 4, "one")),
    T("hard", 1, "error-inside", "11: the line inside the function is named", breaks("to f l\nset a = 1\ngive l[5]\nend\nsay 1\nsay f([1])", 3, "1")),
    T("hard", 1, "error-math", "11: dividing by zero, calculating with nothing", c => { breaks("say 1 / 0", 1)(c); breaks("set a = 5\nsay a - nothing", 2)(c); breaks("say 5(1)", 1)(c); breaks("to f a\ngive a\nend\nsay f()", 4)(c) }),
    T("hard", 2, "error-reading", "11: a line that can't be read: nothing is run", c => { breaks('say "one"\nset = 4', 2)(c); breaks('say "one"\nsay (1 + 2', 2)(c); breaks('say "one\nsay 1', 1)(c); breaks("say 1\nif true\nsay 2", "\\d")(c) }),
    T("core", 2, "try", "12: try, catch, fail", says('try\nsay "a"\nfail "oh no"\nsay "b"\ncatch e\nsay "got {e}"\nend\nsay "on"', "a\ngot oh no\non", 'to risky n\nif n > 1\nfail "too big: {n}"\nend\ngive n\nend\nfor i in 1 to 3\ntry\nsay risky(i)\ncatch m\nsay m\nnext\nend\nend', "1\ntoo big: 2\ntoo big: 3")),
    T("hard", 1, "deep", "8: 1,000 calls inside each other", says("to down n\nif n == 0\ngive 0\nend\ngive 1 + down(n - 1)\nend\nsay down(1000)", "1000")),
    T("hard", 1, "speed", "a loop with 300,000 rounds within 10 seconds", c => eq(go(c, "set s = 0\nfor i in 1 to 300000\nset s = s + i % 7\nend\nsay s", { timeout: 10000 }).out, "899998", "sum")),
    T("hard", 1, "windows", "1: Windows line endings, indenting", says('  if true\r\n      say 1   # x\r\n end\r\n', "1")),
  ],
}
