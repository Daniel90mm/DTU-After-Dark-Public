import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFunctions } from './_harness.mjs';

// A ticked section covers every section below it: those boxes read checked and greyed, and a run skips them.
function box(key, parent) {
    const attrs = new Map([['data-section-key', key]]);
    if (parent) attrs.set('data-parent-key', parent);
    const row = { classList: { toggle(c, on) { row['is_' + c] = on; } }, removeAttribute() {}, set title(v) { row._title = v; } };
    return {
        checked: false, disabled: false, row,
        getAttribute: (n) => (attrs.has(n) ? attrs.get(n) : null),
        setAttribute: (n, v) => attrs.set(n, v),
        removeAttribute: (n) => attrs.delete(n),
        hasAttribute: (n) => attrs.has(n),
        closest: () => row
    };
}

test('a selected section covers the sections below it, and un-selecting frees them', () => {
    const { api } = extractFunctions('darkmode.lessons-bulk.js', ['lessonsBulkSectionBoxes', 'lessonsBulkDescendantBoxes', 'syncLessonsBulkCoverage']);
    const week = box('week'), lecture = box('lec', 'week'), maple = box('maple', 'lec'), other = box('other');
    const root = { classList: { contains: () => false }, querySelectorAll: () => [week, lecture, maple, other] };

    assert.deepEqual(Array.from(api.lessonsBulkDescendantBoxes(root, 'week'), (c) => c.getAttribute('data-section-key')), ['lec', 'maple']);

    const selected = new Set(['week']);
    api.syncLessonsBulkCoverage(root, selected);
    assert.deepEqual([week, lecture, maple, other].map((c) => c.checked), [true, true, true, false]);
    assert.deepEqual([week, lecture, maple, other].map((c) => c.hasAttribute('data-covered')), [false, true, true, false]);
    assert.ok(lecture.disabled && maple.disabled && !week.disabled);

    selected.delete('week');
    api.syncLessonsBulkCoverage(root, selected);
    assert.deepEqual([week, lecture, maple, other].map((c) => c.checked), [false, false, false, false]);
    assert.ok(!lecture.disabled && !lecture.hasAttribute('data-covered'));
});
