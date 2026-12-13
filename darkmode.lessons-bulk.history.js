// Download course: what was saved before, per course, so a later run can save only what is new
// (Daniel, 2026-12-11). Kept in extension storage on this device only, never sent. Each saved item is
// a hashed key (no file names or titles) with a signature: a content file's date from the course
// contents (or empty when DTU gives none), an activity page's or attachment's content hash.
(function () {
    'use strict';

    var STORE_KEY = 'dtuAfterDarkCourseDownloadsV1';
    var MAX_COURSES = 30;
    var MAX_ITEMS = 3000;

    function storage() {
        var s = globalThis.DTUAfterDarkStorage;
        if (!s || typeof s.storageLocalGet !== 'function') throw new Error('darkmode.lessons-bulk.history.js needs darkmode.storage.js');
        return s;
    }

    // Two 32-bit FNV-1a passes with different seeds, as 16 hex digits.
    function hashBytes(bytes) {
        var a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
        for (var i = 0; i < bytes.length; i++) {
            a = Math.imul(a ^ bytes[i], 0x01000193) >>> 0;
            b = Math.imul(b ^ bytes[i], 0x01000193) >>> 0;
        }
        return ('0000000' + a.toString(16)).slice(-8) + ('0000000' + b.toString(16)).slice(-8);
    }

    function hashText(text) {
        return hashBytes(new TextEncoder().encode(String(text)));
    }

    function itemKey(kind, id) {
        return hashText(kind + ':' + id);
    }

    // An activity page carries the time it was saved in its footer; the rest is what changes.
    function entrySig(entry) {
        if (!entry || !entry.bytes) return '';
        if (/\.html?$/i.test(String(entry.path || ''))) {
            var text = new TextDecoder().decode(entry.bytes).replace(/<footer>[\s\S]*?<\/footer>/g, '');
            return hashText(text);
        }
        return hashBytes(entry.bytes);
    }

    function cleanRecord(r) {
        if (!r || typeof r !== 'object' || !r.items || typeof r.items !== 'object') return null;
        var t = Number(r.t);
        return { t: isFinite(t) && t > 0 ? t : 0, items: r.items };
    }

    function readAll() {
        return new Promise(function (resolve) {
            var defaults = {};
            defaults[STORE_KEY] = null;
            storage().storageLocalGet(defaults, function (res) {
                var all = res && res[STORE_KEY];
                resolve(all && typeof all === 'object' ? all : {});
            });
        });
    }

    function read(ou) {
        if (!/^\d+$/.test(String(ou || ''))) return Promise.resolve(null);
        return readAll().then(function (all) { return cleanRecord(all[ou]); });
    }

    // True when the item was not saved before, or has changed since.
    function isNew(record, key, sig) {
        return !record || !Object.prototype.hasOwnProperty.call(record.items, key) || record.items[key] !== (sig || '');
    }

    // Adds what this run saved to the course's record; the oldest courses and items drop off first.
    function save(ou, saved, nowMs) {
        if (!/^\d+$/.test(String(ou || ''))) throw new Error('history save needs the numeric course id');
        return readAll().then(function (all) {
            var rec = cleanRecord(all[ou]) || { t: 0, items: {} };
            var items = {};
            Object.keys(rec.items).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(saved, k)) items[k] = rec.items[k]; });
            Object.keys(saved).forEach(function (k) { items[k] = saved[k] || ''; });
            var keys = Object.keys(items);
            if (keys.length > MAX_ITEMS) {
                var keep = {};
                keys.slice(keys.length - MAX_ITEMS).forEach(function (k) { keep[k] = items[k]; });
                items = keep;
            }
            all[ou] = { t: nowMs, items: items };
            var courses = Object.keys(all).filter(function (k) { return cleanRecord(all[k]); });
            courses.sort(function (x, y) { return all[y].t - all[x].t; });
            var next = {};
            courses.slice(0, MAX_COURSES).forEach(function (k) { next[k] = all[k]; });
            var put = {};
            put[STORE_KEY] = next;
            return storage().storageLocalSet(put).then(function () { return next[ou]; });
        });
    }

    // "3 Dec" this year, "3 Dec 2025" before, in Copenhagen time.
    function sinceLabel(record, nowMs) {
        if (!record || !record.t) return '';
        var opts = { day: 'numeric', month: 'short', timeZone: 'Europe/Copenhagen' };
        var year = function (ms) { return new Date(ms).toLocaleDateString('en-GB', { year: 'numeric', timeZone: 'Europe/Copenhagen' }); };
        if (year(record.t) !== year(nowMs || Date.now())) opts.year = 'numeric';
        return new Date(record.t).toLocaleDateString('en-GB', opts);
    }

    globalThis.DTUAfterDarkLessonsBulkHistory = {
        STORE_KEY: STORE_KEY,
        hashBytes: hashBytes,
        itemKey: itemKey,
        entrySig: entrySig,
        read: read,
        isNew: isNew,
        save: save,
        sinceLabel: sinceLabel
    };
})();
