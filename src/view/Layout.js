/**
 * Placement of entity types on the canvas.
 *
 * The schema has no place for positions; the editor keeps them separately (per source, in the browser) and calls
 * ``layoutTypes`` before every render:
 *
 * - when no type has a position (a schema opened for the first time) or the user asks to arrange all, every
 *   type is placed by a layered layout (dagre, left to right: a type left of the types it links to);
 * - otherwise types without a position (e.g. newly added ones) are stacked in a column right of the placed
 *   ones, so that the arrangement the user made is not changed.
 *
 * Positions are the top-left corners of the boxes, rounded to the grid. The module has no DOM dependency; dagre
 * is passed in (the global ``dagre`` in the browser).
 */
import {BOX} from './describe.js';

/** Gaps of the layout (canvas units). */
export const LAYOUT = {RANK_SEP: 90, NODE_SEP: 30, MARGIN: 40, COLUMN_GAP: 80, ROW_GAP: 30};

/** @param {number} v @returns {number} v rounded to the grid */
function snap(v){
    return Math.round(v / BOX.GRID) * BOX.GRID;
}

/**
 * Positions of all types.
 *
 * @param {import('../model/Schema.js').Schema} schema
 * @param {Map<string, {x: number, y: number}>} positions - known positions (not modified)
 * @param {Map<string, {w: number, h: number}>} sizes - sizes of the type boxes
 * @param {Object} dagre - the dagre library
 * @param {Object} [options]
 * @param {boolean} [options.all=false] - place every type anew
 * @returns {Map<string, {x: number, y: number}>} position of every type (known ones kept)
 */
export function layoutTypes(schema, positions, sizes, dagre, {all = false} = {}){
    const types = schema.typeNames();
    const placed = all ? [] : types.filter(t => positions.has(t));
    const result = new Map(placed.map(t => [t, {...positions.get(t)}]));
    if(placed.length === 0){
        const g = new dagre.graphlib.Graph({multigraph: true});
        g.setGraph({rankdir: 'LR', ranksep: LAYOUT.RANK_SEP, nodesep: LAYOUT.NODE_SEP, marginx: LAYOUT.MARGIN, marginy: LAYOUT.MARGIN});
        g.setDefaultEdgeLabel(() => ({}));
        for(const t of types) g.setNode(t, {width: sizes.get(t).w, height: sizes.get(t).h});
        for(const [t, attrs] of schema.types)
            for(const [name, attr] of attrs)
                if(attr.isLink() && attr.link !== t && schema.types.has(attr.link)) g.setEdge(t, attr.link, {}, name);
        dagre.layout(g);
        for(const t of types){
            const n = g.node(t);
            result.set(t, {x: snap(n.x - n.width / 2), y: snap(n.y - n.height / 2)});
        }
        return result;
    }
    // new types: a column right of the placed ones, from the top of them
    let right = -Infinity, top = Infinity;
    for(const t of placed){
        const p = result.get(t), s = sizes.get(t);
        right = Math.max(right, p.x + s.w);
        top = Math.min(top, p.y);
    }
    let x = snap(right + LAYOUT.COLUMN_GAP), y = snap(top);
    for(const t of types){
        if(result.has(t)) continue;
        result.set(t, {x, y});
        y = snap(y + sizes.get(t).h + LAYOUT.ROW_GAP);
    }
    return result;
}

/**
 * @param {Map<string, {x: number, y: number}>} positions
 * @param {Map<string, {w: number, h: number}>} sizes
 * @returns {[string, string][]} pairs of types whose boxes overlap
 */
export function overlaps(positions, sizes){
    const names = [...positions.keys()];
    const out = [];
    for(let i = 0; i < names.length; i++)
        for(let j = i + 1; j < names.length; j++){
            const a = positions.get(names[i]), b = positions.get(names[j]);
            const sa = sizes.get(names[i]), sb = sizes.get(names[j]);
            if(a.x < b.x + sb.w && b.x < a.x + sa.w && a.y < b.y + sb.h && b.y < a.y + sa.h) out.push([names[i], names[j]]);
        }
    return out;
}
