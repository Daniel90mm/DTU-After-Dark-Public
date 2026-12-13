import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../darkmode.lessons-bulk.history.js', import.meta.url), 'utf8');

function load(initial) {
    const store = { dtuAfterDarkCourseDownloadsV1: initial ?? null };
    const ctx = vm.createContext({
        TextEncoder, TextDecoder, Math, Date, Object, Promise, Number,
        DTUAfterDarkStorage: {
            storageLocalGet(defaults, cb) { cb({ ...defaults, ...store }); },
            storageLocalSet(items) { Object.assign(store, JSON.parse(JSON.stringify(items))); return Promise.resolve(); }
        }
    });
    ctx.globalThis = ctx;
    vm.runInContext(SRC, ctx);
    return { h: ctx.DTUAfterDarkLessonsBulkHistory, store };
}

const enc = (s) => new TextEncoder().encode(s);

test('an activity page counts as changed only when more than its saved-on footer changes', () => {
    const { h } = load();
    const page = (body, day) => ({ path: 'Announcements/Week 1.html', bytes: enc('<html><body>' + body + '<footer>Saved on ' + day + '</footer></body></html>') });
    assert.equal(h.entrySig(page('Hello', '1 Dec')), h.entrySig(page('Hello', '9 Dec')));
    assert.notEqual(h.entrySig(page('Hello', '1 Dec')), h.entrySig(page('Hello, now with feedback', '1 Dec')));
    const pdf = { path: 'Assignments/a.pdf', bytes: enc('%PDF-1') };
    assert.match(h.entrySig(pdf), /^[0-9a-f]{16}$/);
});

test('isNew: unseen key, changed signature, or no record at all', () => {
    const { h } = load();
    const k = h.itemKey('f', 'https://learn.inside.dtu.dk/content/enforced/1/a.pdf');
    assert.doesNotMatch(k, /a\.pdf|learn/, 'keys hold no file names');
    const rec = { t: 1, items: { [k]: '2026-12-01T10:00:00.000Z' } };
    assert.equal(h.isNew(null, k, ''), true);
    assert.equal(h.isNew(rec, k, '2026-12-01T10:00:00.000Z'), false);
    assert.equal(h.isNew(rec, k, '2026-12-08T10:00:00.000Z'), true, 'a file DTU changed since is new');
    assert.equal(h.isNew(rec, h.itemKey('f', 'other'), ''), true);
});

test('save merges with what was saved before, per course, and read gives it back', async () => {
    const { h } = load({ '999': { t: 5, items: { x: '1' } } });
    await h.save('12345', { a: '1', b: '' }, 1000);
    await h.save('12345', { b: '2', c: '' }, 2000);
    const rec = await h.read('12345');
    assert.equal(rec.t, 2000);
    assert.deepEqual({ ...rec.items }, { a: '1', b: '2', c: '' });
    assert.deepEqual({ ...(await h.read('999')).items }, { x: '1' }, 'other courses stay');
    assert.equal(await h.read('not-a-course'), null);
    await assert.rejects(async () => h.save('abc', {}, 1), /numeric course id/);
});

test('only the 30 most recent courses are kept', async () => {
    const all = {};
    for (let i = 0; i < 30; i++) all[String(1000 + i)] = { t: 10 + i, items: { k: '' } };
    const { h, store } = load(all);
    await h.save('5', { k: '' }, 9999);
    const kept = Object.keys(store.dtuAfterDarkCourseDownloadsV1);
    assert.equal(kept.length, 30);
    assert.ok(kept.includes('5'));
    assert.ok(!kept.includes('1000'), 'the oldest course drops off');
});

test('the Last saved date is short this year and names the year before', () => {
    const { h } = load();
    const now = Date.UTC(2026, 11, 11, 12);
    assert.equal(h.sinceLabel({ t: Date.UTC(2026, 11, 3, 12) }, now), '3 Dec');
    assert.equal(h.sinceLabel({ t: Date.UTC(2025, 10, 20, 12) }, now), '20 Nov 2025');
    assert.equal(h.sinceLabel(null, now), '');
});
