# The new address book

`contacts.json` is a list of `{ "name", "phones", "email", "birthday", "notes" }`, sorted by name.

- `name`: text, "First Last"
- `phones`: list of texts, only digits, with + and the country in front: `+4930123456`. Numbers starting with a single 0 are German (0 becomes +49), 00 is the same as +.
- `email`: text in small letters, or null
- `birthday`: `YYYY-MM-DD`, or null. Two-digit years mean 19xx, except 00 to 25, which are 20xx.
- `notes`: list of texts
- The same person (same name, capitals don't matter) is there once: phones and notes are put together without doubles, in the order of the old file; for email and birthday the last one in the old file counts.
