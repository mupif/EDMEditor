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
import {AppShell} from './view/AppShell.js';
import {openContextMenu} from './view/ContextMenu.js';
import {canvasMenuItems} from './view/canvasMenus.js';
import {showStatus} from './view/status.js';
import * as actions from './actions.js';

export class App{
    /**
     * @param {import('./EdmEditor.js').EdmEditor} editor
     */
    constructor(editor){
        this.editor = editor;
        this.store = new PositionStore(globalThis.localStorage);
        this.canvas = new CanvasView(editor, document.getElementById('canvas'));
        this.inspector = new Inspector(editor, document.getElementById('sidebar'), {confirm: m => this.confirm(m)});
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
                {id: 'save', label: 'Save file', shortcut: 'Ctrl+S'},
                {id: 'saveAs', label: 'Save file as…'},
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
            ]},
        ];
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
            case 'save': this.saveFile(false); break;
            case 'saveAs': this.saveFile(true); break;
            case 'undo': ed.undo(); break;
            case 'redo': ed.redo(); break;
            case 'addType': actions.addType(ed); break;
            case 'delete': if(ed.selection) actions.deleteItem(ed, ed.selection.type, ed.selection.attribute, m => this.confirm(m)); break;
            case 'fit': this.canvas.zoom.fit(); break;
            case 'arrange': this.canvas.arrange(); break;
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
        this.editor.open(schema, source, this.store.load(source));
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
