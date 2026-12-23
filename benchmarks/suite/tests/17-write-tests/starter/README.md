# Opening hours

`src/hours.js`, times are texts like "09:30", days are 0 (Sunday) to 6.

- `toMinutes("09:30")` is 570. Throws a RangeError for anything that is not a time from 00:00 to 24:00.
- `merge([["09:00","12:00"], ["11:00","13:00"]])` is `[["09:00","13:00"]]`: puts hours that overlap or touch together and sorts them. Does not change what it gets.
- `isOpen(plan, day, time)`: is it open? The opening minute counts as open, the closing minute doesn't. A plan is `{ 1: [["09:00","12:00"]], ... }`; a day that isn't in it is closed. Hours that end before (or when) they start go on after midnight and belong to the day they started: `{ 5: [["20:00","02:00"]] }` is open on day 6 at 01:59.
- `nextOpening(plan, day, time)`: the next time it opens after that moment, as `{ day, time }`; `null` if it never opens. If it opens exactly at that moment, that one counts.
