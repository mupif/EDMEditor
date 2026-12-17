/**
 * Tests of what the canvas shows (src/view/describe.js) and of the placement of types (src/view/Layout.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '../src/model/Schema.js';
import {describeType, measureType, estimateTextWidth, shapeText, BOX} from '../src/view/describe.js';
import {layoutTypes, overlaps} from '../src/view/Layout.js';
import {readJSON, loadUmd} from './helpers.js';

const dagre = loadUmd('lib/dagre/dagre.min.js');

/** @param {Schema} schema @returns {Map<string, {w: number, h: number}>} box sizes with estimated text widths */
function sizesOf(schema){
    return new Map(schema.typeNames().map(t => [t, measureType(t, describeType(schema, t), estimateTextWidth)]));
}

test('rows in the notation of schema/graphviz', () => {
    const s = Schema.fromJSON(readJSON('examples/dms-schema.json'));
    assert.deepEqual(describeType(s, 'ConcreteRVE').map(r => r.text),
        ['ct → CTScan', 'origin: f[3] (m)', 'size: f[3] (um)', 'materials[-1] → MaterialRecord']);
    assert.deepEqual(describeType(s, 'ConcreteRVE').map(r => [r.link, r.list]),
        [['CTScan', false], [null, false], [null, false], ['MaterialRecord', true]]);
    assert.deepEqual(describeType(s, 'CrossSection').map(r => r.text), ['rve → ConcreteRVE', 'rvePositions: f[-1×3] (m)']);
    assert.equal(shapeText([]), '');
});

test('box sizes grow with rows and text, on the grid', () => {
    const s = Schema.fromJSON(readJSON('examples/dms-schema.json'));
    const small = measureType('CTScan', describeType(s, 'CTScan'), estimateTextWidth);
    const big = measureType('ConcreteRVEState', describeType(s, 'ConcreteRVEState'), estimateTextWidth);
    assert.equal(small.w, BOX.MIN_W);
    assert.ok(big.h > small.h);
    for(const v of [small.w, small.h, big.w, big.h]) assert.equal(v % BOX.GRID, 0);
    assert.ok(measureType('T', [{text: 'x'.repeat(80)}], estimateTextWidth).w > BOX.MIN_W);
});

test('a new schema is laid out left to right without overlaps', () => {
    for(const file of ['examples/dms-schema.json', 'examples/bridge.json']){
        const s = Schema.fromJSON(readJSON(file));
        const sizes = sizesOf(s);
        const pos = layoutTypes(s, new Map(), sizes, dagre);
        assert.deepEqual([...pos.keys()].sort(), s.typeNames().sort(), file);
        assert.deepEqual(overlaps(pos, sizes), [], file);
        // a type is left of the types it links to (layers of dagre)
        for(const [t, attrs] of s.types)
            for(const attr of attrs.values())
                if(attr.isLink() && attr.link !== t) assert.ok(pos.get(t).x < pos.get(attr.link).x, `${file}: ${t} → ${attr.link}`);
    }
});

test('known positions are kept; new types are stacked right of the placed ones', () => {
    const s = Schema.fromJSON(readJSON('examples/bridge.json'));
    const sizes0 = sizesOf(s);
    const first = layoutTypes(s, new Map(), sizes0, dagre);
    first.set('Bridge', {x: 2000, y: 500});   // moved by the user
    s.addType('Pier');
    s.addType('Abutment');
    const sizes = sizesOf(s);
    const pos = layoutTypes(s, first, sizes, dagre);
    assert.deepEqual(pos.get('Bridge'), {x: 2000, y: 500});
    for(const t of ['Segment', 'Material']) assert.deepEqual(pos.get(t), first.get(t));
    const right = Math.max(...[...first].map(([t, p]) => p.x + sizes.get(t).w));
    assert.ok(pos.get('Pier').x > right && pos.get('Abutment').x === pos.get('Pier').x);
    assert.ok(pos.get('Abutment').y > pos.get('Pier').y);
    assert.deepEqual(overlaps(pos, sizes), []);
    // arranging all ignores the known positions
    const all = layoutTypes(s, pos, sizes, dagre, {all: true});
    assert.notDeepEqual(all.get('Bridge'), {x: 2000, y: 500});
    assert.deepEqual(overlaps(all, sizes), []);
});

test('self links and links to undefined types do not break the layout', () => {
    const s = Schema.fromJSON({T: {parent: {link: 'T'}, other: {link: 'Missing'}}, U: {t: {link: 'T'}}});
    const sizes = sizesOf(s);
    const pos = layoutTypes(s, new Map(), sizes, dagre);
    assert.equal(pos.size, 2);
});
