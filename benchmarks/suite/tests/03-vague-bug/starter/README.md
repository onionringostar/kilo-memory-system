# Gym members

Members pay when they join and then again every 1, 3 or 12 months, depending on their plan.
The payment day is the day of the month they joined. In a month that is too short for that day, it is the last day of that month.

- `node bin/gym.js dates <member id> <how many>` lists the next payment dates of a member, counted from the day they joined
- `node bin/gym.js bills <year-month>` lists who has to pay in a month, and how much (example: `bills 2025-03`)
- `node bin/gym.js until <member id> <date>` shows until when a member has paid on that date

Members are in `data/members.json`, prices in `src/plans.js`.
