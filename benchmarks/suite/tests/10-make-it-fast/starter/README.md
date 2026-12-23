# Visits

`node visits.js log.txt` reads the log of a website (one line per visit: `time visitor page`) and prints

1. the number of visits and of different visitors,
2. the ten most visited pages (same number of visits: the page seen first in the log comes first),
3. the five visitors with the most different pages (same rule),
4. how often a visitor came back to the same page straight away (two visits in a row of that visitor to that page).

Lines that are not complete are skipped. Page names are the same when they only differ in capital letters or a slash at the end; the first spelling is shown.
