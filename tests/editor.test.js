/**
 * Tests of the editor core (src/EdmEditor.js): document, positions, selection, history, events.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EdmEditor} from '../src/EdmEditor.js';
import {Schema, Attribute} from '../src/model/Schema.js';
import {describeType, measureType, estimateTextWidth} from '../src/view/describe.js';
import {readJSON, loadUmd} from './helpers.js';

const dagre = loadUmd('lib/dagre/dagre.min.js');

/** @returns {{ed: EdmEditor, events: string[]}} an editor with the bridge example and the list of its events */
function setup(){
    const ed = new EdmEditor({dagre});
    const events = [];
    for(const name of ['change', 'selection', 'history', 'source']) ed.on(name, () => events.push(name));
    ed.open(Schema.fromJSON(readJSON('examples/bridge.json')), {kind: 'file', name: 'bridge.json', server: null});
    return {ed, events};
}

/** @param {EdmEditor} ed @returns {Map} box sizes */
function sizes(ed){
    return new Map(ed.schema.typeNames().map(t => [t, measureType(t, describeType(ed.schema, t), estimateTextWidth)]));
}

test('opening a schema starts clean, with a new history, and asks to fit the view', () => {
    const {ed, events} = setup();
    assert.equal(ed.isDirty(), false);
    assert.equal(ed.history.canUndo(), false);
    assert.ok(events.includes('change') && events.includes('source'));
    assert.equal(ed.source.name, 'bridge.json');
});

test('edits are undoable and make the schema dirty; undo back to the saved state makes it clean', () => {
    const {ed} = setup();
    ed.edit(s => s.addType('Pier'));
    ed.edit(s => s.addAttribute('Pier', 'height', new Attribute({unit: 'm'})));
    assert.equal(ed.isDirty(), true);
    ed.undo();
    assert.ok(ed.schema.types.has('Pier') && !ed.schema.attributes('Pier').has('height'));
    ed.undo();
    assert.equal(ed.isDirty(), false);
    ed.redo(); ed.redo();
    assert.ok(ed.schema.attributes('Pier').has('height'));
    ed.markSaved();
    assert.equal(ed.isDirty(), false);
});

test('a failed edit changes nothing and records no step', () => {
    const {ed} = setup();
    assert.throws(() => ed.edit(s => s.addType('Bridge')));
    assert.equal(ed.history.canUndo(), false);
});

test('layout places all types once; moves are undoable steps; positions follow deleted types', () => {
    const {ed} = setup();
    const first = new Map(ed.layout(sizes(ed)));
    assert.equal(first.size, ed.schema.types.size);
    assert.equal(ed.history.canUndo(), false);   // placing is not an edit
    ed.setPosition('Bridge', {x: 900, y: 900});
    assert.equal(ed.history.canUndo(), true);
    ed.setPosition('Bridge', {x: 900, y: 900});   // no move, no step
    ed.undo();
    assert.deepEqual(ed.positions.get('Bridge'), first.get('Bridge'));
    ed.edit(s => s.deleteType('BridgeState'));
    assert.ok(!ed.positions.has('BridgeState'));
    // opening with remembered positions keeps those of existing types only
    ed.open(ed.schema, ed.source, new Map([['Bridge', {x: 1, y: 2}], ['Gone', {x: 0, y: 0}]]));
    assert.deepEqual([...ed.positions], [['Bridge', {x: 1, y: 2}]]);
});

test('selection: events only on change; dropped when the selected item disappears', () => {
    const {ed, events} = setup();
    events.length = 0;
    ed.select({type: 'Segment', attribute: 'length'});
    ed.select({type: 'Segment', attribute: 'length'});
    assert.deepEqual(events, ['selection']);
    ed.edit(s => s.deleteAttribute('Segment', 'length'));
    assert.equal(ed.selection, null);
    ed.select({type: 'Segment', attribute: null});
    ed.edit(s => s.renameAttribute('Segment', 'position', 'x'));
    assert.deepEqual(ed.selection, {type: 'Segment', attribute: null});
    ed.undo();
    assert.deepEqual(ed.selection, {type: 'Segment', attribute: null});
});

test('the placement of new types belongs to the edit that added them; arranging all is a step', () => {
    const {ed} = setup();
    ed.layout(sizes(ed));
    ed.edit(s => s.addType('Pier'));
    ed.layout(sizes(ed));
    assert.ok(ed.positions.has('Pier'));
    ed.undo();
    assert.ok(!ed.schema.types.has('Pier'));
    ed.redo();
    assert.ok(ed.positions.has('Pier'));     // the redone step includes its position
    ed.setPosition('Bridge', {x: 3000, y: 3000});
    ed.layout(sizes(ed), {all: true});
    assert.notDeepEqual(ed.positions.get('Bridge'), {x: 3000, y: 3000});
    ed.undo();
    assert.deepEqual(ed.positions.get('Bridge'), {x: 3000, y: 3000});
});
