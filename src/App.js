/**
 * The application: the editor with its views, the menus and keyboard commands, opening and saving files.
 *
 * Commands (menus, keyboard, toolbar): new schema, open a file (also by dropping it onto the canvas), save the file
 * (download; *Save as* asks for a name), undo/redo, add a type, delete the selection, fit, arrange. Replacing a schema
 * with unsaved changes, and leaving the page, ask first. Positions of types are remembered per source in the browser
 * (``PositionStore``).
 */
import {Schema} from './model/Schema.js';
import {validateSchema, hasErrors} from './model/validate.js';
import {PositionStore} from './PositionStore.js';
import {readSchemaFile, schemaFileText, jsonFileName, downloadText} from './fileio.js';
import {CanvasView} from './view/CanvasView.js';
import {Inspector} from './view/Inspector.js';
import {DataPanel} from './view/DataPanel.js';
import {DataReader} from './api/DataReader.js';
import {AppShell} from './view/AppShell.js';
import {ThemeManager} from './view/Theme.js';
import {PanelLayout} from './view/Panels.js';
import {openContextMenu} from './view/ContextMenu.js';
import {canvasMenuItems} from './view/canvasMenus.js';
import {showStatus} from './view/status.js';
import {chooseDatabase, reviewDialog} from './view/DbDialogs.js';
import {prepareSave, storedState} from './review.js';
import * as actions from './actions.js';

export class App{
    /**
     * @param {import('./EdmEditor.js').EdmEditor} editor
     */
    constructor(editor){
        this.editor = editor;
        this.store = new PositionStore(globalThis.localStorage);
        /** Logged-in MuPIF DB client, if any. @type {?import('./api/MupifDbClient.js').MupifDbClient} */
        this.client = null;
        /** The schema as last loaded from or saved to its database (``storedState``), to detect changes made by
         * others meanwhile; null for a schema not from a database. @type {?string} */
        this.dbState = null;
        this.canvas = new CanvasView(editor, document.getElementById('canvas'));
        this.theme = new ThemeManager(this.canvas);
        const {schemaPane, dataPane} = this.createTabs(document.getElementById('sidebar'));
        this.inspector = new Inspector(editor, schemaPane, {confirm: m => this.confirm(m)});
        this.dataPanel = new DataPanel(editor, dataPane, {reader: () => this.reader(),
            onUsage: usage => this.canvas.setDataMarks(usage), onInspect: type => this.canvas.setInspected(type)});
        this.shell = new AppShell(document.getElementById('menus'), this.menus(), id => this.run(id));
        this.createToolbar();
        this.fileInput = Object.assign(document.createElement('input'), {type: 'file', accept: '.json,application/json', hidden: true});
        this.fileInput.addEventListener('change', () => {
            const file = this.fileInput.files[0];
            this.fileInput.value = '';
            // the user was asked about unsaved changes before the file chooser opened
            if(file) this.openFileObject(file, {confirmed: true});
        });
        document.body.append(this.fileInput);

        const report = err => showStatus(err.message, {error: true});
        this.canvas.onLinkDrop = (type, attribute, target) => {
            try{
                if(attribute === null) actions.addLink(editor, type, target);
                else{
                    actions.setLinkTarget(editor, type, attribute, target);
                    editor.select({type, attribute});
                }
            }catch(err){ report(err); }
        };
        this.canvas.onContextMenu = (type, attribute, evt) => openContextMenu(
            canvasMenuItems(editor, type, attribute, this.canvas.localPoint(evt), m => this.confirm(m)), evt.clientX, evt.clientY, report);

        editor.on('change', () => this.updateTitle());
        editor.on('source', () => this.updateTitle());
        // positions are remembered after every step (a move, an edit placing a type) and when the source changes
        editor.on('history', () => this.store.save(editor.source, editor.positions));
        editor.on('source', () => this.store.save(editor.source, editor.positions));
        // which types are collapsed is remembered per source too
        editor.on('view', () => this.store.saveCollapsed(editor.source, editor.collapsed));
        editor.on('source', () => this.store.saveCollapsed(editor.source, editor.collapsed));
        document.addEventListener('keydown', evt => this.onKey(evt));
        window.addEventListener('beforeunload', evt => { if(editor.isDirty()){ evt.preventDefault(); evt.returnValue = ''; } });
        const area = document.getElementById('canvas-area');
        area.addEventListener('dragover', evt => { if(evt.dataTransfer?.types.includes('Files')) evt.preventDefault(); });
        area.addEventListener('drop', evt => {
            const file = evt.dataTransfer?.files?.[0];
            if(!file) return;
            evt.preventDefault();
            this.openFileObject(file);
        });
        this.updateTitle();
    }

    /** @param {string} message @returns {boolean} the user's answer */
    confirm(message){
        return window.confirm(message);
    }

    /** @returns {import('./view/AppShell.js').MenuDef[]} */
    menus(){
        const ed = this.editor;
        return [
            {label: 'File', items: [
                {id: 'new', label: 'New schema'},
                {id: 'open', label: 'Open file…', shortcut: 'Ctrl+O'},
                '-',
                {id: 'save', label: 'Save', shortcut: 'Ctrl+S'},
                {id: 'saveAs', label: 'Save file as…'},
                '-',
                {id: 'openDb', label: 'Open from MuPIF DB…'},
                {id: 'saveDb', label: 'Save to MuPIF DB…'},
                {id: 'logout', label: 'Log out of MuPIF DB', enabled: () => this.client?.isLoggedIn() === true},
            ]},
            {label: 'Edit', items: [
                {id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z', enabled: () => ed.history.canUndo()},
                {id: 'redo', label: 'Redo', shortcut: 'Ctrl+Y', enabled: () => ed.history.canRedo()},
                '-',
                {id: 'addType', label: 'Add entity type'},
                {id: 'delete', label: 'Delete selected', shortcut: 'Del', enabled: () => ed.selection !== null},
            ]},
            {label: 'View', items: [
                {id: 'fit', label: 'Fit to window'},
                {id: 'arrange', label: 'Arrange all types'},
                {id: 'collapseAll', label: 'Collapse all types'},
                {id: 'expandAll', label: 'Expand all types'},
                '-',
                {id: 'sidebar', label: 'Sidebar', checked: () => this.panels.isOpen()},
                {id: 'minimap', label: 'Minimap', checked: () => this.canvas.minimap.visible},
                '-',
                {id: 'theme:light', label: 'Light theme', checked: () => this.theme.preference === 'light'},
                {id: 'theme:dark', label: 'Dark theme', checked: () => this.theme.preference === 'dark'},
                {id: 'theme:system', label: 'Theme of the system', checked: () => this.theme.preference === 'system'},
            ]},
        ];
    }

    /**
     * Tabs of the sidebar: the inspector of the schema, and the data inspection.
     *
     * @param {HTMLElement} sidebar
     * @returns {{schemaPane: HTMLElement, dataPane: HTMLElement}}
     */
    createTabs(sidebar){
        const tabs = Object.assign(document.createElement('div'), {className: 'sidebar-tabs'});
        tabs.setAttribute('role', 'tablist');
        const schemaPane = Object.assign(document.createElement('div'), {className: 'sidebar-pane', id: 'schema-pane'});
        const dataPane = Object.assign(document.createElement('div'), {className: 'sidebar-pane', id: 'data-pane', hidden: true});
        const show = name => {
            this.currentTab = name;
            schemaPane.hidden = name !== 'schema';
            dataPane.hidden = name !== 'data';
            for(const b of tabs.children) b.classList.toggle('active', b.dataset.tab === name);
            // the sidebar has a width for each tab
            this.panels?.apply();
        };
        for(const [name, label] of [['schema', 'Schema'], ['data', 'Data']]){
            const b = Object.assign(document.createElement('button'), {textContent: label});
            b.dataset.tab = name;
            b.setAttribute('role', 'tab');
            b.addEventListener('click', () => show(name));
            tabs.append(b);
        }
        sidebar.append(tabs, schemaPane, dataPane);
        show('schema');
        this.showTab = show;
        this.panels = new PanelLayout(sidebar, {tabs: [['schema', 'Schema'], ['data', 'Data']], currentTab: () => this.currentTab,
            showTab: show, onResize: () => this.canvas.minimap.updateViewport()});
        return {schemaPane, dataPane};
    }

    /**
     * @returns {?DataReader} read-only access to the database the schema was opened from (null if it is not from
     *     a database, or not logged in to its server)
     */
    reader(){
        const {kind, name, server} = this.editor.source;
        if(kind !== 'db' || !this.client?.isLoggedIn() || this.client.apiUrl !== server) return null;
        if(this.dataReader?.client !== this.client || this.dataReader.db !== name) this.dataReader = new DataReader(this.client, name);
        return this.dataReader;
    }

    /** Toolbar: the most used commands. */
    createToolbar(){
        const bar = document.getElementById('toolbar');
        const button = (label, title, id) => {
            const b = Object.assign(document.createElement('button'), {textContent: label, title});
            b.addEventListener('click', () => this.run(id));
            bar.append(b);
            return b;
        };
        const undo = button('Undo', 'Undo (Ctrl+Z)', 'undo');
        const redo = button('Redo', 'Redo (Ctrl+Y)', 'redo');
        button('Fit', 'Show the whole schema', 'fit');
        const update = () => {
            undo.disabled = !this.editor.history.canUndo();
            redo.disabled = !this.editor.history.canRedo();
        };
        this.editor.on('history', update);
        update();
    }

    /**
     * Run a command.
     *
     * @param {string} id
     */
    run(id){
        const ed = this.editor;
        try{
            switch(id){
            case 'new': if(this.discardChanges()) this.openSchema(new Schema(), {kind: 'new', name: 'untitled', server: null}); break;
            case 'open': if(this.discardChanges()) this.fileInput.click(); break;
            case 'save': if(ed.source.kind === 'db') this.saveToDb(false); else this.saveFile(false); break;
            case 'openDb': if(this.discardChanges()) this.openFromDb(); break;
            case 'saveDb': this.saveToDb(true); break;
            case 'logout': this.client?.logout(); this.client = null; this.dataPanel.reset(); this.dataPanel.render(); showStatus('Logged out of MuPIF DB'); break;
            case 'saveAs': this.saveFile(true); break;
            case 'undo': ed.undo(); break;
            case 'redo': ed.redo(); break;
            case 'addType': actions.addType(ed); break;
            case 'delete': if(ed.selection) actions.deleteItem(ed, ed.selection.type, ed.selection.attribute, m => this.confirm(m)); break;
            case 'fit': this.canvas.zoom.fit(); break;
            case 'arrange': this.canvas.arrange(); break;
            case 'collapseAll': ed.setCollapsed(ed.schema.typeNames(), true); break;
            case 'expandAll': ed.setCollapsed(ed.schema.typeNames(), false); break;
            case 'minimap': this.canvas.minimap.setVisible(!this.canvas.minimap.visible); break;
            case 'sidebar': this.panels.toggle(); break;
            case 'theme:light': case 'theme:dark': case 'theme:system': this.theme.setPreference(id.split(':')[1]); break;
            default: throw new Error(`Unknown command ${id}`);
            }
        }catch(err){
            showStatus(err.message, {error: true});
        }
    }

    /** @param {KeyboardEvent} evt */
    onKey(evt){
        if(evt.target.closest?.('input, textarea, select')) return;
        const key = evt.key.toLowerCase();
        const ctrl = evt.ctrlKey || evt.metaKey;
        let id = null;
        if(!ctrl && (evt.key === 'Delete' || evt.key === 'Backspace')) id = 'delete';
        else if(ctrl && key === 'z' && !evt.shiftKey) id = 'undo';
        else if(ctrl && (key === 'y' || (key === 'z' && evt.shiftKey))) id = 'redo';
        else if(ctrl && key === 'o') id = 'open';
        else if(ctrl && key === 's') id = 'save';
        if(id === null) return;
        evt.preventDefault();
        this.run(id);
    }

    /** @returns {boolean} whether the current schema may be replaced (no unsaved changes, or the user agrees) */
    discardChanges(){
        return !this.editor.isDirty() || this.confirm('The schema has unsaved changes. Discard them?');
    }

    /**
     * Show a schema, with the positions remembered for its source.
     *
     * @param {Schema} schema
     * @param {import('./EdmEditor.js').Source} source
     */
    openSchema(schema, source){
        this.editor.open(schema, source, this.store.load(source), this.store.loadCollapsed(source));
    }

    /**
     * Open a file chosen or dropped by the user.
     *
     * @param {File} file
     * @param {Object} [options]
     * @param {boolean} [options.confirmed=false] - the user already agreed to discard unsaved changes
     */
    async openFileObject(file, {confirmed = false} = {}){
        if(!confirmed && !this.discardChanges()) return;
        try{
            this.openSchema(await readSchemaFile(file), {kind: 'file', name: file.name, server: null});
            const problems = validateSchema(this.editor.schema);
            const errors = problems.filter(p => p.level === 'error').length;
            showStatus(`Opened ${file.name}` + (errors > 0 ? ` — ${errors} problem${errors > 1 ? 's' : ''} MuPIF DB would refuse (see the sidebar)` : ''),
                {error: errors > 0});
        }catch(err){
            showStatus(err.message, {error: true});
        }
    }

    /**
     * Save the schema as a file (download). A schema with errors is saved only if the user agrees.
     *
     * @param {boolean} askName - ask for the file name (Save as), also done for a new schema
     */
    saveFile(askName){
        const ed = this.editor;
        let name = ed.source.kind === 'file' ? ed.source.name : null;
        if(askName || name === null){
            const answer = window.prompt('File name:', name ?? 'schema.json');
            if(answer === null) return;
            name = jsonFileName(answer);
        }
        if(hasErrors(validateSchema(ed.schema)) &&
            !this.confirm('The schema has problems MuPIF DB would refuse (see the sidebar). Save the file anyway?')) return;
        downloadText(name, schemaFileText(ed.schema));
        ed.markSaved({kind: 'file', name, server: null});
        showStatus(`Saved ${name}`);
    }

    /** Open the schema of a MuPIF DB database (after logging in and choosing it). */
    async openFromDb(){
        const ed = this.editor;
        const current = ed.source.kind === 'db' ? ed.source.name : null;
        const choice = await chooseDatabase({client: this.client, title: 'Open from MuPIF DB', action: 'Open', allowNew: false, current});
        if(!choice) return;
        this.client = choice.client;
        try{
            const schema = Schema.fromJSON(await this.client.getSchema(choice.db));
            this.openSchema(schema, {kind: 'db', name: choice.db, server: this.client.apiUrl});
            this.dbState = storedState(ed.schema);
            showStatus(`Opened the schema of ${choice.db}`);
        }catch(err){
            showStatus(`Cannot open ${choice.db}: ${err.message}`, {error: true});
        }
    }

    /**
     * Save the schema to a MuPIF DB database after the review (validation by MuPIF DB, changes and the stored
     * entities they affect, changes made by others since it was opened).
     *
     * @param {boolean} choose - choose the database (Save to MuPIF DB…); otherwise the database it came from
     */
    async saveToDb(choose){
        const ed = this.editor;
        let db = ed.source.kind === 'db' ? ed.source.name : null;
        if(choose || db === null || !this.client?.isLoggedIn() || this.client.apiUrl !== ed.source.server){
            const choice = await chooseDatabase({client: this.client, title: 'Save to MuPIF DB', action: 'Review', allowNew: true, current: db});
            if(!choice) return;
            this.client = choice.client;
            db = choice.db;
        }
        const server = this.client.apiUrl;
        const sameSource = ed.source.kind === 'db' && ed.source.name === db && ed.source.server === server;
        let review;
        try{
            review = await prepareSave(this.client, db, ed.schema, sameSource ? this.dbState : null);
        }catch(err){
            showStatus(`Cannot prepare saving to ${db}: ${err.message}`, {error: true});
            return;
        }
        const doc = ed.schema.toJSON();
        const saved = await reviewDialog(db, server, review, () => this.client.saveSchema(db, doc));
        if(!saved) return;
        ed.markSaved({kind: 'db', name: db, server});
        this.dbState = storedState(ed.schema);
        showStatus(`Saved the schema of ${db}`);
    }

    /** Show the source of the schema and whether it has unsaved changes; the hint for an empty canvas. */
    updateTitle(){
        const {kind, name, server} = this.editor.source;
        const el = document.getElementById('doc-name');
        el.textContent = kind === 'db' ? `${name} (${server})` : name;
        el.classList.toggle('dirty', this.editor.isDirty());
        document.title = `${this.editor.isDirty() ? '• ' : ''}${name} — EDM Editor`;
        document.getElementById('empty-hint').hidden = this.editor.schema.types.size > 0;
    }
}
