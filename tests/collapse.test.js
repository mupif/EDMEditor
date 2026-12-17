/**
 * Tests of collapsed entity types: rows (src/view/describe.js), editor state (src/EdmEditor.js), actions and the
 * remembered state (src/PositionStore.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '../src/model/Schema.js';
import {EdmEditor} from '../src/EdmEditor.js';
import {describeType, valueCount, AUTO_COLLAPSE_VALUES} from '../src/view/describe.js';
import {PositionStore} from '../src/PositionStore.js';
import * as actions from '../src/actions.js';
import {readJSON, loadUmd} from './helpers.js';

const dagre = loadUmd('lib/dagre/dagre.min.js');

/** A schema with a large type (20 values and 2 links) and a small one. */
function bigSchema(){
    const big = {seg: {link: 'Small'}};
    for(let i = 0; i < 20; i++) big[`v${i}`] = {unit: 'm'};
    big.parts = {link: 'Small', shape: [-1]};
    return Schema.fromJSON({Big: big, Small: {x: {}}});
}

/** @param {Schema} schema @param {?Set<string>} [collapsed] @returns {{ed: EdmEditor, events: string[]}} */
function open(schema, collapsed = null){
    const ed = new EdmEditor({dagre});
    const events = [];
    ed.on('view', () => events.push('view'));
    ed.open(schema, {kind: 'file', name: 'big.json', server: null}, new Map(), collapsed);
    return {ed, events};
}

test('a collapsed type shows its links in order and one summary row for its values', () => {
    const s = bigSchema();
    const rows = describeType(s, 'Big', {collapsed: true});
    assert.deepEqual(rows.map(r => r.text), ['seg → Small', 'parts[-1] → Small', '… 20 values']);
    assert.equal(rows[2].summary, true);
    assert.equal(rows[2].name, null);
    assert.equal(rows[2].hidden.length, 20);
    assert.equal(describeType(s, 'Big').length, 22);
    // without values, only the links; one value: singular
    assert.deepEqual(describeType(Schema.fromJSON({T: {l: {link: 'T'}}}), 'T', {collapsed: true}).map(r => r.text), ['l → T']);
    assert.deepEqual(describeType(Schema.fromJSON({T: {a: {}}}), 'T', {collapsed: true}).map(r => r.text), ['… 1 value']);
    assert.equal(valueCount(s, 'Big'), 20);
});

test('types with many values start collapsed; a remembered state wins', () => {
    const {ed} = open(bigSchema());
    assert.ok(20 > AUTO_COLLAPSE_VALUES);
    assert.deepEqual([...ed.collapsed], ['Big']);
    assert.deepEqual([...open(bigSchema(), new Set(['Small', 'Gone'])).ed.collapsed], ['Small']);
    assert.deepEqual([...open(Schema.fromJSON(readJSON('examples/dms-schema.json'))).ed.collapsed], []);
});

test('collapsing is view state: an event, no undo step; repeated requests change nothing', () => {
    const {ed, events} = open(bigSchema());
    ed.toggleCollapsed('Big');
    ed.setCollapsed(['Big'], false);
    ed.setCollapsed(['Small', 'Nope'], true);
    assert.deepEqual(events, ['view', 'view']);
    assert.deepEqual([...ed.collapsed], ['Small']);
    assert.equal(ed.history.canUndo(), false);
});

test('selecting a hidden value expands its type; a link does not', () => {
    const {ed} = open(bigSchema());
    ed.select({type: 'Big', attribute: 'seg'});
    assert.ok(ed.collapsed.has('Big'));
    ed.select({type: 'Big', attribute: 'v7'});
    assert.ok(!ed.collapsed.has('Big'));
    // adding a value to a collapsed type selects it, which shows it
    ed.setCollapsed(['Big'], true);
    actions.addValueAttribute(ed, 'Big');
    assert.ok(!ed.collapsed.has('Big'));
});

test('a renamed type stays collapsed; a deleted one is forgotten', () => {
    const {ed} = open(bigSchema());
    actions.rename(ed, 'Big', null, 'Huge');
    assert.deepEqual([...ed.collapsed], ['Huge']);
    ed.edit(s => s.deleteType('Huge'));
    assert.deepEqual([...ed.collapsed], []);
});

test('collapsed types are remembered per source', () => {
    const m = new Map();
    const store = new PositionStore({getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v)});
    const file = {kind: 'file', name: 'big.json', server: null};
    assert.equal(store.loadCollapsed(file), null);
    store.saveCollapsed(file, new Set(['Big']));
    assert.deepEqual([...store.loadCollapsed(file)], ['Big']);
    store.saveCollapsed(file, new Set());
    assert.deepEqual([...store.loadCollapsed(file)], []);   // remembered as "none", not "unknown"
    assert.equal(store.loadCollapsed({kind: 'new', name: 'x', server: null}), null);
    assert.equal(store.load(file).size, 0);                  // separate from the positions
});
