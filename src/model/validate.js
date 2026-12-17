/**
 * Validation of an EDM schema, mirroring MuPIF DB.
 *
 * ``validateSchema`` reports two levels of problems:
 *
 * - **errors**: MuPIF DB refuses the schema (``ItemSchema`` and ``SchemaSchema`` in ``mupifDB/api/main.py``, and
 *   the checks of ``POST /api/EDM/{db}/schema``): unknown dtype, more than 5 dimensions, ``bytes`` with a shape,
 *   a link to an undefined type, a link with more than one dimension or with a unit or implicit keys, implicit
 *   values other than strings and integers, a ``meta`` attribute other than the automatic one, the reserved type
 *   names ``schema`` and ``blob``, names MongoDB cannot use as collection names;
 * - **warnings**: MuPIF DB accepts the schema, but it is probably not what was meant: names which the dot
 *   notation cannot address (not identifiers), dimensions other than ``-1`` (any size) and positive sizes, a unit
 *   of a non-numeric value, a dtype given to a link (ignored), keys unknown to MuPIF DB (ignored), an ``object``
 *   with a shape.
 *
 * Units are not checked here: they are astropy unit strings, which only the server can validate (a dry run of
 * saving the schema, see the API client).
 */
import {DTYPES, META} from './Schema.js';

/** Names the dot notation can address (``_parse_path`` of MuPIF DB). @type {RegExp} */
export const IDENTIFIER = /^[A-Za-z_][A-Za-z_0-9]*$/;

/** Entity type names MuPIF DB refuses (they collide with the schema collection and the file URLs). */
export const RESERVED_TYPES = ['schema', 'blob'];

/** Maximal number of dimensions of an attribute (``ItemSchema.shape``). */
export const MAX_DIMS = 5;

/** Numeric value types, the only ones with a unit. */
const NUMERIC = ['f', 'i', '?'];

/**
 * A problem found in a schema.
 *
 * @typedef {Object} Problem
 * @property {'error'|'warning'} level - errors make MuPIF DB refuse the schema
 * @property {string} type - entity type
 * @property {?string} attribute - attribute, or null for a problem of the type itself
 * @property {?string} field - key of the attribute concerned (``dtype``, ``shape``, ...) or ``name``; null if none
 * @property {string} message - explanation for the user
 */

/**
 * Problems of a collection or attribute name.
 *
 * @param {string} name
 * @param {string} what - 'entity type' or 'attribute'
 * @param {function(string, ?string, string):void} report - report(level, field, message)
 */
function checkName(name, what, report){
    if(name === '') report('error', 'name', `The ${what} has no name.`);
    else if(what === 'entity type' && (name.includes('$') || name.startsWith('system.') || name.includes('\0')))
        report('error', 'name', `"${name}" cannot be the name of a MongoDB collection ($, \\0 and a "system." prefix are not allowed).`);
    else if(!IDENTIFIER.test(name))
        report('warning', 'name', `"${name}" is not an identifier (letters, digits and _, not starting with a digit): paths in dot notation cannot address it.`);
}

/**
 * Validate a schema.
 *
 * @param {import('./Schema.js').Schema} schema
 * @returns {Problem[]} the problems, in the order of types and attributes
 */
export function validateSchema(schema){
    const problems = [];
    for(const [type, attrs] of schema.types){
        const reportType = (level, field, message) => problems.push({level, type, attribute: null, field, message});
        checkName(type, 'entity type', reportType);
        if(RESERVED_TYPES.includes(type))
            reportType('error', 'name', `"${type}" is reserved by MuPIF DB (${RESERVED_TYPES.join(', ')}).`);
        for(const [name, attr] of attrs){
            const report = (level, field, message) => problems.push({level, type, attribute: name, field, message});
            if(name === META){
                report('error', 'name', `"${META}" is added to every entity type by MuPIF DB and cannot be defined.`);
                continue;
            }
            checkName(name, 'attribute', report);
            if(attr.shape.length > MAX_DIMS)
                report('error', 'shape', `At most ${MAX_DIMS} dimensions (${attr.shape.length} given).`);
            if(attr.shape.some(d => d !== -1 && d <= 0))
                report('warning', 'shape', 'Dimensions are sizes (positive) or -1 for any size; other values mean any size.');
            if(Object.keys(attr.extra).length > 0)
                report('warning', null, `Unknown keys, ignored by MuPIF DB: ${Object.keys(attr.extra).join(', ')}.`);
            for(const [k, v] of Object.entries(attr.implicit))
                if(typeof v !== 'string' && !Number.isInteger(v))
                    report('error', 'implicit', `Implicit value of ${k} must be a string or an integer.`);
            if(attr.isLink()){
                if(!schema.types.has(attr.link))
                    report('error', 'link', `Links to the undefined entity type "${attr.link}".`);
                if(attr.shape.length > 1)
                    report('error', 'shape', 'A link is a single entity (shape []) or a list of entities (one dimension, e.g. [-1]).');
                if(attr.unit !== null)
                    report('error', 'unit', 'A link has no unit.');
                if(Object.keys(attr.implicit).length > 0)
                    report('error', 'implicit', 'A link has no implicit keys.');
                if(attr.dtype !== 'f')
                    report('warning', 'dtype', 'The dtype of a link is ignored.');
                continue;
            }
            if(!DTYPES.includes(attr.dtype))
                report('error', 'dtype', `Unknown dtype "${attr.dtype}" (one of ${DTYPES.join(', ')}).`);
            if(attr.dtype === 'bytes' && attr.shape.length > 0)
                report('error', 'shape', 'Bytes have no shape.');
            if(attr.dtype === 'object' && attr.shape.length > 0)
                report('warning', 'shape', 'A JSON object has no shape (it is stored as given).');
            if(attr.unit !== null && DTYPES.includes(attr.dtype) && !NUMERIC.includes(attr.dtype))
                report('warning', 'unit', `Only numeric values have a unit (this is ${attr.dtype}); it is ignored.`);
            if(attr.unit === '')
                report('warning', 'unit', 'Empty unit: leave the unit out for a dimensionless value.');
        }
    }
    return problems;
}

/**
 * @param {Problem[]} problems
 * @returns {boolean} whether any of them is an error
 */
export function hasErrors(problems){
    return problems.some(p => p.level === 'error');
}
