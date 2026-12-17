/**
 * Tests of the presentation of stored entities (src/data/format.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '../src/model/Schema.js';
import {describeEntity, formatValue, cut, shortId, explorerUrl, parseFilter, MAX_TEXT} from '../src/data/format.js';
import {readJSON} from './helpers.js';

const schema = Schema.fromJSON(readJSON('examples/dms-schema.json'));

test('values as text', () => {
    const a = name => schema.attribute('Beam', name);
    assert.equal(formatValue({value: 2.5, unit: 'm'}, a('length')), '2.5 m');
    assert.equal(formatValue({value: [true, false, true]}, a('bc_0')), '[true,false,true]');
    assert.equal(formatValue({value: 'scan-0'}, schema.attribute('CTScan', 'id')), 'scan-0');
    assert.equal(formatValue({value: 'QUJD', encoding: 'base64'}, schema.attribute('CTScan', 'image')), '(bytes: 4 characters, base64)');
    assert.equal(formatValue({origin: 'CZ', value: 3}, schema.attribute('MaterialRecord', 'props')), '{"origin":"CZ","value":3}');
    assert.equal(formatValue(undefined, null), '—');
    // floats are stored as 32-bit floats: shown with 7 significant digits
    assert.equal(formatValue({value: 0.19999998807907104, unit: 'm'}, a('height')), '0.2 m');
    assert.equal(formatValue({value: [[1.0000001192092896, 2]], unit: 'm'}, schema.attribute('CrossSection', 'rvePositions')), '[[1,2]] m');
    assert.equal(formatValue({value: 123456789}, schema.attribute('BeamState', 'npointz')), '123456789');
    assert.equal(cut('x'.repeat(500)).length, MAX_TEXT);
});

test('an entity: values, links (single and lists), missing and unknown attributes', () => {
    // as GET .../BeamState/{id}?max_level=1&meta=true returns it (links resolved one level)
    const entity = {
        meta: {id: 'b1', type: 'BeamState', execution: 'E1'},
        beam: {meta: {id: 'beam1', type: 'Beam', parent: 'b1'}, length: {value: 2.5, unit: 'm'}},
        npointz: {value: 2},
        csState: [{meta: {id: 'c1', type: 'CrossSectionState'}}, {meta: {id: 'c2', type: 'CrossSectionState'}}],
        stray: {value: 1},
    };
    const rows = describeEntity(schema, 'BeamState', entity);
    assert.deepEqual(rows.map(r => [r.name, r.kind, r.text]), [
        ['beam', 'link', 'Beam'],
        ['cs', 'missing', '—'],
        ['npointz', 'value', '2'],
        ['csState', 'link', '2 × CrossSectionState'],
        ['stray', 'unknown', '1'],
    ]);
    assert.deepEqual(rows[0].links, [{type: 'Beam', id: 'beam1'}]);
    assert.deepEqual(rows[3].links.map(l => l.id), ['c1', 'c2']);
    // a link given as an ID (max_level=0 or shallow)
    assert.deepEqual(describeEntity(schema, 'BeamState', {beam: 'x1'})[0].links, [{type: 'Beam', id: 'x1'}]);
});

test('ids, visualizer links, filters', () => {
    assert.equal(shortId('6b241e7928eb8e25645e8e56'), '…645e8e56');
    assert.equal(shortId('abc'), 'abc');
    assert.equal(explorerUrl('https://test.mupif.org/api/', 'dms 1', 'Beam', 'x'), 'https://test.mupif.org/dt_explorer/?db=dms+1&type=Beam&id=x');
    // behind a proxy serving MuPIF DB under a prefix (demo_infrastructure: /api/ → the API server's root)
    assert.equal(explorerUrl('http://h/api/api/', 'd', 'T', 'i'), 'http://h/api/dt_explorer/?db=d&type=T&id=i');
    assert.deepEqual(parseFilter(''), {});
    assert.deepEqual(parseFilter('{"meta.execution": "E1"}'), {'meta.execution': 'E1'});
    assert.throws(() => parseFilter('{meta: 1}'), /not valid JSON/);
    assert.throws(() => parseFilter('[1]'), /JSON object/);
});
