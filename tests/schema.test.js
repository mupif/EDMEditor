/**
 * Tests of reading and writing schema documents (src/model/Schema.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema, Attribute, SchemaFormatError, formatSchemaJSON} from '../src/model/Schema.js';
import {readJSON} from './helpers.js';

test('a hand-written schema is written back unchanged (types, attributes and keys in order)', () => {
    for(const file of ['examples/dms-schema.json', 'examples/bridge.json']){
        const doc = readJSON(file);
        const out = Schema.fromJSON(doc).toJSON();
        assert.deepEqual(out, doc, file);
        // the order of types, attributes and keys is kept too (deepEqual ignores it)
        assert.equal(JSON.stringify(out), JSON.stringify(doc), file);
    }
});

test('the schema returned by the API (defaults, meta) is read as the minimal form', () => {
    // tests/data/dms-schema.api.json: dms-schema.json as validated and returned by MuPIF DB (SchemaSchema)
    const fromApi = Schema.fromJSON(readJSON('tests/data/dms-schema.api.json')).toJSON();
    const file = readJSON('examples/dms-schema.json');
    // MuPIF DB drops keys it does not know ("externalize" of CTScan.image)
    delete file.CTScan.image.externalize;
    assert.deepEqual(fromApi, file);
    assert.ok(!('meta' in fromApi.Beam));
});

test('keys unknown to MuPIF DB are kept', () => {
    const s = Schema.fromJSON(readJSON('examples/dms-schema.json'));
    const image = s.attributes('CTScan').get('image');
    assert.deepEqual(image.extra, {externalize: 'true'});
    assert.deepEqual(image.toJSON(), {dtype: 'bytes', externalize: 'true'});
});

test('a meta attribute other than the automatic one is kept (for the validation to report it)', () => {
    const s = Schema.fromJSON({T: {meta: {dtype: 'str'}, x: {}}});
    assert.deepEqual([...s.attributes('T').keys()], ['meta', 'x']);
    assert.deepEqual(Schema.fromJSON({T: {meta: {dtype: 'object'}}}).toJSON(), {T: {}});
});

test('attributes: defaults, links, lists', () => {
    const a = new Attribute();
    assert.deepEqual(a.toJSON(), {});
    assert.equal(a.isLink(), false);
    const l = Attribute.fromJSON({link: 'Segment', shape: [-1]}, 'x');
    assert.equal(l.isLink(), true);
    assert.equal(l.isList(), true);
    assert.deepEqual(l.toJSON(), {link: 'Segment', shape: [-1]});
    // new keys come after the ones read, in the canonical order
    l.unit = 'm';
    l.dtype = 'i';
    assert.deepEqual(Object.keys(l.toJSON()), ['link', 'shape', 'dtype', 'unit']);
    // clones are independent
    const c = l.clone();
    c.shape.push(3);
    assert.deepEqual(l.shape, [-1]);
});

test('structural errors name the place', () => {
    const cases = [
        [[], 'schema'],
        [{T: []}, 'T'],
        [{T: {x: 1}}, 'T.x'],
        [{T: {x: {shape: 3}}}, 'T.x.shape'],
        [{T: {x: {shape: [1.5]}}}, 'T.x.shape'],
        [{T: {x: {dtype: 1}}}, 'T.x.dtype'],
        [{T: {x: {unit: 5}}}, 'T.x.unit'],
        [{T: {x: {link: {}}}}, 'T.x.link'],
        [{T: {x: {implicit: []}}}, 'T.x.implicit'],
    ];
    for(const [doc, where] of cases)
        assert.throws(() => Schema.fromJSON(doc), err => err instanceof SchemaFormatError && err.where === where, JSON.stringify(doc));
});

test('clone is independent', () => {
    const s = Schema.fromJSON(readJSON('examples/bridge.json'));
    const c = s.clone();
    c.attributes('Bridge').delete('name');
    assert.ok(s.attributes('Bridge').has('name'));
});

test('formatted documents parse back and have one attribute per line', () => {
    const doc = readJSON('examples/dms-schema.json');
    const text = formatSchemaJSON(doc);
    assert.equal(JSON.stringify(JSON.parse(text)), JSON.stringify(doc));
    // attribute names padded to the longest one of the type; no comma after the last attribute
    assert.ok(text.includes('    "rve":          { "link": "ConcreteRVE" },\n    "rvePositions": { "shape": [-1,3], "unit": "m" }\n  },'), text);
    assert.equal(formatSchemaJSON({}), '{}\n');
    assert.equal(JSON.stringify(JSON.parse(formatSchemaJSON({T: {}, U: {x: {}}}))), '{"T":{},"U":{"x":{}}}');
});
