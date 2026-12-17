/**
 * Inspector: the sidebar showing and editing the selected item.
 *
 * - Nothing selected: a summary of the schema, *Add entity type*, and the list of problems found by the validation
 *   (clicking one selects its item).
 * - A type: its name, its attributes (click to select, move up/down, delete), adding a value attribute or a link
 *   to another type, the links pointing to it, deleting it.
 * - An attribute: its name and kind (value or link); for a value its dtype, shape, unit and implicit keys; for a
 *   link the linked type and the shape (empty for one entity, -1 for a list); keys unknown to MuPIF DB; moving and
 *   deleting it; its problems.
 *
 * Model -> view: the panel holds no state of its own; it is rebuilt on the editor's ``change`` and ``selection``
 * events (deferred to the next turn of the event loop), keeping the keyboard focus on the same field, so that Tab
 * moves between fields as usual. View -> model: fields are applied when committed (Enter, or leaving the field;
 * choices at once) through the actions of ``actions.js``. A value which cannot be applied stays in the field, marked,
 * with the reason below it.
 */
import {DTYPES, DTYPE_LABELS} from '../model/Schema.js';
import {validateSchema} from '../model/validate.js';
import {describeType} from './describe.js';
import {parseShape, formatShape, parseImplicit, formatImplicit} from './forms.js';
import * as actions from '../actions.js';

export class Inspector{
    /**
     * @param {import('../EdmEditor.js').EdmEditor} editor
     * @param {HTMLElement} el - the sidebar element
     * @param {Object} options
     * @param {function(string): boolean} options.confirm - asks the user to confirm (message)
     */
    constructor(editor, el, {confirm}){
        this.editor = editor;
        this.el = el;
        this.confirm = confirm;
        /** Values typed into fields which could not be applied, with the reason: field key → {value, message}. */
        this.rejected = new Map();
        this.pending = false;
        editor.on('change', () => this.refresh());
        editor.on('selection', () => { this.rejected.clear(); this.refresh(); });
        this.render();
    }

    /** Rebuild the panel at the next turn of the event loop (once for several events). */
    refresh(){
        if(this.pending) return;
        this.pending = true;
        setTimeout(() => { this.pending = false; this.render(); });
    }

    /** Rebuild the panel now, keeping the focus on the same field. */
    render(){
        const focused = document.activeElement?.dataset?.field ?? null;
        this.el.replaceChildren();
        const sel = this.editor.selection;
        if(sel === null) this.renderSchema();
        else if(sel.attribute === null) this.renderType(sel.type);
        else this.renderAttribute(sel.type, sel.attribute);
        if(focused !== null) this.el.querySelector(`[data-field="${CSS.escape(focused)}"]`)?.focus();
    }

    // --- building blocks -------------------------------------------------------------------------------------

    /**
     * @param {string} tag
     * @param {Object} [props] - properties of the element (className, textContent, ...)
     * @param {...(Node|string)} children
     * @returns {HTMLElement}
     */
    h(tag, props = {}, ...children){
        const el = Object.assign(document.createElement(tag), props);
        el.append(...children);
        return el;
    }

    /**
     * @param {string} title - heading; empty for none
     * @param {?string} [subtitle]
     * @returns {HTMLElement} a new section of the panel
     */
    section(title, subtitle = null){
        const s = this.h('section', {className: 'insp-section'});
        if(title) s.append(this.h('h3', {textContent: title}));
        if(subtitle) s.append(this.h('p', {className: 'insp-sub', textContent: subtitle}));
        this.el.append(s);
        return s;
    }

    /**
     * Commit a field: apply it; if it fails, keep the typed value with the reason and show them.
     *
     * @param {string} key - field key
     * @param {string} value - typed value
     * @param {function(string): void} apply
     */
    commit(key, value, apply){
        try{
            apply(value);
            this.rejected.delete(key);
        }catch(err){
            this.rejected.set(key, {value, message: err.message});
        }
        this.refresh();
    }

    /**
     * A labelled text field (or text area) applied when committed.
     *
     * @param {HTMLElement} parent
     * @param {string} key - field key (unique in the panel)
     * @param {string} label
     * @param {string} value - current value
     * @param {function(string): void} apply - applies a committed value (throws to reject it)
     * @param {Object} [options]
     * @param {boolean} [options.multiline=false]
     * @param {string} [options.placeholder]
     * @param {string} [options.hint] - help text below the field
     * @returns {HTMLInputElement|HTMLTextAreaElement}
     */
    textField(parent, key, label, value, apply, {multiline = false, placeholder = '', hint = ''} = {}){
        const rejected = this.rejected.get(key);
        const input = this.h(multiline ? 'textarea' : 'input', {value: rejected ? rejected.value : value, placeholder});
        if(!multiline) input.type = 'text';
        else input.rows = 3;
        input.dataset.field = key;
        input.spellcheck = false;
        input.addEventListener('change', () => this.commit(key, input.value, apply));
        if(!multiline) input.addEventListener('keydown', evt => { if(evt.key === 'Enter') input.blur(); });
        const row = this.h('label', {className: 'insp-field' + (rejected ? ' invalid' : '')}, this.h('span', {textContent: label}), input);
        if(rejected) row.append(this.h('small', {className: 'insp-error', textContent: rejected.message}));
        else if(hint) row.append(this.h('small', {className: 'insp-hint', textContent: hint}));
        parent.append(row);
        return input;
    }

    /**
     * A labelled choice applied at once.
     *
     * @param {HTMLElement} parent
     * @param {string} key
     * @param {string} label
     * @param {[string, string][]} options - (value, label) pairs
     * @param {string} value
     * @param {function(string): void} apply
     * @returns {HTMLSelectElement}
     */
    choiceField(parent, key, label, options, value, apply){
        const select = this.h('select');
        for(const [v, text] of options) select.append(this.h('option', {value: v, textContent: text, selected: v === value}));
        select.dataset.field = key;
        select.addEventListener('change', () => this.commit(key, select.value, apply));
        parent.append(this.h('label', {className: 'insp-field'}, this.h('span', {textContent: label}), select));
        return select;
    }

    /**
     * @param {HTMLElement} parent
     * @param {string} text
     * @param {function(): void} action
     * @param {Object} [options]
     * @param {string} [options.className]
     * @param {string} [options.title]
     * @param {boolean} [options.disabled]
     * @returns {HTMLButtonElement}
     */
    button(parent, text, action, {className = '', title = '', disabled = false} = {}){
        const b = this.h('button', {textContent: text, className, title, disabled});
        b.addEventListener('click', () => {
            try{ action(); }catch(err){ this.rejected.set('_action', {value: '', message: err.message}); this.refresh(); }
        });
        parent.append(b);
        return b;
    }

    /**
     * List of problems (clickable: selects their item).
     *
     * @param {HTMLElement} parent
     * @param {import('../model/validate.js').Problem[]} problems
     * @param {boolean} [withPlace=true] - show the type and attribute of each problem
     */
    problemList(parent, problems, withPlace = true){
        if(problems.length === 0) return;
        const ul = this.h('ul', {className: 'insp-problems'});
        for(const p of [...problems].sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1))){
            const place = p.attribute === null ? p.type : `${p.type}.${p.attribute}`;
            const li = this.h('li', {className: p.level, title: p.level === 'error' ? 'MuPIF DB refuses the schema' : 'MuPIF DB accepts it'},
                this.h('b', {textContent: p.level === 'error' ? 'Error' : 'Warning'}), ' ',
                withPlace ? this.h('a', {href: '#', textContent: place}) : '', withPlace ? ': ' : '', p.message);
            li.querySelector('a')?.addEventListener('click', evt => {
                evt.preventDefault();
                this.editor.select({type: p.type, attribute: p.attribute});
            });
            ul.append(li);
        }
        parent.append(ul);
    }

    /** Error of the last button action, if any (shown once). */
    actionError(parent){
        const rejected = this.rejected.get('_action');
        if(!rejected) return;
        parent.append(this.h('p', {className: 'insp-error', textContent: rejected.message}));
        this.rejected.delete('_action');
    }

    /**
     * A clickable reference to a type or attribute.
     *
     * @param {string} text
     * @param {string} type
     * @param {?string} attribute
     * @returns {HTMLAnchorElement}
     */
    ref(text, type, attribute){
        const a = this.h('a', {href: '#', textContent: text});
        a.addEventListener('click', evt => { evt.preventDefault(); this.editor.select({type, attribute}); });
        return a;
    }

    // --- views -----------------------------------------------------------------------------------------------

    /** Nothing selected: summary, adding a type, problems. */
    renderSchema(){
        const {schema} = this.editor;
        let nAttrs = 0, nLinks = 0;
        for(const attrs of schema.types.values()) for(const a of attrs.values()){ nAttrs++; if(a.isLink()) nLinks++; }
        const s = this.section('Schema', `${schema.types.size} entity types, ${nAttrs - nLinks} values, ${nLinks} links`);
        const buttons = this.h('div', {className: 'insp-buttons'});
        s.append(buttons);
        this.button(buttons, 'Add entity type', () => actions.addType(this.editor), {className: 'primary'});
        this.actionError(s);
        s.append(this.h('p', {className: 'insp-hint', textContent:
            'Click a type, an attribute row or a link to edit it. Right-click the canvas or a type for more actions. ' +
            'Drag from the + of a type onto another type to add a link; drag from the dot of a link row to change its target.'}));
        const problems = validateSchema(schema);
        const p = this.section('Problems', problems.length === 0 ? 'None: MuPIF DB accepts this schema (units are checked when saving to it).' : null);
        this.problemList(p, problems);
    }

    /**
     * A type: name, attributes, adding attributes and links, incoming links, deleting.
     *
     * @param {string} type
     */
    renderType(type){
        const {schema} = this.editor;
        const s = this.section('Entity type');
        this.textField(s, `type:${type}:name`, 'Name', type, v => actions.rename(this.editor, type, null, v.trim()));

        const a = this.section('Attributes');
        const rows = describeType(schema, type);
        if(rows.length === 0) a.append(this.h('p', {className: 'insp-hint', textContent: 'No attributes yet.'}));
        const table = this.h('ul', {className: 'insp-attrs'});
        rows.forEach((row, i) => {
            const li = this.h('li', {className: row.link ? 'link' : ''}, this.ref(row.text, type, row.name));
            const tools = this.h('span', {className: 'insp-tools'});
            this.button(tools, '↑', () => actions.moveAttribute(this.editor, type, row.name, -1), {title: 'Move up', disabled: i === 0});
            this.button(tools, '↓', () => actions.moveAttribute(this.editor, type, row.name, 1), {title: 'Move down', disabled: i === rows.length - 1});
            this.button(tools, '✕', () => actions.deleteItem(this.editor, type, row.name, this.confirm), {title: 'Delete', className: 'danger'});
            li.append(tools);
            table.append(li);
        });
        a.append(table);
        const add = this.h('div', {className: 'insp-buttons'});
        a.append(add);
        this.button(add, 'Add value', () => actions.addValueAttribute(this.editor, type));
        const target = this.h('select', {title: 'Linked type'});
        for(const t of schema.typeNames()) target.append(this.h('option', {value: t, textContent: t}));
        const list = this.h('input', {type: 'checkbox', title: 'A list of links'});
        this.button(add, 'Add link to', () => actions.addLink(this.editor, type, target.value, list.checked));
        add.append(target, this.h('label', {className: 'insp-check'}, list, ' list'));
        this.actionError(a);

        const incoming = schema.incomingLinks(type);
        const l = this.section('Linked from', incoming.length === 0 ? 'No links point to this type.' : null);
        if(incoming.length > 0){
            const ul = this.h('ul', {className: 'insp-plain'});
            for(const link of incoming) ul.append(this.h('li', {}, this.ref(`${link.type}.${link.attribute}`, link.type, link.attribute)));
            l.append(ul);
        }
        const problems = validateSchema(schema).filter(p => p.type === type);
        if(problems.length > 0) this.problemList(this.section('Problems'), problems);
        const d = this.section('');
        this.button(d, 'Delete entity type', () => actions.deleteItem(this.editor, type, null, this.confirm), {className: 'danger'});
    }

    /**
     * An attribute: name, kind, value or link properties, unknown keys, moving, deleting, problems.
     *
     * @param {string} type
     * @param {string} name
     */
    renderAttribute(type, name){
        const {schema} = this.editor;
        const attr = schema.attribute(type, name);
        const s = this.section('Attribute');
        s.querySelector('h3').append(' of ', this.ref(type, type, null));
        const key = `attr:${type}.${name}`;
        this.textField(s, `${key}:name`, 'Name', name, v => actions.rename(this.editor, type, name, v.trim()));
        this.choiceField(s, `${key}:kind`, 'Kind', [['value', 'Value'], ['link', 'Link to an entity type']],
            attr.isLink() ? 'link' : 'value',
            v => actions.setLinkTarget(this.editor, type, name, v === 'link' ? (attr.link ?? type) : null));
        if(attr.isLink()){
            this.choiceField(s, `${key}:link`, 'Linked type', schema.typeNames().map(t => [t, t]),
                attr.link, v => actions.setLinkTarget(this.editor, type, name, v));
            this.textField(s, `${key}:shape`, 'Shape', formatShape(attr.shape),
                v => actions.updateAttribute(this.editor, type, name, {shape: parseShape(v)}),
                {placeholder: 'one entity', hint: 'Empty: one entity; -1: a list of any length; a number: a list of that length.'});
        }else{
            this.choiceField(s, `${key}:dtype`, 'Type', DTYPES.map(d => [d, `${DTYPE_LABELS[d]} (${d})`]),
                attr.dtype, v => actions.updateAttribute(this.editor, type, name, {dtype: v}));
            this.textField(s, `${key}:shape`, 'Shape', formatShape(attr.shape),
                v => actions.updateAttribute(this.editor, type, name, {shape: parseShape(v)}),
                {placeholder: 'scalar', hint: 'Dimensions separated by commas, -1 for any size, e.g. "3" or "-1, 3"; empty: a scalar.'});
            this.textField(s, `${key}:unit`, 'Unit', attr.unit ?? '',
                v => actions.updateAttribute(this.editor, type, name, {unit: v.trim() === '' ? null : v.trim()}),
                {placeholder: 'dimensionless', hint: 'An astropy unit, e.g. m, kN*m, kg/m3; MuPIF DB checks it when the schema is saved to it.'});
            this.textField(s, `${key}:implicit`, 'Implicit keys', formatImplicit(attr.implicit),
                v => actions.updateAttribute(this.editor, type, name, {implicit: parseImplicit(v)}),
                {multiline: true, placeholder: 'key: value', hint: 'Constant keys added to the value when it is read, one "key: value" per line.'});
        }
        const extra = Object.keys(attr.extra);
        if(extra.length > 0){
            const e = this.section('Other keys', 'Kept in files; ignored by MuPIF DB.');
            const ul = this.h('ul', {className: 'insp-plain'});
            for(const k of extra){
                const li = this.h('li', {}, this.h('code', {textContent: `${k}: ${JSON.stringify(attr.extra[k])}`}), ' ');
                this.button(li, 'Remove', () => {
                    const rest = {...attr.extra};
                    delete rest[k];
                    actions.updateAttribute(this.editor, type, name, {extra: rest});
                }, {className: 'danger'});
                ul.append(li);
            }
            e.append(ul);
        }
        const problems = validateSchema(schema).filter(p => p.type === type && p.attribute === name);
        if(problems.length > 0) this.problemList(this.section('Problems'), problems, false);
        const d = this.section('');
        const buttons = this.h('div', {className: 'insp-buttons'});
        d.append(buttons);
        const names = [...schema.attributes(type).keys()];
        this.button(buttons, 'Move up', () => actions.moveAttribute(this.editor, type, name, -1), {disabled: names[0] === name});
        this.button(buttons, 'Move down', () => actions.moveAttribute(this.editor, type, name, 1), {disabled: names.at(-1) === name});
        this.button(buttons, 'Delete attribute', () => actions.deleteItem(this.editor, type, name, this.confirm), {className: 'danger'});
        this.actionError(d);
    }
}
