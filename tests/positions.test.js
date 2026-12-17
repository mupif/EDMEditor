/**
 * Tests of the positions remembered per source (src/PositionStore.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PositionStore, sourceKey} from '../src/PositionStore.js';

/** A localStorage stand-in. */
function memoryStorage(){
    const m = new Map();
    return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), map: m};
}

test('positions are remembered per file and per database', () => {
    const st = memoryStorage();
    const store = new PositionStore(st);
    const file = {kind: 'file', name: 'bridge.json', server: null};
    const db = {kind: 'db', name: 'dms1', server: 'https://x/api/'};
    store.save(file, new Map([['Bridge', {x: 10, y: 20}]]));
    store.save(db, new Map([['Bridge', {x: 99, y: 1}]]));
    assert.deepEqual([...store.load(file)], [['Bridge', {x: 10, y: 20}]]);
    assert.deepEqual([...store.load(db)], [['Bridge', {x: 99, y: 1}]]);
    assert.equal(st.map.size, 2);
    assert.notEqual(sourceKey(file), sourceKey(db));
});

test('new schemas are not remembered; broken or failing storage is ignored', () => {
    const st = memoryStorage();
    const store = new PositionStore(st);
    store.save({kind: 'new', name: 'untitled', server: null}, new Map([['T', {x: 0, y: 0}]]));
    assert.equal(st.map.size, 0);
    const file = {kind: 'file', name: 'a.json', server: null};
    st.setItem(sourceKey(file), 'not json');
    assert.equal(store.load(file).size, 0);
    st.setItem(sourceKey(file), JSON.stringify({A: {x: 1, y: 2}, B: {x: 'no'}, C: null}));
    assert.deepEqual([...store.load(file)], [['A', {x: 1, y: 2}]]);
    const failing = new PositionStore({getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }});
    assert.equal(failing.load(file).size, 0);
    failing.save(file, new Map([['A', {x: 1, y: 2}]]));
});
