# Pebble

Pebble is a small language for scripts. `node pebble.js file.peb` runs a script. No packages.

## 1. Lines
One statement per line. `#` starts a comment (not inside a text). Empty lines are fine. Blocks begin with a word such as `if` and finish with `end`; how far lines are indented does not matter.

## 2. Values
- numbers: `3`, `0.25` (negative with a minus in front). Whole results are shown without a point; others as JavaScript shows them after rounding to 10 digits behind the point (`0.1 + 0.2` shows `0.3`).
- texts: `"hello"`, with `\n`, `\t`, `\"` and `\\`. `{` and `}` in a text put in a value: `"1 + 1 is {1 + 1}"`. `\{` is a normal bracket.
- `true`, `false`, `nothing`
- lists: `[1, "a", [2]]`, shown as `[1, "a", [2]]` (texts inside lists and records have quotes)
- records: `{name: "Ann", age: 3}`, shown the same way

## 3. Names
`set x = 5` makes a name or changes it. Inside a function, `set` changes a name from outside if there is one, otherwise it makes a new one that only lives in the function. `x[0] = 5`, `r.age = 4` and `r["age"] = 4` with `set` in front change a part of a list or record. Lists and records are shared, not copied.

## 4. Calculating
From weak to strong: `or`; `and`; `not`; `== != < <= > >=`; `+ -`; `* / %`; minus in front; calls, `[ ]` and `.`. The same strength goes from left to right. Brackets work as usual. `+` with a text on one side joins them as `say` would show them. `+` with two lists makes a new list. `%` has the sign of the right side (`-1 % 5` is `4`). `and` and `or` give `true` or `false` and only look at the right side if needed. `==` compares lists and records by content. `<` works for two numbers or two texts.
Only `false` and `nothing` count as false.

## 5. say
`say a, b` shows the values with one space between them, and a new line.

## 6. if
`if x > 3` ... `else if x > 1` ... `else` ... `end`

## 7. Loops
`while x < 3` ... `end`; `for item in list` ... `end` (also for the letters of a text and the names in a record); `for i in 1 to 5` (5 included; counts down when the second number is smaller). `stop` leaves the loop, `next` goes on with the next round.

## 8. Functions
`to add a, b` ... `give a + b` ... `end`, used as `add(1, 2)`. Without `give` the result is `nothing`. Functions can be used before the line where they are written, can call themselves, can be written inside functions and then remember the names around them, and can be put in names and lists. A wrong number of values is an error.

## 9. Built in
`length(x)` for texts, lists and records; `text(x)`; `number(t)` (`nothing` if it is not a number); `round(n, digits)` (digits can be left out); `floor(n)`; `upper(t)`, `lower(t)`, `trim(t)`; `split(t, by)`; `join(list, by)`; `push(list, x)` (changes the list, gives the list); `pop(list)` (takes the last one off and gives it); `slice(x, from, to)` for texts and lists (`to` not included, can be left out; negative counts from the end); `sort(list)` gives a new sorted list (numbers or texts); `keys(record)`; `has(x, y)`: is the name in the record, the value in the list, or the text in the text; `type(x)`: `"number"`, `"text"`, `"yesno"`, `"nothing"`, `"list"`, `"record"` or `"function"`.

## 10. Reading parts
`list[0]` is the first, `list[-1]` the last. Outside the list is an error. `record.name` or `record["name"]` that does not exist is `nothing`. `text[0]` is the first letter.

## 11. Errors
A mistake stops the script: it prints `Error in line 7: <what is wrong>` to standard error and the program ends with code 1. What was said before is still shown. Mistakes are for example: an unknown name, calculating with something that is not a number, dividing by zero, outside a list, calling something that is not a function, a line that can't be read. If a line can't be read, nothing of the script is run.

## 12. try
`try` ... `catch e` ... `end`: when something goes wrong inside, the part after `catch` runs, with the text of the mistake (without "Error in line") in the name after it. `fail "message"` makes a mistake with your own text.
