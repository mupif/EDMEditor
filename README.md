# EDM Editor

Graphical editor of the **Entity Data Model (EDM)** schemas of [MuPIF DB](https://github.com/mupif/mupifDB):
the entity types of a Digital Twin, their attributes (type, shape, unit) and the links between them. It reads
an existing schema from a JSON file or from a MuPIF DB database, lets you add and change entity types,
attributes and links, and saves the schema back to a file or to the database.

The format of EDM schemas is described in the chapter *Entity Data Model* of the
[MuPIF DB documentation](https://github.com/mupif/mupifDB/blob/master/doc/source/edm.md).

## Running

The editor is a static web application without a build step. Serve the repository with any web server and
open `index.html`, e.g.:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

(ES modules are not loaded from `file://` URLs, so a web server is needed.)

## Development

- `src/model/` — the schema model (no DOM; tested in Node);
- `src/view/` — the canvas, inspector and application shell (browser);
- `src/api/` — the MuPIF DB REST API client;
- `lib/` — vendored libraries: [JointJS](lib/joint/README.md) (canvas) and [dagre](lib/dagre/README.md)
  (graph layout);
- `examples/` — example schemas;
- `tests/` — unit tests (`tests/*.test.js`): `npm test` (or `node --test`), Node 20 or newer, no dependencies.
- `tests/browser/smoke.mjs` — a browser test with real mouse and keyboard input (adding and re-targeting links
  by dragging, the inspector, context menus, Delete, undo): `CHROME=/path/to/chrome npm run test:browser`, with
  any Chromium-based browser (e.g. `chrome-headless-shell`) and Node 22 or newer; `SCREENSHOT_DIR=dir` saves
  screenshots of the steps.
- `tests/browser/db.mjs` — opening and saving a schema in a running MuPIF DB (log in, choose the database, the
  review before saving, a unit refused by MuPIF DB) and the data inspection (nothing loaded before asked, listing,
  an entity and its links, a path, a find, the data check): `npm run test:browser-db` with `CHROME`, `API_URL`,
  `API_USER`, `API_PASSWORD` (an administrator) and `EDM_DB` (see the header of the file for the data it needs;
  the test changes its schema). The API must have the EDM editor endpoints
  of MuPIF DB (`GET /api/EDM/`, `dry_run`, `schema/usage`).

## License

LGPL-3.0 (see `LICENSE.txt`); vendored libraries have their own licenses (see `lib/*/LICENSE`).
