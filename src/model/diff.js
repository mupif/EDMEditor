/**
 * Differences between two EDM schemas, for the review before a schema is saved to MuPIF DB.
 *
 * Replacing the schema of a database does not touch the stored entities, so some changes affect the data:
 * entities storing an attribute the new schema does not have can no longer be read, stored values are not
 * converted to a new unit, dtype or shape, stored links keep pointing to the entities of the former type.
 * ``diffSchemas`` lists the changes; ``changeImpact`` says what each of them does to stored data.
 *
 * A renamed type or attribute is a removal and an addition (the schema itself does not record renames).
 */

/** Keys of an attribute compared by the diff, in the order they are reported. */
export const DIFF_FIELDS = ['dtype', 'unit', 'shape', 'link', 'implicit', 'extra'];

/**
 * @typedef {Object} FieldChange
 * @property {string} field - one of DIFF_FIELDS
 * @property {*} from - value in the old schema
 * @property {*} to - value in the new schema
 */

/**
 * @typedef {Object} TypeDiff
 * @property {string} type - entity type present in both schemas
 * @property {string[]} added - attributes only in the new schema
 * @property {string[]} removed - attributes only in the old schema
 * @property {{attribute: string, changes: FieldChange[]}[]} changed - attributes whose definition changed
 */

/**
 * @typedef {Object} SchemaDiff
 * @property {string[]} addedTypes - types only in the new schema
 * @property {string[]} removedTypes - types only in the old schema
 * @property {TypeDiff[]} changedTypes - types in both schemas with different attributes (in the new order)
 */

/** @param {*} a @param {*} b @returns {boolean} whether two JSON values are equal (object key order ignored) */
function jsonEqual(a, b){
    const norm = x => Array.isArray(x) ? x.map(norm) :
        (x !== null && typeof x === 'object') ? Object.fromEntries(Object.keys(x).sort().map(k => [k, norm(x[k])])) : x;
    return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * Differences of two attributes (the dtype of links is not compared, it is ignored by MuPIF DB).
 *
 * @param {import('./Schema.js').Attribute} a - old
 * @param {import('./Schema.js').Attribute} b - new
 * @returns {FieldChange[]}
 */
export function diffAttributes(a, b){
    const changes = [];
    for(const field of DIFF_FIELDS){
        if(field === 'dtype' && a.isLink() && b.isLink()) continue;
        if(!jsonEqual(a[field], b[field])) changes.push({field, from: a[field], to: b[field]});
    }
    return changes;
}

/**
 * Differences between two schemas.
 *
 * @param {import('./Schema.js').Schema} oldSchema - e.g. the schema stored in the database
 * @param {import('./Schema.js').Schema} newSchema - e.g. the edited schema
 * @returns {SchemaDiff}
 */
export function diffSchemas(oldSchema, newSchema){
    const diff = {addedTypes: [], removedTypes: [], changedTypes: []};
    for(const type of newSchema.types.keys()) if(!oldSchema.types.has(type)) diff.addedTypes.push(type);
    for(const type of oldSchema.types.keys()) if(!newSchema.types.has(type)) diff.removedTypes.push(type);
    for(const [type, newAttrs] of newSchema.types){
        const oldAttrs = oldSchema.types.get(type);
        if(!oldAttrs) continue;
        const td = {type, added: [], removed: [], changed: []};
        for(const [name, attr] of newAttrs){
            const old = oldAttrs.get(name);
            if(!old) td.added.push(name);
            else{
                const changes = diffAttributes(old, attr);
                if(changes.length > 0) td.changed.push({attribute: name, changes});
            }
        }
        for(const name of oldAttrs.keys()) if(!newAttrs.has(name)) td.removed.push(name);
        if(td.added.length + td.removed.length + td.changed.length > 0) diff.changedTypes.push(td);
    }
    return diff;
}

/** @param {SchemaDiff} diff @returns {boolean} whether there is no difference */
export function isEmptyDiff(diff){
    return diff.addedTypes.length + diff.removedTypes.length + diff.changedTypes.length === 0;
}

/**
 * What a change does to the entities already stored in the database.
 *
 * @param {'removedType'|'removedAttribute'|FieldChange} change - a removed type or attribute, or a changed field
 * @returns {?string} explanation, or null if stored data are not affected
 */
export function changeImpact(change){
    if(change === 'removedType')
        return 'The stored entities of this type stay in the database, but cannot be read through the API.';
    if(change === 'removedAttribute')
        return 'Entities storing this attribute can no longer be read (the API refuses attributes not in the schema).';
    switch(change.field){
    case 'unit': return 'Stored values are not converted: they keep the unit they were written in; new values are converted to the new unit.';
    case 'dtype': return 'Stored values are not converted to the new type.';
    case 'shape': return 'Stored values keep their shape; writing them back must follow the new one.';
    case 'link': return (change.from === null || change.to === null) ?
        'Stored values and links are not converted between a value and a link.' :
        'Stored links keep pointing to entities of the former type.';
    case 'implicit': return 'Values are read with the new implicit keys.';
    default: return null;
    }
}
