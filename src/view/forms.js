/**
 * Text forms of attribute properties in the inspector: parsing what the user types, formatting what is shown.
 *
 * The module has no DOM dependency (tested in Node).
 */

/** Error in a value typed into a field. */
export class FieldError extends Error {
    /** @param {string} message - explanation shown at the field */
    constructor(message){
        super(message);
        this.name = 'FieldError';
    }
}

/**
 * @param {number[]} shape
 * @returns {string} e.g. ``-1, 3``; empty for a scalar
 */
export function formatShape(shape){
    return shape.join(', ');
}

/**
 * Parse a shape typed as dimensions separated by commas, spaces or ``×``/``x`` (e.g. ``3``, ``-1, 3``, ``3x3``).
 *
 * @param {string} text - empty for a scalar
 * @returns {number[]}
 * @throws {FieldError} if a dimension is not an integer
 */
export function parseShape(text){
    const parts = text.trim().replace(/^\[|\]$/g, '').split(/[\s,×x*]+/).filter(p => p !== '');
    return parts.map(p => {
        if(!/^[+-]?\d+$/.test(p)) throw new FieldError(`"${p}" is not an integer (dimensions are sizes, -1 for any size).`);
        return Number(p);
    });
}

/**
 * @param {Object<string,(string|number)>} implicit
 * @returns {string} one ``key: value`` per line
 */
export function formatImplicit(implicit){
    return Object.entries(implicit).map(([k, v]) => `${k}: ${v}`).join('\n');
}

/**
 * Parse implicit keys typed one ``key: value`` (or ``key = value``) per line; integer values become numbers.
 *
 * @param {string} text
 * @returns {Object<string,(string|number)>}
 * @throws {FieldError} for a line without a key and a value, or a repeated key
 */
export function parseImplicit(text){
    const out = {};
    for(const [i, raw] of text.split('\n').entries()){
        const line = raw.trim();
        if(line === '') continue;
        const m = /^([^:=]+?)\s*[:=]\s*(.*)$/.exec(line);
        if(!m || m[2] === '') throw new FieldError(`Line ${i + 1}: write "key: value".`);
        const key = m[1].trim();
        if(key in out) throw new FieldError(`Line ${i + 1}: key ${key} given twice.`);
        out[key] = /^-?\d+$/.test(m[2]) ? Number(m[2]) : m[2];
    }
    return out;
}

/**
 * Default name of a link attribute to a type: the type name with a lower-case first letter, plural ``s`` for a
 * list (``Segment`` → ``segment``/``segments``).
 *
 * @param {string} target - linked type
 * @param {boolean} list - whether it is a list of links
 * @returns {string}
 */
export function linkName(target, list){
    const base = target.charAt(0).toLowerCase() + target.slice(1);
    return list && !base.endsWith('s') ? base + 's' : base;
}
