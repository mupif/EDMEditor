/**
 * Tests of the editing actions of the user interface (src/actions.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EdmEditor} from '../src/EdmEditor.js';
import {Schema} from '../src/model/Schema.js';
import * as actions from '../src/actions.js';
import {readJSON, loadUmd} from './helpers.js';

const dagre = loadUmd('lib/dagre/dagre.min.js');

/** @returns {EdmEditor} editor with the bridge example */
function bridgeEditor(){
    const ed = new EdmEditor({dagre});
    ed.open(Schema.fromJSON(readJSON('examples/bridge.json')), {kind: 'file', name: 'bridge.json', server: null});
    return ed;
}

test('adding a type, a value and links selects them, with free default names', () => {
    const ed = bridgeEditor();
    const t = actions.addType(ed, {x: 123, y: 47});
    assert.equal(t, 'NewType');
    assert.deepEqual(ed.positions.get('NewType'), {x: 120, y: 50});
    assert.deepEqual(ed.selection, {type: 'NewType', attribute: null});
    assert.equal(actions.addType(ed), 'NewType2');
    assert.equal(actions.addValueAttribute(ed, 'NewType', {unit: 'm'}), 'value');
    assert.equal(actions.addValueAttribute(ed, 'NewType'), 'value2');
    assert.equal(actions.addLink(ed, 'NewType', 'Segment', true), 'segments');
    assert.equal(actions.addLink(ed, 'NewType', 'Segment', true), 'segments2');
    assert.equal(actions.addLink(ed, 'NewType', 'Bridge'), 'bridge');
    assert.deepEqual(ed.selection, {type: 'NewType', attribute: 'bridge'});
    assert.deepEqual(ed.schema.toJSON().NewType, {
        value: {unit: 'm'}, value2: {}, segments: {link: 'Segment', shape: [-1]}, segments2: {link: 'Segment', shape: [-1]},
        bridge: {link: 'Bridge'},
    });
    // one undo step per action
    ed.undo();
    assert.ok(!ed.schema.attributes('NewType').has('bridge'));
});

test('switching an attribute between value and link clears what the other kind has not', () => {
    const ed = bridgeEditor();
    actions.updateAttribute(ed, 'CrossSection', 'width', {implicit: {DataID: 'PID_Width'}, shape: [2, 2]});
    actions.setLinkTarget(ed, 'CrossSection', 'width', 'Material');
    assert.deepEqual(ed.schema.attribute('CrossSection', 'width').toJSON(), {link: 'Material', shape: [-1]});
    actions.setLinkTarget(ed, 'CrossSection', 'width', null);
    assert.deepEqual(ed.schema.attribute('CrossSection', 'width').toJSON(), {});
    actions.updateAttribute(ed, 'CrossSection', 'width', {dtype: 'str'});
    assert.deepEqual(ed.schema.attribute('CrossSection', 'width').toJSON(), {dtype: 'str'});
});

test('renaming keeps the selection and the position of a type', () => {
    const ed = bridgeEditor();
    ed.layout(new Map(ed.schema.typeNames().map(t => [t, {w: 150, h: 100}])));
    const p = ed.positions.get('Segment');
    actions.rename(ed, 'Segment', null, 'Span');
    assert.deepEqual(ed.positions.get('Span'), p);
    assert.deepEqual(ed.selection, {type: 'Span', attribute: null});
    assert.equal(ed.schema.attribute('Bridge', 'segments').link, 'Span');
    actions.rename(ed, 'Span', 'length', 'L');
    assert.deepEqual(ed.selection, {type: 'Span', attribute: 'L'});
    assert.throws(() => actions.rename(ed, 'Span', 'L', 'position'));
    ed.undo(); ed.undo();
    assert.deepEqual(ed.positions.get('Segment'), p);
});

test('deleting a linked type asks first; refusing keeps everything', () => {
    const ed = bridgeEditor();
    const asked = [];
    assert.equal(actions.deleteItem(ed, 'Material', null, msg => { asked.push(msg); return false; }), false);
    assert.ok(ed.schema.types.has('Material'));
    assert.match(asked[0], /Segment\.material/);
    assert.equal(actions.deleteItem(ed, 'Material', null, () => true), true);
    assert.ok(!ed.schema.types.has('Material') && !ed.schema.attributes('Segment').has('material'));
    assert.equal(ed.selection, null);
    // an attribute, or a type nobody links to, is deleted without asking
    assert.equal(actions.deleteItem(ed, 'Segment', 'length', () => { throw new Error('asked'); }), true);
    assert.equal(actions.deleteItem(ed, 'BridgeState', null, () => { throw new Error('asked'); }), true);
});

test('moving attributes up and down stays within the type', () => {
    const ed = bridgeEditor();
    actions.moveAttribute(ed, 'CrossSection', 'area', -1);
    assert.deepEqual([...ed.schema.attributes('CrossSection').keys()], ['area', 'width', 'Iy', 'Iz']);
    actions.moveAttribute(ed, 'CrossSection', 'area', -1);
    actions.moveAttribute(ed, 'CrossSection', 'Iz', 1);
    assert.deepEqual([...ed.schema.attributes('CrossSection').keys()], ['area', 'width', 'Iy', 'Iz']);
});
