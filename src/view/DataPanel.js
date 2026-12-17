/**
 * Data inspection: the "Data" tab of the sidebar, showing the entities stored in the database the schema was opened
 * from. Read-only (``DataReader``), and nothing is requested unless the user asks: selecting a type only offers the
 * actions; each listing, count, query or check is a button.
 *
 * - nothing selected: *Check data against schema* (``schema/usage``): stored attributes the schema does not have
 *   (those entities are unreadable), collections with data but no type, large entities; the types concerned are
 *   marked on the canvas;
 * - a type selected: *Load entities* (one page at a time, with the execution which created each), *Count* (entities
 *   and entities per attribute), *Find* (a MongoDB filter, IDs listed);
 * - an entity (clicked in a list): its values, its links as clickable chips (opening the linked entity; *Back*
 *   returns), its metadata, a link to DT Explorer, and a dot-notation *path* evaluated from it.
 */
import {describeEntity, shortId, explorerUrl, parseFilter} from '../data/format.js';
import {h} from './Dialogs.js';

/** Entities per page of a list. */
const PAGE_SIZE = 20;

export class DataPanel{
    /**
     * @param {import('../EdmEditor.js').EdmEditor} editor
     * @param {HTMLElement} el - the tab's element
     * @param {Object} options
     * @param {function(): ?import('../api/DataReader.js').DataReader} options.reader - the reader of the opened
     *     database (null if the schema is not from a database or not logged in)
     * @param {function(?Object): void} options.onUsage - called with the usage of the stored data (data check or
     *     count; null: cleared), to show the counts and problems on the canvas
     * @param {function(?string): void} [options.onInspect] - called with the type of the entity shown (null: none),
     *     to outline it on the canvas
     */
    constructor(editor, el, {reader, onUsage, onInspect = null}){
        this.editor = editor;
        this.el = el;
        this.getReader = reader;
        this.onUsage = onUsage;
        this.onInspect = onInspect;
        /** Type reported to onInspect last. @type {?string} */
        this.inspected = null;
        this.reset();
        editor.on('selection', () => {
            // selecting another type (e.g. clicking its box) leaves the entity shown and shows that type
            const top = this.stack.at(-1);
            if(top && this.editor.selection?.type !== top.type) this.stack = [];
            this.render();
        });
        editor.on('source', () => { this.reset(); this.render(); });
        this.render();
    }

    /** Forget everything loaded (another schema or database). */
    reset(){
        /** Per type: {page, data, count, found, error}. @type {Map<string, Object>} */
        this.byType = new Map();
        /** Opened entities, the last one shown ({type, id, data, error, pathResult}). @type {Object[]} */
        this.stack = [];
        /** The data check: its result (``schema/usage``), error and progress. */
        this.check = {usage: null, error: null, busy: false};
        this.onUsage?.(null);
    }

    /** @param {string} type @returns {Object} the loaded state of a type */
    state(type){
        if(!this.byType.has(type)) this.byType.set(type, {page: 0, data: null, count: null, found: null, error: null, filter: ''});
        return this.byType.get(type);
    }

    /**
     * Run a request of the user, showing errors in the panel.
     *
     * @param {Object} target - where to store the error (``error`` key)
     * @param {function(): Promise<void>} action
     */
    async run(target, action){
        target.error = null;
        target.busy = true;
        this.render();
        try{ await action(); }catch(err){ target.error = err.message; }
        target.busy = false;
        this.render();
    }

    // --- rendering -------------------------------------------------------------------------------------------

    render(){
        const top = this.stack.at(-1)?.type ?? null;
        if(top !== this.inspected){
            this.inspected = top;
            this.onInspect?.(top);
        }
        this.el.replaceChildren();
        const reader = this.getReader();
        if(!reader){
            this.el.append(h('section', {className: 'insp-section'}, h('h3', {textContent: 'Data'}),
                h('p', {className: 'insp-hint', textContent: 'The stored entities can be inspected for a schema opened from MuPIF DB (File › Open from MuPIF DB). Read-only.'})));
            return;
        }
        if(this.stack.length > 0) return this.renderEntity(reader);
        const sel = this.editor.selection;
        if(sel === null || !this.editor.schema.types.has(sel.type)) this.renderDatabase(reader);
        else this.renderType(reader, sel.type);
    }

    /**
     * @param {string} title
     * @param {?string} [sub]
     * @returns {HTMLElement} a section appended to the panel
     */
    section(title, sub = null){
        const s = h('section', {className: 'insp-section'});
        if(title) s.append(h('h3', {textContent: title}));
        if(sub) s.append(h('p', {className: 'insp-sub', textContent: sub}));
        this.el.append(s);
        return s;
    }

    /** @param {HTMLElement} parent @param {string} label @param {function(): void} action @param {Object} [props] */
    button(parent, label, action, props = {}){
        const b = h('button', {textContent: label, ...props});
        b.addEventListener('click', action);
        parent.append(b);
        return b;
    }

    /** @param {HTMLElement} parent @param {?string} error */
    error(parent, error){
        if(error) parent.append(h('p', {className: 'insp-error', textContent: error}));
    }

    /**
     * A clickable entity ID (opens the entity).
     *
     * @param {string} type
     * @param {string} id
     * @returns {HTMLElement}
     */
    entityChip(type, id){
        const chip = h('a', {href: '#', className: 'entity-chip', textContent: `${type} ${shortId(id)}`, title: `${type} ${id}`});
        chip.addEventListener('click', evt => { evt.preventDefault(); this.openEntity(type, id); });
        return chip;
    }

    /** Nothing selected: the database and the data check. */
    renderDatabase(reader){
        const s = this.section(`Data of ${reader.db}`, 'Read-only. Select an entity type to list or find its stored entities.');
        const buttons = h('div', {className: 'insp-buttons'});
        s.append(buttons);
        const check = this.check;
        this.button(buttons, check.usage ? 'Check again' : 'Check data against schema', () => this.run(check, async () => {
            check.usage = await reader.usage();
            this.onUsage?.(check.usage);
        }), {disabled: check.busy});
        this.error(s, check.error);
        if(!check.usage) return;
        const types = check.usage.types ?? {};
        const unknown = Object.entries(types).filter(([, u]) => Object.keys(u.unknownAttributes ?? {}).length > 0);
        const large = Object.entries(types).filter(([, u]) => u.large > 0);
        const others = Object.entries(check.usage.collectionsWithoutType ?? {});
        const total = Object.values(types).reduce((n, u) => n + u.entities, 0);
        s.append(h('p', {textContent: `${total} entities in ${Object.keys(types).length} types.`}));
        if(unknown.length + others.length === 0) s.append(h('p', {className: 'insp-hint', textContent: 'The stored data match the schema.'}));
        const list = h('ul', {className: 'insp-problems'});
        for(const [t, u] of unknown)
            list.append(h('li', {className: 'error'}, h('b', {textContent: t}),
                `: stored attributes not in the schema: ${Object.entries(u.unknownAttributes).map(([a, n]) => `${a} (${n} entities)`).join(', ')} — these entities cannot be read.`));
        for(const [c, n] of others)
            list.append(h('li', {className: 'warning'}, h('b', {textContent: c}), `: ${n} stored documents, but no entity type ${c} in the schema.`));
        for(const [t, u] of large)
            list.append(h('li', {className: 'warning'}, h('b', {textContent: t}), `: ${u.large} large entities (stored in GridFS), their attributes are not checked.`));
        s.append(list);
    }

    /** A type selected: list, count, find. */
    renderType(reader, type){
        const st = this.state(type);
        const s = this.section(`Entities of ${type}`, `${reader.db} — read-only`);
        const buttons = h('div', {className: 'insp-buttons'});
        s.append(buttons);
        const load = page => this.run(st, async () => {
            st.data = await reader.listEntities(type, page, PAGE_SIZE);
            st.page = page;
        });
        this.button(buttons, st.data ? 'Reload' : 'Load entities', () => load(st.page || 1), {disabled: !!st.busy});
        this.button(buttons, 'Count', () => this.run(st, async () => {
            const usage = await reader.usage();
            st.count = usage.types?.[type] ?? null;
            this.onUsage?.(usage);
        }), {disabled: !!st.busy});
        this.error(s, st.error);
        if(st.count){
            const c = st.count;
            const p = h('p', {className: 'data-count'}, `${c.entities} entities`, c.large ? ` (${c.large} large)` : '', '. Stored attributes: ',
                Object.entries(c.attributes).map(([a, n]) => `${a} ${n}`).join(', ') || 'none');
            if(Object.keys(c.unknownAttributes ?? {}).length > 0)
                p.append(h('span', {className: 'insp-error', textContent: ` Not in the schema: ${Object.entries(c.unknownAttributes).map(([a, n]) => `${a} ${n}`).join(', ')}.`}));
            s.append(p);
        }
        if(st.data){
            const {collection, pagination} = st.data;
            const pages = Math.max(1, Math.ceil(pagination.totalCount / pagination.pageSize));
            s.append(h('p', {className: 'insp-sub', textContent: `${pagination.totalCount} entities, page ${pagination.page} of ${pages}`}));
            const table = h('table', {className: 'data-table'}, h('thead', {}, h('tr', {}, ...['Entity', 'Created by', 'Date'].map(t => h('th', {textContent: t})))));
            const tbody = h('tbody');
            for(const e of collection)
                tbody.append(h('tr', {}, h('td', {}, this.entityChip(type, e.id)), h('td', {textContent: e.executionId ? shortId(e.executionId) : '—', title: e.executionId ?? ''}),
                    h('td', {textContent: e.createdDate ? String(e.createdDate).slice(0, 19).replace('T', ' ') : ''})));
            table.append(tbody);
            s.append(table);
            const pager = h('div', {className: 'insp-buttons'});
            this.button(pager, '‹ Previous', () => load(st.page - 1), {disabled: st.page <= 1 || !!st.busy});
            this.button(pager, 'Next ›', () => load(st.page + 1), {disabled: st.page >= pages || !!st.busy});
            s.append(pager);
        }
        const f = this.section('Find', 'A MongoDB query on the stored entities, e.g. {"name.value": "mat0"} or {"meta.execution": "…"}.');
        const input = h('textarea', {rows: 2, value: st.filter, spellcheck: false, className: 'data-filter'});
        input.dataset.field = `find:${type}`;
        input.addEventListener('input', () => { st.filter = input.value; });
        f.append(input);
        const fb = h('div', {className: 'insp-buttons'});
        this.button(fb, 'Find', () => this.run(st, async () => {
            st.found = await reader.find(type, parseFilter(st.filter));
        }), {disabled: !!st.busy});
        f.append(fb);
        if(st.found){
            f.append(h('p', {className: 'insp-sub', textContent: `${st.found.length} found`}));
            const ul = h('div', {className: 'data-chips'});
            for(const id of st.found.slice(0, 200)) ul.append(this.entityChip(type, id));
            f.append(ul);
        }
    }

    /**
     * Open an entity (pushed on the Back stack) and load it.
     *
     * @param {string} type
     * @param {string} id
     */
    openEntity(type, id){
        const entry = {type, id, data: null, error: null, path: '', pathResult: null, pathError: null};
        this.stack.push(entry);
        this.run(entry, async () => { entry.data = await this.getReader().getEntity(type, id); });
    }

    /** An entity: values, links, metadata, visualizer, path query. */
    renderEntity(reader){
        const e = this.stack.at(-1);
        const s = this.section('');
        const nav = h('div', {className: 'insp-buttons'});
        this.button(nav, `‹ Back${this.stack.length > 1 ? '' : ' to the list'}`, () => { this.stack.pop(); this.render(); });
        nav.append(h('a', {href: explorerUrl(reader.client.apiUrl, reader.db, e.type, e.id), target: '_blank', rel: 'noopener',
            textContent: 'Open in DT Explorer', title: 'Explore the graph of this entity (opens a new tab)'}));
        s.append(nav, h('h3', {textContent: `${e.type} `}, h('code', {textContent: e.id})));
        if(e.busy) s.append(h('p', {className: 'insp-hint', textContent: 'Loading…'}));
        this.error(s, e.error);
        if(!e.data) return;
        const table = h('table', {className: 'data-table entity'});
        for(const row of describeEntity(this.editor.schema, e.type, e.data)){
            const cell = h('td', {className: row.kind, title: row.full});
            if(row.kind === 'link') for(const l of row.links) cell.append(this.entityChip(l.type, l.id), ' ');
            else cell.textContent = row.text;
            if(row.kind === 'unknown') cell.append(h('small', {className: 'insp-error', textContent: ' not in the schema'}));
            table.append(h('tr', {}, h('th', {textContent: row.name}), cell));
        }
        s.append(table);
        const meta = e.data.meta ?? {};
        const m = this.section('Metadata');
        const dl = h('table', {className: 'data-table'});
        for(const [k, v] of Object.entries(meta)){
            if(k === 'id' || k === 'type') continue;
            dl.append(h('tr', {}, h('th', {textContent: k}), h('td', {textContent: typeof v === 'string' ? v : JSON.stringify(v)})));
        }
        if(dl.children.length === 0) m.append(h('p', {className: 'insp-hint', textContent: 'None (no execution, tags or other metadata).'}));
        else m.append(dl);
        const p = this.section('Path', 'Dot notation from this entity, e.g. beam.length or csState[:].bendingMoment.');
        const input = h('input', {type: 'text', value: e.path, spellcheck: false, className: 'data-path', placeholder: 'path'});
        input.dataset.field = 'path';
        input.addEventListener('input', () => { e.path = input.value; });
        const go = () => this.run(e, async () => {
            e.pathError = null;
            try{ e.pathResult = await reader.getPath(e.type, e.id, e.path); }catch(err){ e.pathResult = null; e.pathError = err.message; }
        });
        input.addEventListener('keydown', evt => { if(evt.key === 'Enter') go(); });
        p.append(input);
        const pb = h('div', {className: 'insp-buttons'});
        this.button(pb, 'Evaluate', go);
        p.append(pb);
        this.error(p, e.pathError);
        if(e.pathResult !== null) p.append(h('pre', {className: 'data-json', textContent: JSON.stringify(e.pathResult, null, 1)}));
    }
}
