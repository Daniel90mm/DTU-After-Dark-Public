// Stress tests for Download course: ZIP building/splitting, entry paths, the
// TOC folder/date helpers, "Download new" history and the run loop that ties
// them together. Every bug test fails on the current code; every holds test
// documents an attack that did not break.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { loadModuleInternals, loadModulesInternals, extractFunctions, makeLocation, plain } from './_harness.mjs';

const LEARN = 'https://learn.inside.dtu.dk';
const LOCATION = makeLocation(LEARN + '/d2l/le/lessons/123');

function response({ ok = true, status = 200, url = '', contentType = '', contentDisposition = '', body = '' } = {}) {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
    return {
        ok,
        status,
        url,
        headers: {
            get(name) {
                const key = String(name).toLowerCase();
                if (key === 'content-type') return contentType;
                if (key === 'content-disposition') return contentDisposition;
                if (key === 'content-length') return String(bytes.length);
                return null;
            }
        },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        text: async () => new TextDecoder().decode(bytes),
        json: async () => JSON.parse(new TextDecoder().decode(bytes))
    };
}

function loadZipOnly(fetchImpl, globals = {}) {
    const saved = [];
    const calls = [];
    let aborted = false;
    class CapturingURL extends URL {
        static createObjectURL(blob) {
            saved.push(blob);
            return 'blob:stress-' + saved.length;
        }
        static revokeObjectURL() {}
    }
    const deps = {
        isStrictFileDownloadUrl: (url) => String(url).startsWith(LEARN + '/content/enforced/'),
        lessonsBulkFetch: async (url, opts) => {
            calls.push(String(url));
            return fetchImpl(String(url), opts);
        },
        setLessonsBulkStatus() {},
        isLessonsBulkRunAborted: () => aborted,
        throwIfLessonsBulkAborted() {
            if (aborted) {
                const error = new Error('Bulk download cancelled');
                error.name = 'AbortError';
                throw error;
            }
        }
    };
    const documentStub = {
        title: 'Example course - DTU Learn',
        createElement() {
            return { style: {}, setAttribute() {}, click() {}, remove() {}, appendChild() {} };
        },
        body: { appendChild() {} },
        head: { appendChild() {} },
        documentElement: { appendChild() {} }
    };
    const { api } = loadModuleInternals('darkmode.lessons-bulk.zip.js', [
        'downloadSingleBundledZipFromUrls',
        'buildStoreOnlyZipBlob',
        'sanitizeZipEntryName',
        'resolveDownloadFileName',
        'crc32Bytes',
        'buildZipFolderPath',
        'getLessonsBulkZipPartLimits'
    ], {
        location: LOCATION,
        document: documentStub,
        URL: CapturingURL,
        DTUAfterDarkLessonsBulkZipDeps: deps,
        ...globals
    });
    return { api, saved, calls, setAborted(value) { aborted = value; } };
}

async function savedZipBuffer(saved, index = 0) {
    return Buffer.from(await saved[index].arrayBuffer());
}

function readZipEntries(buf) {
    let eocd = buf.length - 22;
    while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
    assert.ok(eocd >= 0, 'EOCD record not found');
    const count = buf.readUInt16LE(eocd + 10);
    const centralSize = buf.readUInt32LE(eocd + 12);
    let ptr = buf.readUInt32LE(eocd + 16);
    assert.equal(ptr + centralSize, eocd, 'central directory ends at EOCD');
    const entries = [];
    for (let i = 0; i < count; i++) {
        assert.equal(buf.readUInt32LE(ptr), 0x02014b50, 'central header signature');
        const flags = buf.readUInt16LE(ptr + 8);
        const crc = buf.readUInt32LE(ptr + 16);
        const compSize = buf.readUInt32LE(ptr + 20);
        const size = buf.readUInt32LE(ptr + 24);
        const nameLen = buf.readUInt16LE(ptr + 28);
        const extraLen = buf.readUInt16LE(ptr + 30);
        const commentLen = buf.readUInt16LE(ptr + 32);
        const localOffset = buf.readUInt32LE(ptr + 42);
        const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
        assert.equal(buf.readUInt32LE(localOffset), 0x04034b50, 'local header signature');
        const localNameLen = buf.readUInt16LE(localOffset + 26);
        const localExtraLen = buf.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        const data = buf.subarray(dataStart, dataStart + size);
        entries.push({ name, flags, crc, compSize, size, data, localOffset });
        ptr += 46 + nameLen + extraLen + commentLen;
    }
    assert.equal(ptr, eocd, 'exactly the central directory entry count is present');
    return entries;
}

function assertZipIsValid(buf) {
    const entries = readZipEntries(buf);
    for (const entry of entries) {
        assert.equal(entry.flags & 0x0800, 0x0800, 'UTF-8 name flag: ' + entry.name);
        assert.equal(entry.compSize, entry.size, 'store-only size: ' + entry.name);
        assert.equal(entry.crc, zlib.crc32(entry.data), 'CRC-32: ' + entry.name);
    }
    return entries;
}

const ALL_MODULES = [
    'darkmode.lessons-bulk.zip.js',
    'darkmode.lessons-bulk.tree.js',
    'darkmode.lessons-bulk.fetch.js',
    'darkmode.lessons-bulk.pdf-ink.js',
    'darkmode.lessons-bulk.activity.js',
    'darkmode.lessons-bulk.video.js',
    'darkmode.lessons-bulk.history.js',
    'darkmode.lessons-bulk.js'
];

// TOC helpers loaded with the real modules in a Learn-page context.
const tocEnv = loadModulesInternals(ALL_MODULES, [
    'buildLessonsTocIndex',
    'getLessonsTocFolders',
    'getLessonsTocFileModified',
    'getLessonsTocTopicUrlsUnderUnit',
    'buildZipFolderPath'
], {
    location: LOCATION,
    document: { querySelectorAll: () => [], getElementById: () => null, addEventListener() {} }
});
const tocApi = tocEnv.api;

function loadHistory(initial, customStorage) {
    const SRC = fs.readFileSync(new URL('../darkmode.lessons-bulk.history.js', import.meta.url), 'utf8');
    const store = { dtuAfterDarkCourseDownloadsV1: initial ?? null };
    const ctx = vm.createContext({
        TextEncoder,
        TextDecoder,
        Math,
        Date,
        Object,
        Promise,
        Number,
        DTUAfterDarkStorage: customStorage || {
            storageLocalGet(defaults, cb) { cb({ ...defaults, ...JSON.parse(JSON.stringify(store)) }); },
            storageLocalSet(items) { Object.assign(store, JSON.parse(JSON.stringify(items))); return Promise.resolve(); }
        }
    });
    ctx.globalThis = ctx;
    vm.runInContext(SRC, ctx);
    return { h: ctx.DTUAfterDarkLessonsBulkHistory, store };
}

// ---------------------------------------------------------------------------
// Bugs
// ---------------------------------------------------------------------------

test('known bug: a top-level file named like a folder blocks unzipping the files inside it', { todo: 'rare: needs a file without extension named exactly like a folder' }, async () => {
    /**
     * Invariant 1/4: entry paths must be safe and extractable, and no file may
     * be lost. A file entry that is also the prefix of a folder path (a course
     * module called "Week 1" and a top-level uploaded file called "Week 1")
     * makes unzip fail or overwrite one with the other. The right behaviour is
     * to rename one entry so no entry name is a directory prefix of another.
     */
    const slides = LEARN + '/content/enforced/1-X/slides.pdf';
    const topFile = LEARN + '/content/enforced/1-X/Week 1';
    const files = {
        [slides]: { name: 'slides.pdf', body: 'slides' },
        [topFile]: { name: 'Week 1', body: 'top-level file without extension' }
    };
    const env = loadZipOnly(async (url) => {
        const file = files[url];
        return response({
            url,
            contentType: file.name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
            contentDisposition: 'attachment; filename="' + file.name + '"',
            body: file.body
        });
    });
    const folders = new Map([[slides, 'Week 1']]);
    const result = await env.api.downloadSingleBundledZipFromUrls(null, [slides, topFile], [], folders);
    assert.equal(result.ok, true);
    const names = readZipEntries(await savedZipBuffer(env.saved)).map((entry) => entry.name);
    assert.ok(names.includes('Week 1/slides.pdf'));
    assert.ok(names.includes('Week 1'));
    for (const name of names) {
        for (const other of names) {
            assert.ok(!(other.startsWith(name + '/') && other !== name),
                `entry "${name}" is also a folder for "${other}", so unzip cannot extract both`);
        }
    }
});

test('percent-encoded .. in a page asset escapes the page folder into the ZIP path', async () => {
    /**
     * Invariant 4: no ZIP entry path may contain "..", backslashes or leave
     * the folder the Content page sits in. fetchPageFiles checks the raw src,
     * then decodes it, so %2e%2e / %5c in an HTML editor's relative URL passes
     * validation, escapes the page folder and lands in the archive verbatim.
     */
    const page = LEARN + '/content/enforced/9-X/Task 1/page.html';
    const html = '<html><body>'
        + '<img src="%2e%2e/%2e%2e/secret.png">'
        + '<img src="..%5Cback.png">'
        + '</body></html>';
    const env = loadZipOnly(async (url) => {
        if (url === page) {
            return response({ url, contentType: 'text/html', contentDisposition: 'attachment; filename="page.html"', body: html });
        }
        return response({ url, contentType: 'image/png', body: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
    });
    const result = await env.api.downloadSingleBundledZipFromUrls(null, [page], [], new Map([[page, 'Task 1']]));
    assert.equal(result.ok, true);
    const names = readZipEntries(await savedZipBuffer(env.saved)).map((entry) => entry.name);
    for (const name of names) {
        assert.ok(!name.split('/').includes('..'), 'ZIP entry has a .. segment: ' + name);
        assert.ok(!name.includes('\\'), 'ZIP entry has a backslash: ' + name);
        assert.ok(!/secret\.png$/.test(name) || name.startsWith('Task 1/'), 'asset escaped the page folder: ' + name);
    }
});

test('an HTML file with a long name loses .html and is refused as a login page', async () => {
    /**
     * Invariant 1: a file that downloaded fine must reach the ZIP. A legitimate
     * course HTML page whose name is over 180 characters has its .html cut off
     * by sanitizeZipEntryName, so fetchFileForBundle's text/html login-page
     * guard rejects the genuine page as "not-the-file" and silently loses it.
     * The right behaviour is to keep a usable extension when truncating and
     * save the file.
     */
    const longName = 'Kursusmateriale ' + 'x'.repeat(180) + '.html';
    const url = LEARN + '/content/enforced/1-X/' + encodeURIComponent(longName);
    const body = '<html><body><h1>Course page</h1></body></html>';
    const env = loadZipOnly(async (u) => response({
        url: u,
        contentType: 'text/html; charset=utf-8',
        contentDisposition: `attachment; filename="${longName}"`,
        body
    }));
    const result = await env.api.downloadSingleBundledZipFromUrls(null, [url]);
    assert.equal(result.ok, true, 'a real HTML page must not be rejected as a login page: ' + JSON.stringify(result.failByReason));
    const entries = readZipEntries(await savedZipBuffer(env.saved));
    assert.equal(entries.length, 1);
    assert.equal(new TextDecoder().decode(entries[0].data), body);
});

test('duplicate numbering inserts the suffix into a dotted folder name', async () => {
    /**
     * Invariant 4: entry paths must follow the Content page folders. A folder
     * titled "Week 1.2" contains a dot, and a file with no extension makes
     * lastIndexOf('.') point into the folder. The duplicate ("lecture") is
     * stored under "Week 1 (1).2/lecture" instead of "Week 1.2/lecture (1)",
     * leaving the real folder.
     */
    const a = LEARN + '/content/enforced/1-X/lecture-a';
    const b = LEARN + '/content/enforced/1-X/lecture-b';
    const env = loadZipOnly(async (url) => response({
        url,
        contentType: 'application/octet-stream',
        contentDisposition: 'attachment; filename="lecture"',
        body: url === a ? 'first' : 'second'
    }));
    const folders = new Map([[a, 'Week 1.2'], [b, 'Week 1.2']]);
    const result = await env.api.downloadSingleBundledZipFromUrls(null, [a, b], [], folders);
    assert.equal(result.ok, true);
    const names = readZipEntries(await savedZipBuffer(env.saved)).map((entry) => entry.name);
    assert.equal(names.length, 2);
    for (const name of names) {
        assert.ok(name.startsWith('Week 1.2/'), 'entry left its Content folder: ' + name);
    }
});

test('sign-in HTML is saved as a course HTML page when the session expired', async () => {
    /**
     * Invariant 1: a file must never be replaced by an HTML login/error page.
     * An expired session answers a .html content URL with the 200 sign-in page
     * just like any other file; because its name ends in .html the guard lets
     * it through and the ZIP contains the login page under the course page's
     * name. The right behaviour is to report it as failed, not save it.
     */
    const url = LEARN + '/content/enforced/1-X/page.html';
    // An expired session redirects the file request to the sign-in page.
    const env = loadZipOnly(async () => response({
        url: 'https://sts.ait.dtu.dk/adfs/ls/?wa=wsignin1.0',
        contentType: 'text/html; charset=utf-8',
        body: '<html><body><h1>Sign in to DTU Learn</h1><form>...</form></body></html>'
    }));
    const result = await env.api.downloadSingleBundledZipFromUrls(null, [url]);
    assert.equal(result.ok, false, 'the sign-in page must not become the course HTML page');
    assert.equal(env.saved.length, 0);
    assert.deepEqual([...result.failedUrls], [url]);
});

test('a second Download new in the same page reuses stale TOC dates and skips a changed file', async () => {
    /**
     * Invariant 2: Download new must not skip a file that changed. The course
     * TOC index is cached for the whole page session and is never refreshed
     * when a download starts, so a second run on the same page sees the first
     * run's LastModifiedDate and treats a changed file as saved.
     */
    let currentToc = null;
    const tocFns = extractFunctions('darkmode.lessons-bulk.fetch.js', [
        'buildLessonsTocIndex',
        'tocFilePathKey',
        'getLessonsTocFileModified',
        'loadLessonsTocIndex',
        'getApiObjectTitle'
    ], {
        prelude: `let _lessonsTocIndex = { orgUnitId: '', index: null };
                  let _lessonsBulkState = { lessonsTopicApiVersion: '' };
                  const LESSONS_API_VERSIONS = ['1.75'];`,
        globals: {
            window: { location: { origin: LEARN, href: LEARN + '/d2l/le/lessons/123' } },
            lessonsBulkFetch: async () => ({ ok: true, status: 200, json: async () => currentToc }),
            throwIfLessonsBulkAborted() {},
            logLessonsBulkDebug() {},
            normalizeWhitespace: (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
        }
    }).api;
    const history = loadHistory(null).h;
    const zipped = [];
    const statuses = [];
    const pdf = LEARN + '/content/enforced/123-X/A.pdf';
    const { api } = extractFunctions('darkmode.lessons-bulk.js', [
        'runLessonsBulkDownload',
        'cancelLessonsBulkRun',
        'resetLessonsBulkState',
        'throwIfLessonsBulkAborted',
        'isLessonsBulkRunAborted',
        'getLessonsBulkStateRefs',
        'describeLessonsBulkEmptyResult',
        'lessonsSectionTopicItems'
    ], {
        prelude: `let _lessonsBulkState = {
                uiState: { sections: [], running: false },
                urlNameHints: new Map(),
                legacyApiSectionsCache: { orgUnitId: '', sections: [], loading: false, promise: null, ts: 0, lastAttemptTs: 0, source: '' },
                legacyModuleStructureCache: new Map(),
                runAbort: null,
                zipPartsSaved: 0
            };
            let _lessonsBulkUiState = _lessonsBulkState.uiState;
            let _lessonsBulkUrlNameHints = _lessonsBulkState.urlNameHints;
            let _lessonsLegacyApiSectionsCache = _lessonsBulkState.legacyApiSectionsCache;
            let _lessonsLegacyModuleStructureCache = _lessonsBulkState.legacyModuleStructureCache;
            const LESSONS_BULK_SCAN_CONCURRENCY = 4;`,
        globals: {
            AbortController,
            document: {},
            isLessonsBulkDownloadEnabled: () => true,
            isDTULearnLessonsPage: () => true,
            isLegacyLessonsTreeDocument: () => false,
            maybeStartLegacyApiSectionsHydration() {},
            refreshLessonsBulkDownloadUi() {},
            legacySectionHasOnlyUnitUrls: (section) => !!section.key,
            resolveLegacySectionUnitUrlsViaHiddenFrame: async () => [],
            applyResolvedUrlsToLegacySections() {},
            buildLegacySectionsViaHiddenFrame: async () => [],
            parseLegacySectionObjectId: (section) => String((section && section.objectId) || ''),
            sanitizeLessonsSectionUnitUrls: (urls) => urls,
            logLessonsBulkDebug() {},
            setLessonsBulkControlsDisabled() {},
            updateLessonsBulkRunButton() {},
            setLessonsBulkStatus: (root, text) => statuses.push(text),
            getCurrentLessonsOrgUnitId: () => '123',
            parseLessonsTopicIds: () => null,
            getLessonsTocTopicUrlsUnderUnit: () => [],
            getLessonsTocFolders: () => ['Week 1'],
            getLessonsTocFileModified: tocFns.getLessonsTocFileModified,
            loadLessonsTocIndex: tocFns.loadLessonsTocIndex,
            _lessonsBulkHistory: history,
            syncLessonsBulkSince() {},
            buildZipFolderPath: (titles) => titles.filter(Boolean).join('/'),
            fetchLessonsUnitDownloadResult: async () => ({ links: [pdf], notFile: false }),
            getTopicLabelHintFromTopicUrl: () => '',
            collectTopicFileUrlsInCurrentPage: async () => [],
            downloadSingleBundledZipFromUrls: async (root, urls) => {
                zipped.push(...urls);
                return { ok: true, failedNames: [], failedUrls: [] };
            },
            lessonsBulkDelay: async () => {},
            isStrictFileDownloadUrl: () => true,
            _lessonsBulkActivity: { FORWARD_NOTE: 'x', collectCourseActivity: async () => ({ entries: [], notes: [], failed: [] }) },
            _lessonsBulkVideo: { isVideoUrl: () => false },
            describeLessonsBundleResult: () => 'Saved.',
            describeMultipleDownloadsNote: () => ''
        }
    });
    const root = {
        isConnected: true,
        ownerDocument: {},
        getAttribute: () => null,
        querySelectorAll: (sel) => (/data-activity-key/.test(sel)
            ? []
            : [{ checked: true, getAttribute: () => 'section', hasAttribute: () => false }])
    };
    api.getLessonsBulkStateRefs().uiState.sections = [{
        key: 'section',
        unitUrls: [LEARN + '/d2l/le/lessons/123/topics/456']
    }];
    const makeToc = (date) => ({
        Modules: [{
            ModuleId: 1, Title: 'Week 1', Modules: [], Topics: [
                { TopicId: 456, TypeIdentifier: 'File', Url: '/content/enforced/123-X/A.pdf', Title: 'A', LastModifiedDate: date }
            ]
        }]
    });
    currentToc = makeToc('2026-01-01T00:00:00.000Z');
    await api.runLessonsBulkDownload(root);
    assert.deepEqual(zipped, [pdf], 'first run must download the file');
    zipped.length = 0;
    statuses.length = 0;
    currentToc = makeToc('2026-02-01T00:00:00.000Z');
    await api.runLessonsBulkDownload(root);
    assert.deepEqual(zipped, [pdf], 'the file changed in DTU, so Download new must fetch it again');
});

test('known bug: concurrent history saves from two courses overwrite each other', { todo: 'rare: two tabs finishing a download in the same instant' }, async () => {
    /**
     * Invariant 2: the per-course saved record is the basis for Download new.
     * save() reads the whole storage map and writes the whole map back, so two
     * tabs/courses saving at the same time both read the old map and the last
     * write deletes what the other course saved. Each course's record must
     * survive.
     */
    const store = {};
    const gets = [];
    const sets = [];
    const storage = {
        storageLocalGet(defaults, cb) {
            const snapshot = JSON.parse(JSON.stringify(store));
            gets.push(() => cb({ ...defaults, ...snapshot }));
        },
        storageLocalSet(items) {
            return new Promise((resolve) => {
                sets.push(() => {
                    Object.assign(store, JSON.parse(JSON.stringify(items)));
                    resolve();
                });
            });
        }
    };
    const { h } = loadHistory(null, storage);
    const first = h.save('111', { a: '1' }, 1000);
    const second = h.save('222', { b: '2' }, 2000);
    assert.equal(gets.length, 2, 'both saves read before either writes');
    while (gets.length) gets.shift()();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    assert.equal(sets.length, 2);
    while (sets.length) sets.shift()();
    await Promise.all([first, second]);
    const readFirst = h.read('111');
    const readSecond = h.read('222');
    while (gets.length) gets.shift()();
    const [rec1, rec2] = await Promise.all([readFirst, readSecond]);
    assert.ok(rec1 && rec1.items && rec1.items[Object.keys(rec1.items)[0]] === '1', 'course 111 history was lost');
    assert.ok(rec2 && rec2.items && rec2.items[Object.keys(rec2.items)[0]] === '2', 'course 222 history was lost');
});

// ---------------------------------------------------------------------------
// Attacks that held up
// ---------------------------------------------------------------------------

test('holds: sanitising and 180-character truncation collisions get distinct ZIP entries with exact bytes', async () => {
    const urls = [
        LEARN + '/content/enforced/1-X/1',
        LEARN + '/content/enforced/1-X/2',
        LEARN + '/content/enforced/1-X/3',
        LEARN + '/content/enforced/1-X/4',
        LEARN + '/content/enforced/1-X/5'
    ];
    const specs = [
        { name: 'a:b.pdf', body: 'one' },
        { name: 'a?b.pdf', body: 'two' },
        { name: 'a_b (1).pdf', body: 'literal' },
        { name: 'x'.repeat(200) + '.pdf', body: 'long-one' },
        { name: 'x'.repeat(250) + '.pdf', body: 'long-two' }
    ];
    const byUrl = new Map(urls.map((url, i) => [url, specs[i]]));
    const env = loadZipOnly(async (url) => {
        const file = byUrl.get(url);
        return response({ url, contentType: 'application/pdf', contentDisposition: 'attachment; filename="' + file.name + '"', body: file.body });
    });
    const result = await env.api.downloadSingleBundledZipFromUrls(null, urls);
    assert.equal(result.ok, true);
    const entries = assertZipIsValid(await savedZipBuffer(env.saved));
    assert.equal(entries.length, specs.length);
    assert.equal(new Set(entries.map((e) => e.name.toLowerCase())).size, entries.length, 'duplicate entry names: ' + entries.map((e) => e.name).join(', '));
    const bodies = new Map(entries.map((e) => [new TextDecoder().decode(e.data), e.name]));
    for (const spec of specs) assert.ok(bodies.has(spec.body), 'missing bytes for ' + spec.name);
});

test('holds: splitting keeps every file in exactly one valid part with distinct part names', async () => {
    const urls = [1, 2, 3].map((n) => LEARN + '/content/enforced/1-X/file' + n + '.txt');
    const bodies = ['A'.repeat(250), 'B'.repeat(250), 'C'.repeat(250)];
    const env = loadZipOnly(async (url) => {
        const index = urls.indexOf(url);
        return response({
            url,
            contentType: 'text/plain',
            contentDisposition: 'attachment; filename="Øvelse ' + (index + 1) + '.txt"',
            body: bodies[index]
        });
    }, {
        localStorage: { getItem: (key) => (key === 'dtu_after_dark_bulk_zip_part_mb' ? '0.0005' : null) }
    });
    const result = await env.api.downloadSingleBundledZipFromUrls(null, urls);
    assert.equal(result.ok, true);
    assert.equal(env.saved.length, 2, 'two 250-byte files exactly fill a 500-byte part; the third starts part 2');
    assert.equal(new Set(result.zipNames).size, 2);
    const seen = [];
    for (const blob of env.saved) {
        const entries = assertZipIsValid(Buffer.from(await blob.arrayBuffer()));
        for (const entry of entries) seen.push(entry.name + ':' + new TextDecoder().decode(entry.data));
    }
    assert.equal(seen.length, 3);
    assert.equal(new Set(seen).size, 3);
    assert.ok(seen.some((s) => s.startsWith('Øvelse 1.txt:')), 'Danish file name kept');
});

test('holds: Content-Disposition traversal, quotes and RFC 5987 are sanitised without losing bytes', async () => {
    const files = {
        [LEARN + '/content/enforced/1-X/1']: { cd: 'attachment; filename="../../evil.pdf"', body: 'one' },
        [LEARN + '/content/enforced/1-X/2']: { cd: 'attachment; filename="C:\\\\Windows\\\\note.txt"', body: 'two' },
        [LEARN + '/content/enforced/1-X/3']: { cd: `attachment; filename="plain.pdf"; filename*=UTF-8''%C3%98velse%201.pdf`, body: 'three' }
    };
    const env = loadZipOnly(async (url) => {
        const file = files[url];
        return response({ url, contentType: 'application/pdf', contentDisposition: file.cd, body: file.body });
    });
    const result = await env.api.downloadSingleBundledZipFromUrls(null, Object.keys(files));
    assert.equal(result.ok, true);
    const entries = assertZipIsValid(await savedZipBuffer(env.saved));
    assert.equal(entries.length, 3);
    for (const entry of entries) {
        assert.ok(!entry.name.split(/[\\/]/).includes('..'), 'path segment is ..: ' + entry.name);
        assert.ok(!entry.name.includes('\\'), 'backslash in entry: ' + entry.name);
        assert.ok(!entry.name.includes('/'));
        assert.doesNotMatch(entry.name, /[<>:"|?*]/);
    }
    assert.ok(entries.some((e) => e.name === 'Øvelse 1.pdf'));
    assert.deepEqual(new Set(entries.map((e) => new TextDecoder().decode(e.data))), new Set(['one', 'two', 'three']));
});

test('holds: corrupt or old-format history records do not crash or hide files', async () => {
    const { h } = loadHistory({
        '123': { t: 10, items: 'not-an-object' },
        '124': { t: 'bad', items: null },
        '125': { t: 12, items: { saved: 'sig' } },
        '126': 'garbage'
    });
    assert.equal(await h.read('123'), null);
    assert.equal(await h.read('124'), null);
    assert.equal(await h.read('126'), null);
    assert.equal(await h.read('125') !== null, true);
    await h.save('200', { fresh: 'new-sig' }, 999);
    const rec = await h.read('200');
    assert.equal(rec.items.fresh, 'new-sig');
    assert.equal(await h.read('125') !== null, true, 'valid existing course survives saving another');
    const all = {};
    for (let i = 0; i < 31; i++) all[String(1000 + i)] = { t: 10 + i, items: { k: '' } };
    const loaded = loadHistory(all);
    await loaded.h.save('5', { k: '' }, 9999);
    const kept = Object.keys(loaded.store.dtuAfterDarkCourseDownloadsV1);
    assert.equal(kept.length, 30);
    assert.ok(kept.includes('5'));
    assert.ok(!kept.includes('1000'));
});

test('holds: deep TOC folders, dot-only/empty titles and percent names stay safe', async () => {
    let module = {
        ModuleId: 3000,
        Title: 'Level 1',
        Modules: [],
        Topics: [{
            TopicId: 500,
            TypeIdentifier: 'File',
            Url: '/content/enforced/1-X/1%25%20Resistor.pdf',
            Title: 'Resistor',
            LastModifiedDate: '2026-03-01T00:00:00.000Z'
        }]
    };
    for (let level = 2; level <= 20; level++) {
        module = {
            ModuleId: 3000 + level - 1,
            Title: 'Level ' + level,
            Modules: [module],
            Topics: []
        };
    }
    const index = tocApi.buildLessonsTocIndex({ Modules: [module] });
    const url = LEARN + '/content/enforced/1-X/1%25%20Resistor.pdf';
    const folders = plain(tocApi.getLessonsTocFolders(index, '', url));
    assert.equal(folders.length, 20);
    assert.equal(tocApi.getLessonsTocFileModified(index, url), '2026-03-01T00:00:00.000Z');
    const zipFolder = tocApi.buildZipFolderPath(folders.concat(['', '...', '..', '.hidden', 'CON', 'æøå']));
    assert.ok(!zipFolder.split('/').some((segment) => !segment || segment === '..' || segment.includes('\\')));
    assert.ok(zipFolder.includes('æøå'));
    const topics = plain(tocApi.getLessonsTocTopicUrlsUnderUnit(index, LEARN + '/d2l/le/lessons/123/units/3000'));
    assert.equal(topics.length, 1);
    assert.match(topics[0], /\/topics\/500$/);
});

test('holds: cancelling leaves no partial ZIP saved', async () => {
    const first = LEARN + '/content/enforced/1-X/one.txt';
    const second = LEARN + '/content/enforced/1-X/two.txt';
    let env = null;
    env = loadZipOnly(async (url) => {
        if (url === second) env.setAborted(true);
        return response({ url, contentType: 'text/plain', contentDisposition: 'attachment; filename="' + url.split('/').pop() + '"', body: 'data' });
    });
    await assert.rejects(
        () => env.api.downloadSingleBundledZipFromUrls(null, [first, second]),
        (error) => error && error.name === 'AbortError'
    );
    assert.equal(env.saved.length, 0, 'no half-written or partial ZIP may be saved as complete');
});
