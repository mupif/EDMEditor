/**
 * Tests of the DOM-free helpers of the canvas shapes (src/view/Shapes.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatCount, badgeWidth, BADGE} from '../src/view/Shapes.js';

test('entity counts on the badges are short', () => {
    assert.deepEqual([0, 7, 999, 1000, 1234, 9999, 35400, 999499, 999999, 1.25e6, 3.4e7, 2e12].map(formatCount),
        ['0', '7', '999', '1k', '1.2k', '10k', '35k', '999k', '1M', '1.3M', '34M', '2000G']);
    assert.ok(badgeWidth(3) >= BADGE.H && badgeWidth(3) < 2 * BADGE.H);
    assert.ok(badgeWidth(1234) > badgeWidth(12));
});
