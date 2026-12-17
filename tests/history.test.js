/**
 * Tests of the undo/redo history (src/model/History.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {History} from '../src/model/History.js';

/** A document holding one value, with its history. */
function setup(limit){
    const doc = {value: 0};
    const h = new History({capture: () => JSON.stringify(doc), restore: s => Object.assign(doc, JSON.parse(s)), limit});
    h.reset();
    return {doc, h};
}

test('undo and redo restore the recorded states', () => {
    const {doc, h} = setup();
    assert.equal(h.canUndo(), false);
    doc.value = 1; assert.equal(h.record(), true);
    doc.value = 2; h.record();
    h.undo(); assert.equal(doc.value, 1);
    h.undo(); assert.equal(doc.value, 0);
    h.undo(); assert.equal(doc.value, 0);   // nothing more to undo
    h.redo(); h.redo(); assert.equal(doc.value, 2);
    assert.equal(h.canRedo(), false);
});

test('a record without a change is not a step; a new step drops the undone ones', () => {
    const {doc, h} = setup();
    assert.equal(h.record(), false);
    doc.value = 1; h.record();
    doc.value = 2; h.record();
    h.undo();
    doc.value = 5; h.record();
    assert.equal(h.canRedo(), false);
    h.undo(); assert.equal(doc.value, 1);
});

test('the oldest steps are dropped beyond the limit; changes are signalled', () => {
    const {doc, h} = setup(3);
    let n = 0;
    h.onChange = () => n++;
    for(let i = 1; i <= 5; i++){ doc.value = i; h.record(); }
    assert.equal(h.states.length, 3);
    h.undo(); h.undo(); h.undo();
    assert.equal(doc.value, 3);
    assert.equal(n, 7);
    h.reset();
    assert.equal(h.canUndo(), false);
});

test('amend updates the current step without adding one', () => {
    const {doc, h} = setup();
    doc.value = 1; h.record();
    doc.value = 2; h.amend();
    assert.equal(h.states.length, 2);
    doc.value = 3; h.record();
    h.undo(); assert.equal(doc.value, 2);
});
