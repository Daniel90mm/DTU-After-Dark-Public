import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

// background.grades.js with a bundle and a karakterer stub: which pages does a course page ask for?
function load(bundle, pages) {
    const asked = [];
    const ctx = { console, URL, encodeURIComponent, setTimeout, clearTimeout, AbortController, AbortSignal,
        chrome: { runtime: { getURL: f => 'ext://' + f } },
        fetch: async (url) => {
            if (url === 'ext://grade-data.json') return { ok: true, json: async () => bundle };
            asked.push(url);
            const html = pages[url.split('/').pop()];
            if (html === 'verify') throw new Error('human_check');
            return html == null ? { ok: false, status: 404, url } : { ok: true, status: 200, url, text: async () => html };
        } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['background.shared.js', 'background.grades.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx);
    return { grades: ctx.DTUAfterDarkGrades, asked };
}
const dist = n => ({ mode: 'graded', counts: { 12: n, 10: 0, 7: 0, 4: 0, '02': 0, '00': 0, '-3': 0 }, total: n, gradedTotal: n, passedTotal: n, failedTotal: 0, average: 12, passRate: 100 });

test('settled terms come from the bundle, only an unsettled newer exam asks karakterer', async () => {
    const bundle = { generatedAt: '2026-12-17T12:00:00Z', courses: { '02110': { 'Winter-2025': dist(150), 'Summer-2025': dist(20) } } };
    const { grades, asked } = load(bundle, {});
    const res = await grades.fetchGradeIterations('02110', ['Winter-2026', 'Summer-2026', 'Winter-2025', 'Summer-2025'], 4);
    assert.equal(res.ok, true);
    assert.equal(res.iterations[res.mainIndex].semester, 'Winter-2025');
    // Summer-2026 results were out by September, before the save: never asked. Winter-2026 may come out later.
    assert.deepEqual(asked.map(u => u.split('/').pop()), ['Winter-2026']);
});

test('a human check on the newer exam still shows the shipped terms', async () => {
    const bundle = { generatedAt: '2026-12-17T12:00:00Z', courses: { '02110': { 'Winter-2025': dist(150) } } };
    const { grades } = load(bundle, { 'Winter-2026': 'verify' });
    const res = await grades.fetchGradeIterations('02110', ['Winter-2026', 'Winter-2025'], 4);
    assert.equal(res.ok, true);
    assert.equal(res.iterations.length, 1);
});

test('a course missing from the bundle walks karakterer as before', async () => {
    const { grades, asked } = load({ generatedAt: '2026-12-17T12:00:00Z', courses: {} }, {});
    const res = await grades.fetchGradeIterations('99999', ['Winter-2025'], 4);
    assert.equal(res.ok, false);
    assert.ok(asked.length >= 1);
});
