/**
 * Review before a schema replaces the one stored in a MuPIF DB database.
 *
 * Replacing a schema does not touch the stored entities (see ``model/diff.js``). ``prepareSave`` collects what
 * the user must know before confirming:
 *
 * 1. the schema is valid: no error of the local validation, and MuPIF DB accepts it (``dry_run``, which also checks
 *    the units);
 * 2. whether the stored schema changed since it was loaded into the editor (someone else saved meanwhile);
 * 3. the changes against the stored schema, each with the number of stored entities it affects (from
 *    ``schema/usage``) and what it does to them; entities which are already unreadable (stored attributes not in
 *    the schema) and large entities, whose attributes are not counted, are noted.
 *
 * The module has no DOM dependency; the API client is passed in.
 */
import {Schema} from './model/Schema.js';
import {validateSchema} from './model/validate.js';
import {diffSchemas, changeImpact, isEmptyDiff} from './model/diff.js';

/**
 * @typedef {Object} ReviewItem
 * @property {'added'|'removed'|'changed'|'note'} kind
 * @property {string} type
 * @property {?string} attribute
 * @property {string} text - the change, e.g. ``unit: m → mm``
 * @property {?number} affected - stored entities concerned (null if not known or not applicable)
 * @property {?string} impact - what it does to them (null if nothing)
 * @property {boolean} danger - entities become unreadable or values are misinterpreted
 */

/**
 * @typedef {Object} SaveReview
 * @property {?string} refused - why the schema cannot be saved (local errors, or MuPIF DB refuses it); null if valid
 * @property {boolean} exists - whether the database has a schema already
 * @property {boolean} changedSinceLoad - the stored schema differs from the one loaded into the editor
 * @property {boolean} unchanged - the edited schema equals the stored one (nothing to save)
 * @property {ReviewItem[]} items
 */

/**
 * Canonical form of a schema for comparing what is stored: types and attributes in order, the keys of each
 * attribute sorted (MuPIF DB returns them in its own order, a file or the editor in the order they were written).
 *
 * @param {Schema} schema
 * @returns {string}
 */
export function storedState(schema){
    const doc = schema.toJSON();
    for(const attrs of Object.values(doc))
        for(const [name, item] of Object.entries(attrs))
            attrs[name] = Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]]));
    return JSON.stringify(doc);
}

/** @param {*} v @returns {string} a value of a schema key, for display */
function show(v){
    if(v === null) return '—';
    if(Array.isArray(v)) return v.length === 0 ? '[]' : `[${v.join(', ')}]`;
    if(typeof v === 'object') return Object.keys(v).length === 0 ? '{}' : JSON.stringify(v);
    return String(v);
}

/**
 * Prepare the review of saving *schema* to database *db*.
 *
 * @param {import('./api/MupifDbClient.js').MupifDbClient} client - logged in
 * @param {string} db - database name
 * @param {Schema} schema - the edited schema
 * @param {?string} loadedState - ``storedState`` of the schema as loaded from (or last saved to) this database, or
 *     null if it was not loaded from it
 * @returns {Promise<SaveReview>}
 */
export async function prepareSave(client, db, schema, loadedState){
    const review = {refused: null, exists: false, changedSinceLoad: false, unchanged: false, items: []};
    const errors = validateSchema(schema).filter(p => p.level === 'error');
    if(errors.length > 0){
        review.refused = `The schema has ${errors.length} problem${errors.length > 1 ? 's' : ''} MuPIF DB refuses: ` +
            errors.map(p => `${p.attribute === null ? p.type : `${p.type}.${p.attribute}`}: ${p.message}`).join(' ');
        return review;
    }
    try{
        await client.validateSchema(db, schema.toJSON());
    }catch(err){
        review.refused = `MuPIF DB refuses the schema: ${err.message}`;
        return review;
    }
    let stored = null;
    try{
        stored = Schema.fromJSON(await client.getSchema(db));
        review.exists = true;
    }catch(err){
        if(err.status !== 404) throw err;
    }
    if(!review.exists){
        review.changedSinceLoad = loadedState !== null;
        review.items = schema.typeNames().map(t => ({kind: 'added', type: t, attribute: null, text: 'new entity type',
            affected: null, impact: null, danger: false}));
        return review;
    }
    review.changedSinceLoad = loadedState !== null && loadedState !== storedState(stored);
    const diff = diffSchemas(stored, schema);
    review.unchanged = isEmptyDiff(diff);
    const usage = (await client.getUsage(db)).types ?? {};
    const count = (type, attribute) => usage[type]?.attributes?.[attribute] ?? null;
    const items = review.items;
    for(const t of diff.addedTypes) items.push({kind: 'added', type: t, attribute: null, text: 'new entity type', affected: null, impact: null, danger: false});
    for(const t of diff.removedTypes){
        const n = usage[t]?.entities ?? null;
        items.push({kind: 'removed', type: t, attribute: null, text: 'entity type removed', affected: n,
            impact: changeImpact('removedType'), danger: n > 0});
    }
    for(const td of diff.changedTypes){
        for(const a of td.added) items.push({kind: 'added', type: td.type, attribute: a, text: 'new attribute', affected: null, impact: null, danger: false});
        for(const a of td.removed){
            const n = count(td.type, a);
            items.push({kind: 'removed', type: td.type, attribute: a, text: 'attribute removed', affected: n,
                impact: changeImpact('removedAttribute'), danger: n > 0});
        }
        for(const {attribute, changes} of td.changed){
            const n = count(td.type, attribute);
            for(const c of changes){
                const impact = changeImpact(c);
                items.push({kind: 'changed', type: td.type, attribute, text: `${c.field}: ${show(c.from)} → ${show(c.to)}`,
                    affected: n, impact: n > 0 ? impact : null, danger: n > 0 && impact !== null && c.field !== 'implicit'});
            }
        }
    }
    for(const [t, u] of Object.entries(usage)){
        const unknown = Object.entries(u.unknownAttributes ?? {});
        if(unknown.length > 0)
            items.push({kind: 'note', type: t, attribute: null, affected: unknown.reduce((s, [, n]) => s + n, 0), danger: false,
                text: `stored attributes not in the schema: ${unknown.map(([a, n]) => `${a} (${n})`).join(', ')}`,
                impact: 'Entities storing them cannot be read now, and after saving unless the schema defines them.'});
        if(u.large > 0)
            items.push({kind: 'note', type: t, attribute: null, affected: u.large, danger: false,
                text: 'large entities (stored in GridFS)', impact: 'Their attributes are not counted above.'});
    }
    return review;
}
