/**
 * Tests of the text forms of the inspector (src/view/forms.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseShape, formatShape, parseImplicit, formatImplicit, linkName, FieldError} from '../src/view/forms.js';

test('shapes: separators, brackets, scalars, errors', () => {
    assert.deepEqual(parseShape(''), []);
    assert.deepEqual(parseShape('3'), [3]);
    assert.deepEqual(parseShape('-1, 3'), [-1, 3]);
    assert.deepEqual(parseShape('[-1,3]'), [-1, 3]);
    assert.deepEqual(parseShape('3x3'), [3, 3]);
    assert.deepEqual(parseShape('2 × 4 × 5'), [2, 4, 5]);
    assert.throws(() => parseShape('3, a'), FieldError);
    assert.throws(() => parseShape('1.5'), FieldError);
    assert.equal(formatShape([-1, 3]), '-1, 3');
    assert.deepEqual(parseShape(formatShape([-1, 3])), [-1, 3]);
});

test('implicit keys: lines, integers, errors', () => {
    assert.deepEqual(parseImplicit(''), {});
    assert.deepEqual(parseImplicit('DataID: PID_Length\nClassName = Property\n\ncount: 3'),
        {DataID: 'PID_Length', ClassName: 'Property', count: 3});
    assert.deepEqual(parseImplicit('url: http://x:80/y'), {url: 'http://x:80/y'});
    assert.throws(() => parseImplicit('novalue'), FieldError);
    assert.throws(() => parseImplicit('a: 1\na: 2'), FieldError);
    const v = {DataID: 'PID_Length', n: 2};
    assert.deepEqual(parseImplicit(formatImplicit(v)), v);
});

test('default names of link attributes', () => {
    assert.equal(linkName('Segment', false), 'segment');
    assert.equal(linkName('Segment', true), 'segments');
    assert.equal(linkName('CrossSection', false), 'crossSection');
    assert.equal(linkName('Status', true), 'status');
});
