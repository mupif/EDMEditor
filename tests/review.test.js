/**
 * Tests of the review before saving a schema to MuPIF DB (src/review.js), with a fake API client.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema, Attribute} from '../src/model/Schema.js';
import {prepareSave, storedState} from '../src/review.js';
import {ApiError} from '../src/api/MupifDbClient.js';
import {readJSON} from './helpers.js';

/**
 * @param {?Object} stored - stored schema document (null: none)
 * @param {Object} [usage] - answer of schema/usage
 * @param {?string} [refuse] - reason for the dry run to refuse
 */
function fakeClient(stored, usage = {types: {}, collectionsWithoutType: {}}, refuse = null){
    return {
        validated: 0,
        async validateSchema(db, doc){ this.validated++; if(refuse) throw new ApiError(422, refuse); return doc; },
        async getSchema(db){ if(stored === null) throw new ApiError(404, 'schema not found'); return stored; },
        async getUsage(db){ return usage; },
    };
}

const bridge = () => Schema.fromJSON(readJSON('examples/bridge.json'));
const loaded = s => storedState(s);

test('local errors are refused before asking the server', async () => {
    const s = bridge();
    s.addAttribute('Bridge', 'x', new Attribute({link: 'Nowhere'}));
    const client = fakeClient(null);
    const r = await prepareSave(client, 'db', s, null);
    assert.match(r.refused, /Bridge\.x/);
    assert.equal(client.validated, 0);
});

test('a schema MuPIF DB refuses (dry run) is not saved', async () => {
    const r = await prepareSave(fakeClient(null, undefined, "'parsec' did not parse"), 'db', bridge(), null);
    assert.match(r.refused, /MuPIF DB refuses the schema: 'parsec' did not parse/);
});

test('a new database: every type is new', async () => {
    const r = await prepareSave(fakeClient(null), 'db', bridge(), null);
    assert.equal(r.refused, null);
    assert.equal(r.exists, false);
    assert.equal(r.items.length, 6);
    assert.ok(r.items.every(i => i.kind === 'added'));
});

test('changes with the stored entities they affect; notes on unreadable and large entities', async () => {
    const stored = bridge();
    const s = bridge();
    s.deleteAttribute('Segment', 'length');
    s.attribute('Segment', 'position').unit = 'mm';
    s.attribute('Material', 'poissonRatio').implicit = {a: 'b'};
    s.deleteType('SegmentState', {removeIncomingLinks: true});
    s.addType('Pier');
    const usage = {types: {
        Segment: {entities: 5, large: 1, attributes: {position: 4, length: 3, crossSection: 5, material: 5}, unknownAttributes: {old: 2}},
        Material: {entities: 2, large: 0, attributes: {youngModulus: 2, poissonRatio: 0, volumetricWeight: 2}, unknownAttributes: {}},
        SegmentState: {entities: 7, large: 0, attributes: {}, unknownAttributes: {}},
        BridgeState: {entities: 1, large: 0, attributes: {segmentStates: 1}, unknownAttributes: {}},
    }, collectionsWithoutType: {}};
    const r = await prepareSave(fakeClient(stored.toJSON(), usage), 'db', s, loaded(stored));
    assert.equal(r.refused, null);
    assert.equal(r.changedSinceLoad, false);
    const brief = r.items.map(i => [i.kind, i.type, i.attribute, i.affected, i.danger]);
    assert.deepEqual(brief, [
        ['added', 'Pier', null, null, false],
        ['removed', 'SegmentState', null, 7, true],
        ['removed', 'Segment', 'length', 3, true],
        ['changed', 'Segment', 'position', 4, true],
        ['changed', 'Material', 'poissonRatio', 0, false],
        ['removed', 'BridgeState', 'segmentStates', 1, true],
        ['note', 'Segment', null, 2, false],
        ['note', 'Segment', null, 1, false],
    ]);
    assert.equal(r.items[3].text, 'unit: m → mm');
    assert.match(r.items[3].impact, /not converted/);
    assert.equal(r.items[4].impact, null);   // no stored values: nothing happens to them
    assert.match(r.items[6].text, /old \(2\)/);
});

test('the stored schema changed since it was loaded; an unchanged schema is reported', async () => {
    const stored = bridge();
    const loadedEarlier = bridge();
    loadedEarlier.deleteType('BridgeState');
    let r = await prepareSave(fakeClient(stored.toJSON()), 'db', bridge(), loaded(loadedEarlier));
    assert.equal(r.changedSinceLoad, true);
    assert.equal(r.unchanged, true);
    // the API form of the stored schema (defaults, meta) compares equal to the loaded minimal form
    r = await prepareSave(fakeClient(readJSON('tests/data/dms-schema.api.json')), 'db',
        Schema.fromJSON(readJSON('tests/data/dms-schema.api.json')), loaded(Schema.fromJSON(readJSON('tests/data/dms-schema.api.json'))));
    assert.equal(r.changedSinceLoad, false);
    assert.equal(r.unchanged, true);
});

test('other API errors are passed on', async () => {
    const client = fakeClient(null);
    client.getSchema = async () => { throw new ApiError(500, 'boom'); };
    await assert.rejects(prepareSave(client, 'db', bridge(), null), {status: 500});
});

test('the order of attribute keys does not count as a change by others', async () => {
    // the editor wrote {"shape": [3], "dtype": "?"}; MuPIF DB returns every key in its own order
    const edited = Schema.fromJSON({T: {b: {shape: [3], dtype: '?'}}});
    const apiForm = {T: {b: {dtype: '?', unit: null, shape: [3], link: null, implicit: {}}, meta: {dtype: 'object', unit: null, shape: [], link: null, implicit: {}}}};
    const r = await prepareSave(fakeClient(apiForm), 'db', edited, storedState(edited));
    assert.equal(r.changedSinceLoad, false);
    assert.equal(r.unchanged, true);
    assert.notEqual(JSON.stringify(Schema.fromJSON(apiForm).toJSON()), JSON.stringify(edited.toJSON()));
});
