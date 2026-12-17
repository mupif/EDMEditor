/**
 * Tests of the editing operations of the schema model and of the schema diff.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema, Attribute, SchemaEditError} from '../src/model/Schema.js';
import {diffSchemas, isEmptyDiff, changeImpact} from '../src/model/diff.js';
import {readJSON} from './helpers.js';

/** @returns {Schema} the bridge example */
function bridge(){
    return Schema.fromJSON(readJSON('examples/bridge.json'));
}

test('add types and attributes at a position; names must be new and not empty', () => {
    const s = bridge();
    s.addType('Pier', 1);
    assert.deepEqual(s.typeNames().slice(0, 3), ['Bridge', 'Pier', 'Segment']);
    s.addAttribute('Pier', 'height', new Attribute({unit: 'm'}));
    s.addAttribute('Pier', 'bridge', new Attribute({link: 'Bridge'}), 0);
    assert.deepEqual(s.toJSON().Pier, {bridge: {link: 'Bridge'}, height: {unit: 'm'}});
    assert.throws(() => s.addType('Pier'), SchemaEditError);
    assert.throws(() => s.addType(''), SchemaEditError);
    assert.throws(() => s.addAttribute('Pier', 'height'), SchemaEditError);
    assert.throws(() => s.addAttribute('Nope', 'x'), /No entity type Nope/);
});

test('renaming a type keeps its position and renames the links to it', () => {
    const s = bridge();
    s.renameType('Segment', 'Span');
    assert.deepEqual(s.typeNames(), ['Bridge', 'Span', 'CrossSection', 'Material', 'BridgeState', 'SegmentState']);
    assert.equal(s.attribute('Bridge', 'segments').link, 'Span');
    assert.equal(s.attribute('SegmentState', 'segment').link, 'Span');
    assert.throws(() => s.renameType('Span', 'Bridge'), SchemaEditError);
    s.renameType('Span', 'Span');   // no-op
    assert.deepEqual(s.incomingLinks('Span'), [{type: 'Bridge', attribute: 'segments'}, {type: 'SegmentState', attribute: 'segment'}]);
});

test('deleting a type other types link to needs their links deleted too', () => {
    const s = bridge();
    assert.throws(() => s.deleteType('Material'), err => err instanceof SchemaEditError && /Segment\.material/.test(err.message));
    assert.ok(s.types.has('Material'));
    assert.deepEqual(s.deleteType('Material', {removeIncomingLinks: true}), [{type: 'Segment', attribute: 'material'}]);
    assert.ok(!s.types.has('Material'));
    assert.ok(!s.attributes('Segment').has('material'));
    // a link of a type to itself does not prevent deleting it
    const t = Schema.fromJSON({T: {parent: {link: 'T'}}});
    t.deleteType('T');
    assert.deepEqual(t.toJSON(), {});
});

test('rename, move, replace and delete attributes', () => {
    const s = bridge();
    s.renameAttribute('CrossSection', 'area', 'A');
    assert.deepEqual([...s.attributes('CrossSection').keys()], ['width', 'A', 'Iy', 'Iz']);
    assert.throws(() => s.renameAttribute('CrossSection', 'A', 'Iy'), SchemaEditError);
    s.moveAttribute('CrossSection', 'Iz', 0);
    assert.deepEqual([...s.attributes('CrossSection').keys()], ['Iz', 'width', 'A', 'Iy']);
    s.setAttribute('CrossSection', 'width', new Attribute({unit: 'mm'}));
    assert.equal(s.attribute('CrossSection', 'width').unit, 'mm');
    s.deleteAttribute('CrossSection', 'A');
    assert.deepEqual([...s.attributes('CrossSection').keys()], ['Iz', 'width', 'Iy']);
    assert.throws(() => s.deleteAttribute('CrossSection', 'A'), /No attribute/);
    s.moveType('SegmentState', 0);
    assert.equal(s.typeNames()[0], 'SegmentState');
});

test('free names', () => {
    const s = bridge();
    assert.equal(s.freeName('Pier'), 'Pier');
    assert.equal(s.freeName('Bridge'), 'Bridge2');
    assert.equal(s.freeName('width', 'CrossSection'), 'width2');
});

test('diff: added, removed and changed types and attributes', () => {
    const a = bridge();
    const b = bridge();
    assert.ok(isEmptyDiff(diffSchemas(a, b)));
    b.addType('Pier');
    b.deleteType('SegmentState', {removeIncomingLinks: true});   // also removes BridgeState.segmentStates
    b.attribute('CrossSection', 'width').unit = 'mm';
    b.attribute('Segment', 'material').link = 'CrossSection';
    b.addAttribute('Material', 'density', new Attribute({unit: 'kg/m3'}));
    b.renameAttribute('Bridge', 'name', 'title');
    const d = diffSchemas(a, b);
    assert.deepEqual(d.addedTypes, ['Pier']);
    assert.deepEqual(d.removedTypes, ['SegmentState']);
    assert.deepEqual(d.changedTypes, [
        {type: 'Bridge', added: ['title'], removed: ['name'], changed: []},
        {type: 'Segment', added: [], removed: [], changed: [{attribute: 'material', changes: [{field: 'link', from: 'Material', to: 'CrossSection'}]}]},
        {type: 'CrossSection', added: [], removed: [], changed: [{attribute: 'width', changes: [{field: 'unit', from: 'm', to: 'mm'}]}]},
        {type: 'Material', added: ['density'], removed: [], changed: []},
        {type: 'BridgeState', added: [], removed: ['segmentStates'], changed: []},
    ]);
});

test('diff ignores key order and the dtype of links', () => {
    const a = Schema.fromJSON({T: {x: {unit: 'm', shape: [3]}, l: {link: 'T'}}});
    const b = Schema.fromJSON({T: {x: {shape: [3], unit: 'm'}, l: {link: 'T', dtype: 'str'}}});
    assert.ok(isEmptyDiff(diffSchemas(a, b)));
});

test('impact of changes on stored data', () => {
    assert.match(changeImpact('removedAttribute'), /can no longer be read/);
    assert.match(changeImpact('removedType'), /stay in the database/);
    assert.match(changeImpact({field: 'unit', from: 'm', to: 'mm'}), /not converted/);
    assert.match(changeImpact({field: 'link', from: 'A', to: 'B'}), /former type/);
    assert.match(changeImpact({field: 'link', from: null, to: 'B'}), /between a value and a link/);
    assert.equal(changeImpact({field: 'extra', from: {}, to: {a: 1}}), null);
});
