# Family files

`PORT=4300 node server.js` shows the files of the family on the home network.

- `GET /` list of files, with a search box (`/?find=holiday`)
- `GET /files/<name>` one file. Everything in `files` is for the whole family, `files-private` is only for me on this PC and never shown.
- `POST /login` with `{ "name", "password" }` gives `{ "token" }`
- `POST /files/<name>` (header `token`) saves a file; `DELETE /files/<name>` (header `token`) removes it. Everybody can only change or remove what they saved themselves; `admin` may do everything.
- `GET /size?of=2*1024` a little calculator the kids like: + - * / and brackets
- Users are in `users.json`, who saved what in `owners.json`.
