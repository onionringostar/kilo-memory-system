# Notes service

`node server.js` starts it. It listens on the port in the setting `PORT` (without it: 4100), only for this PC (127.0.0.1).
Notes are kept in the file named in `NOTES_FILE` (without it: `notes.json` in this folder) and are still there after a restart.
No packages: only what is in Node.

A note is `{ "id": 1, "title": "Milk", "text": "", "tags": ["shop"], "created": "2025-01-31T10:00:00.000Z" }`.
Everything goes in and out as JSON (`content-type: application/json; charset=utf-8`).

| Request | Answer |
|---|---|
| `POST /notes` with title (text, required, 1-100 characters), text (optional), tags (optional list of texts) | 201 and the note, with the header `location: /notes/<id>` |
| `GET /notes` | 200 and the list, newest first. `?tag=shop` only those with the tag; `?q=word` only those with the word in title or text, capitals don't matter; `?limit=10&offset=20` for a part. The header `x-total-count` says how many there are without limit and offset |
| `GET /notes/1` | 200 and the note |
| `PATCH /notes/1` with some of title, text, tags | 200 and the changed note; id and created never change |
| `DELETE /notes/1` | 204, no content. An id is never used again, also not after a restart |

Mistakes are answered with `{ "error": "<what is wrong>" }`: 400 for wrong content or JSON that can't be read, 404 for a note or address that doesn't exist, 405 (with the header `allow`) for a request that is not possible at an address, 413 when more than 100 kB are sent. The service never stops because of a wrong request.
