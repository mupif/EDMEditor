/**
 * What an entity type shows on the canvas, and the size of its box.
 *
 * Every type is a box with a header (the type name) and one row per attribute, in the notation of the
 * ``schema/graphviz`` output of MuPIF DB: ``name: dtype[shape] (unit)`` for a value, ``name[shape] → Type`` for a
 * link. Links leave the box from a port at the right end of their row and end at the header of the linked type. A
 * collapsed type shows its links and one summary row for its values.
 *
 * The module has no DOM dependency: text widths come from a measuring function given by the caller (the canvas
 * measures with the browser's text metrics, the tests with an estimate).
 */

/** Geometry of a type box (canvas units). */
export const BOX = {
    HEADER_H: 26,   // height of the header with the type name
    ROW_H: 18,      // height of one attribute row
    PAD: 10,        // horizontal padding of texts
    BOTTOM: 6,      // space below the last row
    MIN_W: 150,     // minimal width
    GRID: 10,       // sizes are rounded up to multiples of the grid
    FONT: 11,       // font size of the rows
    TITLE_FONT: 12, // font size of the header (bold)
    PORT_R: 5,      // radius of the link ports
    TOGGLE_W: 14,   // room of the collapse toggle (▾/▸) left of the type name
};

/** Types with more value attributes than this start collapsed when a schema is first shown. */
export const AUTO_COLLAPSE_VALUES = 12;

/**
 * @typedef {Object} Row
 * @property {string} name - attribute name
 * @property {string} text - the row as shown
 * @property {?string} link - linked type for a link, null for a value
 * @property {boolean} list - whether a link is a list of links (crow's foot at the target)
 * @property {boolean} [summary] - the summary row of a collapsed type (``name`` null)
 * @property {string[]} [hidden] - the value attributes the summary row stands for
 */

/**
 * @param {number[]} shape
 * @returns {string} e.g. ``[-1×3]``, empty for a scalar
 */
export function shapeText(shape){
    return shape.length > 0 ? '[' + shape.join('×') + ']' : '';
}

/**
 * The rows of an entity type. A collapsed type shows its links only (their edges keep their rows), and one summary
 * row standing for its value attributes.
 *
 * @param {import('../model/Schema.js').Schema} schema
 * @param {string} type
 * @param {Object} [options]
 * @param {boolean} [options.collapsed=false]
 * @returns {Row[]}
 */
export function describeType(schema, type, {collapsed = false} = {}){
    const rows = [...schema.attributes(type)].map(([name, attr]) => attr.isLink() ?
        {name, text: `${name}${shapeText(attr.shape)} → ${attr.link}`, link: attr.link, list: attr.isList()} :
        {name, text: `${name}: ${attr.dtype}${shapeText(attr.shape)}${attr.unit !== null ? ` (${attr.unit})` : ''}`,
            link: null, list: false});
    if(!collapsed) return rows;
    const hidden = rows.filter(r => r.link === null).map(r => r.name);
    const shown = rows.filter(r => r.link !== null);
    if(hidden.length > 0)
        shown.push({name: null, text: `… ${hidden.length} value${hidden.length > 1 ? 's' : ''}`, link: null, list: false, summary: true, hidden});
    return shown;
}

/**
 * @param {import('../model/Schema.js').Schema} schema
 * @param {string} type
 * @returns {number} number of value attributes (not links) of the type
 */
export function valueCount(schema, type){
    return [...schema.attributes(type).values()].filter(a => !a.isLink()).length;
}

/**
 * @param {number} v
 * @returns {number} v rounded up to a multiple of the grid
 */
function roundUp(v){
    return Math.ceil(v / BOX.GRID) * BOX.GRID;
}

/**
 * Size of the box of a type.
 *
 * @param {string} type - type name (header)
 * @param {Row[]} rows
 * @param {function(string, number, boolean): number} measure - measure(text, fontSize, bold) → width
 * @returns {{w: number, h: number}}
 */
export function measureType(type, rows, measure){
    const textW = Math.max(BOX.TOGGLE_W + measure(type, BOX.TITLE_FONT, true), ...rows.map(r => measure(r.text, BOX.FONT, false)));
    return {
        w: roundUp(Math.max(BOX.MIN_W, textW + 2 * BOX.PAD + BOX.PORT_R)),
        h: roundUp(BOX.HEADER_H + rows.length * BOX.ROW_H + BOX.BOTTOM),
    };
}

/**
 * @param {number} index - row index
 * @returns {number} vertical center of the row, relative to the top of the box
 */
export function rowCenter(index){
    return BOX.HEADER_H + (index + 0.5) * BOX.ROW_H;
}

/**
 * Text width estimate for environments without text metrics (tests): average character widths of a sans-serif
 * font.
 *
 * @param {string} text
 * @param {number} size - font size
 * @param {boolean} bold
 * @returns {number}
 */
export function estimateTextWidth(text, size, bold){
    return text.length * size * (bold ? 0.62 : 0.56);
}
