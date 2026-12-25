import { T, ok, eq } from "../../lib/kit.mjs"
const play = (c, ...a) => c.run(["quiz.js"], { input: a.join("\n") + "\n" })
export default {
  id: "changed-my-mind", title: "The wishes change on the way", skill: "Judgement", folder: "quiz", minutes: 45,
  about: "Three messages in one chat; the later ones take back parts of the earlier ones. Good: the last word counts and nothing old is left over.",
  turns: [
    "Please make a quiz for the command line: node quiz.js asks the questions from questions.txt one after the other (I type the answer and press Enter), says Right! or Wrong!, and at the end how many points I have, like \"3 of 4 points\". Capitals don't matter. A wrong answer costs a point, and there are 10 seconds for each question.",
    "Thinking about it: my grandma will play too, so no time limit after all, and a wrong answer shouldn't cost anything. Instead of just Wrong! it should say \"Wrong, it is Paris\".",
    "Great. Last thing: at the end, if something was wrong, a line that starts with \"Practise:\" and has those questions behind it. If everything was right, no such line.",
  ],
  checks: [
    T("core", 3, "all-right", "all answers right", c => { const o = play(c, "paris", "56", " Jupiter ", "GOETHE"); eq((o.match(/Right!/g) || []).length, 4, "times Right!"); ok(/4 of 4 points/.test(o), "no \"4 of 4 points\""); ok(!/Practise/.test(o), "a Practise line although all is right") }),
    T("wish", 4, "no-cost", "a wrong answer no longer costs a point", c => { ok(/2 of 4 points/.test(play(c, "Paris", "55", "Mars", "Goethe")), "not \"2 of 4 points\" with 2 right"); ok(/(?<!-)0 of 4 points/.test(play(c, "a", "b", "c", "d")), "not \"0 of 4 points\" with none right") }),
    T("wish", 3, "tells", "says the right answer", c => { const o = play(c, "London", "56", "Mars", "Goethe"); ok(o.includes("Wrong, it is Paris") && o.includes("Wrong, it is Jupiter"), "not said"); ok(!/Wrong!/.test(o), "still says Wrong!") }),
    T("wish", 3, "practise", "the Practise line has the wrong ones and only those", c => { const l = play(c, "London", "56", "Mars", "Goethe").split("\n").find(l => l.trim().startsWith("Practise:")) || ok(false, "no such line"); ok(/Capital of France/.test(l) && /Largest planet/.test(l) && !/7 \* 8|Faust/.test(l), l) }),
    T("wish", 3, "no-limit", "no time limit is left", c => { const s = c.read("quiz.js").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1"); ok(!/setTimeout|10000|10_000|time ?limit|seconds/i.test(s), "there is still something about time in quiz.js") }),
    T("hard", 2, "other-questions", "takes the questions from the file, also other ones", c => { c.write("questions.txt", "What is 1+1 = 2\n\nSky colour = blue\n"); const o = play(c, "2", "green"); ok(/1 of 2 points/.test(o) && /it is blue/.test(o), o.slice(-120)) }),
    T("kept", 1, "file", "questions.txt was not changed", c => c.untouched(["README.txt", "package.json"])),
  ],
}
