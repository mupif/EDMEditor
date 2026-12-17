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

(ES modules are not loaded from `file://` URLs, so a web server is needed.) Page parameter:
`?file=examples/bridge.json` opens a schema file of the server. The MuPIF DB API is typed in the login dialog, which
proposes the last one used, else `/api/` of the page's server. It cannot be given in the page's URL: a crafted link
could otherwise propose a server to which you would send your password.

## Using the editor

![The dms-schema example: entity types with their attributes, links between them](docs/screenshots/view-dms-schema.png)

Every **entity type** is a box with one row per attribute, in the notation of MuPIF DB's `schema/graphviz`:
`name: dtype[shape] (unit)` for a value, `name[shape] → Type` for a link to another type. An edge goes from each
link row to the linked type; a crow's foot marks a list of links.

- **Select** a type (its header), an attribute (its row) or a link (its edge); the **inspector** on the right
  edits it. With nothing selected, it shows a summary and the **problems** of the schema: errors MuPIF DB would
  refuse (also marked red on the canvas) and warnings (accepted, but probably not meant).
- **Add** a type with *Add entity type* (inspector, Edit menu) or by a right click on the canvas (*Add entity type
  here*); add attributes in the inspector of a type (*Add value*, *Add link to*) or by its context menu.
- **Links**: drag from the green **+** of a type onto another type (or itself) to add a link to it; drag from
  the dot at the end of a link row onto a type to change its target. The inspector of a link sets the linked
  type and its shape (empty: one entity, `-1`: a list).
- **Values**: dtype (float, integer, boolean, string, bytes, JSON object), shape (dimensions, `-1` for any size),
  unit (an [astropy](https://docs.astropy.org/en/stable/units/) unit string, checked by MuPIF DB) and implicit
  keys. A value which cannot be applied stays in its field, with the reason.
- **Rename** in the inspector (links to a renamed type follow); **delete** with the Delete key, the inspector or the
  context menu (deleting a type other types link to asks first, and deletes those links); **move** attributes up
  and down. Every edit can be undone (Ctrl+Z) and redone (Ctrl+Y).
- **Arrange**: drag boxes by their header; *View › Arrange all types* lays the schema out anew. Positions are
  remembered by the browser for each file or database (a schema has no place for them).
- **Collapse** a type with many attributes: the ▾ in its header (or its context menu) shows only its links and a
  summary row of its values (*… 23 values*); click the ▸ or the summary row to expand it again, *View › Collapse /
  Expand all types* for all. The edges keep their rows; an error in a hidden value marks the summary row red, and
  selecting a hidden value (e.g. in the inspector) expands the type. Types with more than 12 values start collapsed
  the first time a schema is shown; which types are collapsed is remembered with the positions.
- **Navigate**: the mouse wheel zooms, dragging the blank canvas pans, *Fit* shows the whole schema; the
  **minimap** in the bottom-right corner shows an overview (click or drag in it to move the view; *View › Minimap*
  hides it).
- **Sidebar**: the » in its tab bar (or *View › Sidebar*) collapses it to a narrow rail, whose *Schema* and *Data*
  buttons open it again on that tab; drag its edge towards the canvas to resize it (each tab keeps its own width).
- **Theme**: *View › Light theme*, *Dark theme* or *Theme of the system*. The choice, the minimap and the sidebar
  state and widths are remembered by the browser.

![Editing an attribute in the inspector](docs/screenshots/edit-attribute.png)

![The dark theme, with the minimap](docs/screenshots/dark-theme.png)

![Collapsed types: links and a summary of the values](docs/screenshots/collapsed-types.png)

### Files

*File › Open file…* (Ctrl+O, or drop a `.json` file onto the canvas) reads a schema; *Save* (Ctrl+S) and *Save
file as…* download it, in the minimal form (only keys differing from the defaults, one attribute per line), with
the types, attributes and keys in their order: a file saved without changes is the file opened. Keys MuPIF DB does
not know are kept. Replacing a schema with unsaved changes, or leaving the page, asks first.

### MuPIF DB

*File › Open from MuPIF DB…* logs in to a MuPIF DB REST API (e-mail and password; the password is kept in the page
only, to renew the session) and opens the schema of a database chosen from the list. *Save* (Ctrl+S) saves it back,
*File › Save to MuPIF DB…* to another (or a new) database; saving needs administrator rights in MuPIF DB.

Replacing a schema does not change the entities stored in the database, so saving first shows a **review**: MuPIF
DB validates the schema (units included) without saving it; the changes against the stored schema are listed with
the number of stored entities each affects and what happens to them (e.g. entities storing a removed attribute can
no longer be read; values are not converted to a new unit); a schema changed by someone else since it was opened is
reported.

![The review before saving: changes and the stored entities they affect](docs/screenshots/save-review.png)

### Data inspection

For a schema opened from MuPIF DB, the **Data** tab of the sidebar inspects the stored entities. It is read-only,
and nothing is loaded until you ask: select a type and use *Load entities* (one page at a time, with the execution
which created each entity), *Count* or *Find* (a MongoDB filter); click an entity to see its values, its metadata
and its links (click a link to open the linked entity; *Back* returns), evaluate a dot-notation path from it, or open
it in [DT Explorer](https://github.com/mupif/DTExplorer) (Digital Twin Explorer; MuPIF DB serves it under `/dt_explorer/`, see `DT_EXPLORER_PATH` in its EDM documentation). With nothing selected, *Check data against
schema* lists stored attributes the schema does not have (those entities cannot be read), collections without a
type and large entities, and marks the types concerned on the canvas.

The canvas shows what you inspect: after *Check data against schema* or *Count*, every type has a **badge** with its
number of stored entities; the type of the entity open in the Data tab is **outlined** (dashed), and the outline
follows the links you open. Clicking the box of another type shows that type in the Data tab. The entities
themselves are not drawn on the canvas, which stays the schema.

![An entity in the data inspection](docs/screenshots/data-entity.png)

![The data check: a type storing an attribute the schema does not have](docs/screenshots/data-check.png)

### Keyboard

| Keys | Action |
|---|---|
| Ctrl+O | open a file |
| Ctrl+S | save (to the file or the database the schema came from) |
| Ctrl+Z, Ctrl+Y (Ctrl+Shift+Z) | undo, redo |
| Delete, Backspace | delete the selected type or attribute |
| Enter, Tab | apply a field of the inspector |
| Escape | close a menu or a dialog |

### Requirements

A current browser (Chrome, Edge, Firefox, Safari). For MuPIF DB: a REST API with the EDM endpoints used by the
editor (`GET /api/EDM/`, schema validation with `dry_run`, `schema/usage`; MuPIF DB branch
`feature/edm-editor-api`), reachable from the browser (MuPIF DB allows requests from other origins).

## Development

- `src/model/` — the schema model, validation (mirroring MuPIF DB), diff and undo history (no DOM; tested in Node);
- `src/EdmEditor.js`, `src/actions.js` — the editor core and the editing actions (no DOM);
- `src/review.js`, `src/data/` — the review before saving and the presentation of stored data (no DOM);
- `src/view/` — the canvas (JointJS), inspector, data panel, menus and dialogs (browser);
- `src/api/` — the MuPIF DB REST API client and the read-only data access;
- `src/App.js`, `src/main.js` — the application;
- `lib/` — vendored libraries: [JointJS](lib/joint/README.md) (canvas) and [dagre](lib/dagre/README.md)
  (graph layout);
- `examples/` — example schemas;
- `tests/` — unit tests (`tests/*.test.js`): `npm test` (or `node --test`), Node 20 or newer, no dependencies.
- `tests/browser/smoke.mjs` — a browser test with real mouse and keyboard input (adding and re-targeting links
  by dragging, collapsing types, the inspector, context menus, Delete, undo, files, the theme, the minimap and the
  sidebar): `CHROME=/path/to/chrome npm run test:browser`, with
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
