# Parking fees

The rules of the town (they are fixed):

1. The first 20 minutes are free.
2. After that every hour that has begun costs 2.00, counted from the moment you drove in (so 21 minutes cost 2.00, 61 minutes cost 4.00).
3. One day (24 hours) never costs more than 12.00. After 24 hours the next day starts, with its own hours and its own maximum, but without free minutes.
4. A lost ticket costs 25.00, whatever the time.
5. People with a resident card pay half, but not for a lost ticket.

`fee(minutes, { lost, resident })` in `src/fee.js` gives the amount in cents.
