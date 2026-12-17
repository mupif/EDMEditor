/**
 * Tests of reading and writing schema files (the DOM-free part of src/fileio.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parseSchemaText, schemaFileText, jsonFileName} from '../src/fileio.js';
import {ROOT} from './helpers.js';

test('a file read and written again has the same content', () => {
    for(const file of ['examples/dms-schema.json', 'examples/bridge.json']){
        const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
        const out = schemaFileText(parseSchemaText(text, file));
        assert.equal(JSON.stringify(JSON.parse(out)), JSON.stringify(JSON.parse(text)), file);
        assert.ok(out.endsWith('}\n'));
    }
});

test('errors name the file', () => {
    assert.throws(() => parseSchemaText('{"T": ', 'x.json'), /^Error: x\.json is not valid JSON/);
    assert.throws(() => parseSchemaText('[1, 2]', 'y.json'), /^Error: y\.json is not an EDM schema: schema:/);
    assert.throws(() => parseSchemaText('{"T": {"a": {"shape": "3"}}}', 'z.json'), /T\.a\.shape/);
});

test('file names get a .json extension', () => {
    assert.equal(jsonFileName('bridge'), 'bridge.json');
    assert.equal(jsonFileName('bridge.JSON'), 'bridge.JSON');
    assert.equal(jsonFileName(''), 'schema.json');
    assert.equal(jsonFileName(undefined), 'schema.json');
});
