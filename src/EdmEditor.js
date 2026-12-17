/**
 * The editor: the edited schema, the positions of its types, the selection, the undo history and change events.
 *
 * Responsibility
 * --------------
 * ``EdmEditor`` is the single source of truth of the application; the views (canvas, inspector, menus) render
 * from it and change it only through its methods. It has no DOM dependency (tested in Node).
 *
 * - The **document** is the schema and the positions of its types on the canvas; the history stores snapshots of
 *   both (moving a type can be undone). Every edit ends with ``changed()``, which records an undo step (if the
 *   document differs) and emits ``change``.
 * - The **selection** is a type, an attribute of a type, or nothing (``select`` emits ``selection``).
 * - The **source** says where the schema came from (a file name, or a MuPIF DB database) and whether it has
 *   unsaved changes (``dirty``, compared with the document when it was opened or saved).
 *
 * Events (``on(name, listener)``): ``change`` (document changed: re-render), ``selection``, ``history`` (undo/redo
 * availability), ``source`` (opened or saved).
 */
import {Schema} from './model/Schema.js';
import {History} from './model/History.js';
import {layoutTypes} from './view/Layout.js';

/**
 * @typedef {Object} Selection
 * @property {string} type - selected entity type
 * @property {?string} attribute - selected attribute of it, or null for the type itself
 */

/**
 * @typedef {Object} Source
 * @property {'new'|'file'|'db'} kind
 * @property {string} name - file name, or database name
 * @property {?string} server - API URL for a database
 */

export class EdmEditor{
    /**
     * @param {Object} options
     * @param {Object} options.dagre - the dagre library (layout of types without a position)
     */
    constructor({dagre}){
        this.dagre = dagre;
        /** @type {Schema} */
        this.schema = new Schema();
        /** Top-left corners of the type boxes. @type {Map<string, {x: number, y: number}>} */
        this.positions = new Map();
        /** @type {?Selection} */
        this.selection = null;
        /** @type {Source} */
        this.source = {kind: 'new', name: 'untitled', server: null};
        /** Snapshot of the document when it was opened or saved (for ``dirty``). @type {string} */
        this.savedState = '';
        /** @type {Map<string, Set<function(*): void>>} */
        this.listeners = new Map();
        this.history = new History({capture: () => this.capture(), restore: s => this.restore(s)});
        this.history.onChange = () => this.emit('history');
        this.history.reset();
        this.savedState = this.schemaState();
    }

    // --- events ----------------------------------------------------------------------------------------------

    /**
     * @param {string} name - event name
     * @param {function(*): void} listener
     */
    on(name, listener){
        if(!this.listeners.has(name)) this.listeners.set(name, new Set());
        this.listeners.get(name).add(listener);
    }

    /**
     * @param {string} name
     * @param {*} [arg]
     */
    emit(name, arg){
        for(const listener of this.listeners.get(name) ?? []) listener(arg);
    }

    // --- document --------------------------------------------------------------------------------------------

    /** @returns {string} snapshot of the document (schema and positions) */
    capture(){
        return JSON.stringify({schema: this.schema.toJSON(), positions: [...this.positions]});
    }

    /**
     * Make a snapshot the current document (undo/redo); a selection which no longer exists is dropped.
     *
     * @param {string} state - from ``capture``
     */
    restore(state){
        const {schema, positions} = JSON.parse(state);
        this.schema = Schema.fromJSON(schema);
        this.positions = new Map(positions);
        if(this.selection && !this.selectionExists(this.selection)) this.selection = null;
        this.emit('change');
        this.emit('selection');
    }

    /** @returns {string} the schema alone, for comparing with the saved one */
    schemaState(){
        return JSON.stringify(this.schema.toJSON());
    }

    /** @returns {boolean} whether the schema differs from the one opened or saved */
    isDirty(){
        return this.schemaState() !== this.savedState;
    }

    /**
     * Open a schema: replaces the document, starts a new history.
     *
     * @param {Schema} schema
     * @param {Source} source
     * @param {Map<string, {x: number, y: number}>} [positions] - known positions (e.g. remembered by the browser)
     */
    open(schema, source, positions = new Map()){
        this.schema = schema;
        this.source = source;
        this.positions = new Map([...positions].filter(([t]) => schema.types.has(t)));
        this.selection = null;
        this.savedState = this.schemaState();
        this.history.reset();
        this.emit('change', {fit: true});
        this.emit('selection');
        this.emit('source');
    }

    /**
     * Mark the current schema as saved (to the given source).
     *
     * @param {Source} [source] - new source (Save as); default: the current one
     */
    markSaved(source = this.source){
        this.source = source;
        this.savedState = this.schemaState();
        this.emit('source');
    }

    /**
     * End an edit: record an undo step (if the document changed) and re-render.
     */
    changed(){
        // positions of types which no longer exist are dropped (renames are handled by renameType)
        for(const t of [...this.positions.keys()]) if(!this.schema.types.has(t)) this.positions.delete(t);
        if(this.selection && !this.selectionExists(this.selection)) this.select(null);
        this.history.record();
        this.emit('change');
    }

    /**
     * Run an edit of the schema and end it with ``changed()``; errors of the edit are passed on (the document is
     * unchanged by a failed edit of the model, whose operations check before they change anything).
     *
     * @param {function(Schema): *} edit
     * @returns {*} what the edit returns
     */
    edit(edit){
        const result = edit(this.schema);
        this.changed();
        return result;
    }

    /**
     * Positions of all types, placing those without one (see ``layoutTypes``); stored in ``positions``.
     *
     * @param {Map<string, {w: number, h: number}>} sizes - sizes of the type boxes
     * @param {Object} [options]
     * @param {boolean} [options.all=false] - place every type anew (View › Arrange)
     * @returns {Map<string, {x: number, y: number}>}
     */
    layout(sizes, {all = false} = {}){
        const before = JSON.stringify([...this.positions]);
        this.positions = layoutTypes(this.schema, this.positions, sizes, this.dagre, {all});
        if(JSON.stringify([...this.positions]) !== before){
            // arranging all is an edit of its own; placing new types completes the edit which added them
            if(all) this.history.record();
            else this.history.amend();
        }
        return this.positions;
    }

    /**
     * Move a type (after the user dragged it).
     *
     * @param {string} type
     * @param {{x: number, y: number}} position
     */
    setPosition(type, position){
        const old = this.positions.get(type);
        if(old && old.x === position.x && old.y === position.y) return;
        this.positions.set(type, {x: position.x, y: position.y});
        this.history.record();
    }

    // --- selection -------------------------------------------------------------------------------------------

    /**
     * @param {Selection} sel
     * @returns {boolean} whether the selected type (and attribute) exist
     */
    selectionExists(sel){
        const attrs = this.schema.types.get(sel.type);
        return !!attrs && (sel.attribute === null || attrs.has(sel.attribute));
    }

    /**
     * @param {?Selection} sel - type and attribute, or null for nothing
     */
    select(sel){
        const same = JSON.stringify(sel) === JSON.stringify(this.selection);
        this.selection = sel;
        if(!same) this.emit('selection');
    }

    // --- undo/redo -------------------------------------------------------------------------------------------

    undo(){
        this.history.undo();
    }

    redo(){
        this.history.redo();
    }
}
