import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { extractFunctions, loadModulesInternals, makeLocation, plain } from './_harness.mjs';

// A non-Learn host keeps the module's page-load init from running.
const location = makeLocation('https://learn.inside.dtu.dk/d2l/le/lessons/123');
const { api } = loadModulesInternals(['darkmode.lessons-bulk.zip.js', 'darkmode.lessons-bulk.tree.js', 'darkmode.lessons-bulk.fetch.js', 'darkmode.lessons-bulk.pdf-ink.js', 'darkmode.lessons-bulk.activity.js', 'darkmode.lessons-bulk.video.js', 'darkmode.lessons-bulk.history.js', 'darkmode.lessons-bulk.js'], [
    'toAbsoluteSamePageUrl',
    'decodeEscapedUrlText',
    'isLikelyDownloadUrl',
    'isStrictFileDownloadUrl',
    'getFilenameFromContentDisposition',
    'getFilenameFromUrl',
    'hasFilenameExtension',
    'isGenericDownloadFileName',
    'getExtensionFromUrlPath',
    'getExtensionFromContentType',
    'resolveDownloadFileName',
    'sanitizeZipEntryName',
    'crc32Bytes',
    'buildStoreOnlyZipBlob',
    'buildLessonsTocIndex',
    'classifyTopicFromTocIndex',
    'buildZipFolderPath',
    'shouldStartNewZipPart',
    'isTooLargeForZipEntry',
    'getZipPartFileName'
], { location: { ...location, hostname: 'not-learn.test' } });

// The URL checks compare against the page host, so give them the real one.
const learnModule = loadModulesInternals(['darkmode.lessons-bulk.zip.js', 'darkmode.lessons-bulk.tree.js', 'darkmode.lessons-bulk.fetch.js', 'darkmode.lessons-bulk.pdf-ink.js', 'darkmode.lessons-bulk.activity.js', 'darkmode.lessons-bulk.video.js', 'darkmode.lessons-bulk.history.js', 'darkmode.lessons-bulk.js'], [
    'isLikelyDownloadUrl',
    'isStrictFileDownloadUrl',
    'classifyTopicFromTocIndex',
    'getLessonsTocFolders',
    'getLessonsTocTopicUrlsUnderUnit'
], {
    location,
    document: { querySelectorAll: () => [], getElementById: () => null, addEventListener() {} }
});
const learn = learnModule.api;
const learnToc = learnModule.api;

const LEARN = 'https://learn.inside.dtu.dk';

test('relative URLs resolve; javascript: and mailto: are dropped', () => {
    assert.equal(api.toAbsoluteSamePageUrl('/content/enforced/1/a.pdf', LEARN + '/d2l/x'), LEARN + '/content/enforced/1/a.pdf');
    assert.equal(api.toAbsoluteSamePageUrl('javascript:alert(1)', LEARN), '');
    assert.equal(api.toAbsoluteSamePageUrl('  MAILTO:a@b.dk', LEARN), '');
    assert.equal(api.toAbsoluteSamePageUrl('', LEARN), '');
});

test('escaped URLs from inline JSON and HTML attributes decode', () => {
    assert.equal(api.decodeEscapedUrlText('"https:\\/\\/learn.inside.dtu.dk\\/a.pdf?x=1&amp;y=2",'),
        'https://learn.inside.dtu.dk/a.pdf?x=1&y=2');
    assert.equal(api.decodeEscapedUrlText('https\\u003a\\u002f\\u002fa.dk\\u002fb'), 'https://a.dk/b');
});

test('only same-host course files count as downloads', () => {
    const yes = [
        LEARN + '/content/enforced/296283-XX/slides',
        LEARN + '/files/week1.pdf',
        LEARN + '/x/notebook.ipynb?v=2',
        LEARN + '/x/lab.m'
    ];
    const no = [
        'https://evil.example/content/enforced/a.pdf',
        LEARN + '/d2l/le/lessons/123/topics/4',
        LEARN + '/d2l/error/404.pdf',
        LEARN + '/lib/bsi/icon.svg',
        LEARN + '/app/bundle.js',
        LEARN + '/some/page',
        'ftp://learn.inside.dtu.dk/a.pdf'
    ];
    for (const url of yes) assert.equal(learn.isStrictFileDownloadUrl(url), true, url);
    for (const url of no) assert.equal(learn.isStrictFileDownloadUrl(url), false, url);
});

test('course files are downloads whatever their type; page assets are not', () => {
    assert.equal(learn.isStrictFileDownloadUrl(LEARN + '/content/enforced/293867-X/led-diag.svg'), true, 'an SVG the teacher uploaded');
    assert.equal(learn.isStrictFileDownloadUrl(LEARN + '/content/enforced/293867-X/sketch.js'), true);
    assert.equal(learn.isStrictFileDownloadUrl(LEARN + '/lib/bsi/icon.svg'), false);
    assert.equal(learn.isStrictFileDownloadUrl(LEARN + '/d2l/img/logo.svg'), false);
});

test('URL file names keep short, long and odd extensions and a literal percent sign', () => {
    assert.equal(api.getFilenameFromUrl(LEARN + '/content/enforced/1/22051_mfile_template.m'), '22051_mfile_template.m');
    assert.equal(api.getFilenameFromUrl(LEARN + '/content/enforced/1/fishery_model.insightmaker'), 'fishery_model.insightmaker');
    assert.equal(api.getFilenameFromUrl(LEARN + '/content/enforced/1/ELEGOO%20Kit%200.25W%201%25%20Resistor.pdf'), 'ELEGOO Kit 0.25W 1% Resistor.pdf');
    assert.equal(api.getFilenameFromUrl(LEARN + '/content/enforced/1/bad%E0name.pdf'), 'bad%E0name.pdf');
});

test('Content-Disposition filenames: RFC 5987 form wins and is decoded', () => {
    assert.equal(api.getFilenameFromContentDisposition(`attachment; filename="plain.pdf"; filename*=UTF-8''%C3%98velse%201.pdf`), 'Øvelse 1.pdf');
    assert.equal(api.getFilenameFromContentDisposition('attachment; filename="Week 1.pdf"'), 'Week 1.pdf');
    assert.equal(api.getFilenameFromContentDisposition('inline'), '');
    assert.equal(api.getFilenameFromContentDisposition(`attachment; filename*=UTF-8''bad%E0`), 'bad%E0');
});

test('URL filenames and extensions', () => {
    assert.equal(api.getFilenameFromUrl(LEARN + '/c/e/Lecture%201.pdf?a=1'), 'Lecture 1.pdf');
    assert.equal(api.getFilenameFromUrl(LEARN + '/c/e/folder/'), 'downloaded-file');
    assert.equal(api.getExtensionFromUrlPath(LEARN + '/a/B.PDF'), '.pdf');
    assert.equal(api.getExtensionFromUrlPath(LEARN + '/a/noext'), '');
    assert.equal(api.hasFilenameExtension('x.docx'), true);
    assert.equal(api.hasFilenameExtension('README'), false);
    // A version number is not an extension, so "Lecture 5.1" still gets ".pdf" appended.
    assert.equal(api.hasFilenameExtension('Lecture 5.1'), false);
    assert.equal(api.hasFilenameExtension('notes.7z'), true);
});

test('generic names are recognised so a better hint can replace them', () => {
    for (const name of ['', 'download', 'download.pdf', 'file-3', 'downloaded-file', 'FILE']) {
        assert.equal(api.isGenericDownloadFileName(name), true, name);
    }
    assert.equal(api.isGenericDownloadFileName('Lecture 3.pdf'), false);
});

test('content types map to extensions, including C/C++ source variants', () => {
    assert.equal(api.getExtensionFromContentType('application/pdf; charset=binary'), '.pdf');
    assert.equal(api.getExtensionFromContentType('application/vnd.openxmlformats-officedocument.presentationml.presentation'), '.pptx');
    assert.equal(api.getExtensionFromContentType('text/x-c++src'), '.cpp');
    assert.equal(api.getExtensionFromContentType('text/x-c'), '.c');
    assert.equal(api.getExtensionFromContentType('application/octet-stream'), '');
});

test('resolved names fall back sensibly and gain an extension', () => {
    assert.equal(api.resolveDownloadFileName(LEARN + '/c/e/slides', '', 'application/pdf', 0), 'downloaded-file.pdf');
    assert.equal(api.resolveDownloadFileName(LEARN + '/c/e/x', 'attachment; filename="Notes"', 'text/plain', 4), 'Notes.txt');
});

test('zip entry names cannot escape the archive or break file systems', () => {
    assert.equal(api.sanitizeZipEntryName('../../etc/passwd', 'f'), '_.._etc_passwd');
    assert.equal(api.sanitizeZipEntryName('a:b*c?"d<e>f|g', 'f'), 'a_b_c__d_e_f_g');
    assert.equal(api.sanitizeZipEntryName('...hidden...', 'f'), 'hidden');
    assert.equal(api.sanitizeZipEntryName('   ', 'fallback'), 'fallback');
    assert.equal(api.sanitizeZipEntryName('x'.repeat(300), 'f').length, 180);
    assert.doesNotMatch(api.sanitizeZipEntryName('a\u0000b\u001fc', 'f'), /[\u0000-\u001f]/);
    // Windows: no trailing dot or space, no device names, no half emoji at the cut.
    assert.equal(api.sanitizeZipEntryName('Week 1 .', 'f'), 'Week 1');
    assert.equal(api.sanitizeZipEntryName('x'.repeat(179) + ' yy', 'f'), 'x'.repeat(179));
    // A long name keeps its extension.
    assert.equal(api.sanitizeZipEntryName('x'.repeat(178) + ' .y', 'f'), 'x'.repeat(178) + '.y');
    assert.equal(api.sanitizeZipEntryName('x'.repeat(300) + '.pdf', 'f'), 'x'.repeat(176) + '.pdf');
    assert.equal(api.sanitizeZipEntryName('CON', 'f'), '_CON');
    assert.equal(api.sanitizeZipEntryName('nul.txt', 'f'), '_nul.txt');
    assert.equal(api.sanitizeZipEntryName('Console.pdf', 'f'), 'Console.pdf');
    assert.equal(api.sanitizeZipEntryName('x'.repeat(179) + '\u{1F600}', 'f'), 'x'.repeat(179));
});

test('CRC-32 matches zlib', () => {
    for (const text of ['', 'a', 'The quick brown fox', 'æøå'.repeat(50)]) {
        const bytes = new TextEncoder().encode(text);
        assert.equal(api.crc32Bytes(bytes), zlib.crc32(bytes), text);
    }
});

test('the store-only zip is structurally valid and round-trips its files', async () => {
    const files = [
        { name: 'Week 1/Øvelse.txt', bytes: new TextEncoder().encode('hello'), date: new Date(2026, 8, 26, 14, 30, 10) },
        { name: 'empty.bin', bytes: new Uint8Array(0) },
        { name: 'b.bin', bytes: Uint8Array.from({ length: 1000 }, (_, i) => i % 256) }
    ];
    const blob = api.buildStoreOnlyZipBlob(files);
    assert.equal(blob.type, 'application/zip');
    const buf = Buffer.from(await blob.arrayBuffer());

    const eocd = buf.length - 22;
    assert.equal(buf.readUInt32LE(eocd), 0x06054b50);
    assert.equal(buf.readUInt16LE(eocd + 10), files.length);
    let ptr = buf.readUInt32LE(eocd + 16);
    assert.equal(ptr + buf.readUInt32LE(eocd + 12), eocd, 'central directory ends at EOCD');

    for (const file of files) {
        assert.equal(buf.readUInt32LE(ptr), 0x02014b50);
        assert.equal(buf.readUInt16LE(ptr + 8) & 0x0800, 0x0800, 'UTF-8 name flag');
        const nameLen = buf.readUInt16LE(ptr + 28);
        const localOffset = buf.readUInt32LE(ptr + 42);
        assert.equal(buf.toString('utf8', ptr + 46, ptr + 46 + nameLen), file.name);

        assert.equal(buf.readUInt32LE(localOffset), 0x04034b50);
        const size = buf.readUInt32LE(localOffset + 18);
        const localNameLen = buf.readUInt16LE(localOffset + 26);
        const dataStart = localOffset + 30 + localNameLen;
        const data = buf.subarray(dataStart, dataStart + size);
        assert.deepEqual(new Uint8Array(data), file.bytes);
        assert.equal(buf.readUInt32LE(localOffset + 14), zlib.crc32(data));
        ptr += 46 + nameLen;
    }

    const dosTime = buf.readUInt16LE(10);
    const dosDate = buf.readUInt16LE(12);
    assert.deepEqual([dosDate >> 9, (dosDate >> 5) & 15, dosDate & 31], [2026 - 1980, 9, 26]);
    assert.deepEqual([dosTime >> 11, (dosTime >> 5) & 63, (dosTime & 31) * 2], [14, 30, 10]);
});

// Shape of GET /d2l/api/le/<v>/<ou>/content/toc (trimmed to the fields used).
const TOC = {
    Modules: [{
        ModuleId: 1240010, Title: 'Week 1', Topics: [
            { TopicId: 1250101, TypeIdentifier: 'File', Url: '/content/enforced/326408-X/Week 1 slides.pdf', Title: 'Slides' },
            { TopicId: 1250102, TypeIdentifier: 'Link', Url: 'https://doi.org/10.1/abc', Title: 'Paper' },
            { TopicId: 1250103, TypeIdentifier: 'Link', Url: '/d2l/common/dialogs/quickLink/quickLink.d2l?ou=1', Title: 'Submit' }
        ],
        Modules: [{
            ModuleId: 1240011, Title: 'Sub', Topics: [
                { TopicId: 1250104, TypeIdentifier: 'File', Url: '/content/enforced/326408-X/page.html', Title: 'Web page' },
                { TopicId: 1250105, TypeIdentifier: 'File', Url: '/d2l/lor/viewer/x', Title: 'Odd file' }
            ], Modules: []
        }]
    }]
};

test('the course TOC indexes every topic, nested modules included', () => {
    const index = api.buildLessonsTocIndex(TOC);
    assert.equal(index.size, 5);
    assert.equal(index.get('1250104').type, 'File');
    assert.equal(api.buildLessonsTocIndex(null).size, 0);
    assert.equal(api.buildLessonsTocIndex({ Modules: 'nope' }).size, 0);
});

test('TOC classification: files resolve directly, links are never files', () => {
    const index = api.buildLessonsTocIndex(TOC);
    const topic = (id) => LEARN + '/d2l/le/lessons/326408/topics/' + id;
    assert.deepEqual(learnClassify(index, topic(1250101)), { links: [LEARN + '/content/enforced/326408-X/Week%201%20slides.pdf'], notFile: false });
    assert.deepEqual(learnClassify(index, topic(1250102)), { links: [], notFile: true });
    assert.deepEqual(learnClassify(index, topic(1250103)), { links: [], notFile: true });
    // Course-authored HTML pages are bundled as themselves, as the API path always did.
    assert.deepEqual(learnClassify(index, topic(1250104)), { links: [LEARN + '/content/enforced/326408-X/page.html'], notFile: false });
});

test('TOC file URLs with a literal percent sign are encoded, not left invalid', () => {
    const index = api.buildLessonsTocIndex({ Modules: [{ ModuleId: 1240020, Title: 'Kit', Topics: [
        { TopicId: 1250201, TypeIdentifier: 'File', Url: '/content/enforced/293867-X/ELEGOO Kit 0.25W 1% Resistor.pdf', Title: 'Resistor' },
        { TopicId: 1250202, TypeIdentifier: 'File', Url: '/content/enforced/293867-X/Already%20encoded.pdf', Title: 'Encoded' }
    ], Modules: [] }] });
    const topic = (id) => LEARN + '/d2l/le/lessons/293867/topics/' + id;
    assert.deepEqual(learnClassify(index, topic(1250201)).links, [LEARN + '/content/enforced/293867-X/ELEGOO%20Kit%200.25W%201%25%20Resistor.pdf']);
    assert.deepEqual(learnClassify(index, topic(1250202)).links, [LEARN + '/content/enforced/293867-X/Already%20encoded.pdf']);
});

test('TOC classification falls back for anything it cannot answer', () => {
    const index = api.buildLessonsTocIndex(TOC);
    const topic = (id) => LEARN + '/d2l/le/lessons/326408/topics/' + id;
    assert.equal(learnClassify(index, topic(1250105)), null, 'non-enforced file URLs use the old path');
    assert.equal(learnClassify(index, topic(1259999)), null, 'unknown topic');
    assert.equal(learnClassify(index, LEARN + '/d2l/le/lessons/326408/units/1240010'), null, 'units are not topics');
    assert.equal(learnClassify(null, topic(1250101)), null, 'no index loaded');
});

test('ZIP folders follow the course contents: by the file, then by the page it was found on', () => {
    const index = api.buildLessonsTocIndex(TOC);
    const folders = (page, file) => plain(learnToc.getLessonsTocFolders(index, page, file));
    const topic = (id) => LEARN + '/d2l/le/lessons/326408/topics/' + id;
    const unit = (id) => LEARN + '/d2l/le/lessons/326408/units/' + id;
    assert.deepEqual(folders(topic(1250101)), ['Week 1']);
    assert.deepEqual(folders(topic(1250104)), ['Week 1', 'Sub']);
    assert.deepEqual(folders(unit(1240011)), ['Week 1', 'Sub']);
    // A file found while scanning the parent unit still lands in its own sub-module.
    assert.deepEqual(folders(unit(1240010), LEARN + '/content/enforced/326408-X/page.html?ou=326408'), ['Week 1', 'Sub']);
    assert.deepEqual(folders(unit(1240010), LEARN + '/content/enforced/326408-X/Week%201%20slides.pdf'), ['Week 1']);
    assert.equal(learnToc.getLessonsTocFolders(index, topic(1259999)), null);
    assert.equal(learnToc.getLessonsTocFolders(null, topic(1250101)), null);
});

test('a unit page gets every topic below it from the course TOC, sub-modules included', () => {
    const index = api.buildLessonsTocIndex(TOC);
    const unit = (id) => LEARN + '/d2l/le/lessons/326408/units/' + id;
    const topic = (id) => LEARN + '/d2l/le/lessons/326408/topics/' + id;
    assert.deepEqual(plain(learnToc.getLessonsTocTopicUrlsUnderUnit(index, unit(1240010))),
        [1250101, 1250102, 1250103, 1250104, 1250105].map(topic));
    assert.deepEqual(plain(learnToc.getLessonsTocTopicUrlsUnderUnit(index, unit(1240011))), [1250104, 1250105].map(topic));
    assert.deepEqual(plain(learnToc.getLessonsTocTopicUrlsUnderUnit(index, unit(1249999))), [], 'module not in the TOC');
    assert.deepEqual(plain(learnToc.getLessonsTocTopicUrlsUnderUnit(null, unit(1240010))), [], 'no TOC loaded');
    assert.deepEqual(plain(learnToc.getLessonsTocTopicUrlsUnderUnit(index, topic(1250101))), [], 'a topic URL is not a unit');
});

test('ZIP folder paths: each title is one safe folder, empty titles dropped', () => {
    assert.equal(api.buildZipFolderPath(['Week 1', 'Lab: A/B', '  ', '...Notes.']), 'Week 1/Lab_ A_B/Notes');
    assert.equal(api.buildZipFolderPath(['x'.repeat(200)]).length, 80);
    assert.equal(api.buildZipFolderPath(null), '');
    assert.equal(api.buildZipFolderPath([]), '');
});

function learnClassify(index, url) {
    const r = learnToc.classifyTopicFromTocIndex(index, url);
    return r === null ? null : JSON.parse(JSON.stringify(r));
}

test('zip parts: a new part starts only when the next file would overflow a non-empty part', () => {
    const limits = { maxBytes: 100, maxEntries: 3 };
    assert.equal(api.shouldStartNewZipPart(0, 0, 500, limits), false, 'an oversized file still gets a part of its own');
    assert.equal(api.shouldStartNewZipPart(60, 1, 40, limits), false, 'exactly at the limit fits');
    assert.equal(api.shouldStartNewZipPart(60, 1, 41, limits), true);
    assert.equal(api.shouldStartNewZipPart(10, 3, 1, limits), true, 'entry cap');
    assert.equal(api.shouldStartNewZipPart(10, 2, 1, limits), false);
});

test('zip parts: default limits keep every part far below the 4 GiB ZIP32 ceiling', () => {
    assert.equal(api.shouldStartNewZipPart(1.9e9, 100, 0.2e9), true);
    assert.equal(api.shouldStartNewZipPart(1.0e9, 100, 0.2e9), false);
    assert.equal(api.shouldStartNewZipPart(1, 65000, 1), true, 'entry count stays under 65535');
});

test('files ZIP32 cannot hold are refused up front', () => {
    assert.equal(api.isTooLargeForZipEntry(2 ** 32), true);
    assert.equal(api.isTooLargeForZipEntry(2 ** 32 - 1), true, 'no room left for the headers');
    assert.equal(api.isTooLargeForZipEntry(3.5e9), false);
    assert.equal(api.isTooLargeForZipEntry(0), false);
    assert.equal(api.isTooLargeForZipEntry(NaN), false, 'unknown size is not refused');
});

test('zip part names: plain when there is one part, numbered once split', () => {
    assert.equal(api.getZipPartFileName('Course - Course Content - 20260926', 1, false), 'Course - Course Content - 20260926.zip');
    assert.equal(api.getZipPartFileName('Course - Course Content - 20260926', 1, true), 'Course - Course Content - 20260926 - part 1.zip');
    assert.equal(api.getZipPartFileName('Course', 12, true), 'Course - part 12.zip');
    assert.equal(api.getZipPartFileName('', 2, true), 'DTU-Learn-Bulk-Download - part 2.zip');
    assert.doesNotMatch(api.getZipPartFileName('a/b:c', 1, false), /[/:]/);
});

// Exercise cancellation against a pending metadata request. No course material
// is fetched: scanned topics are explicitly non-file topics.
async function runnerFixture({ legacy = false, extra = {} } = {}) {
    const { extractFunctions } = await import('./_harness.mjs');
    const pending = [], legacyPending = [];
    const statuses = [];
    let enabled = true, lessonsPage = true;
    const { api } = extractFunctions('darkmode.lessons-bulk.js', [
        'runLessonsBulkDownload', 'cancelLessonsBulkRun', 'resetLessonsBulkState',
        'throwIfLessonsBulkAborted', 'isLessonsBulkRunAborted', 'getLessonsBulkStateRefs',
        'describeLessonsBulkEmptyResult'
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
            AbortController, document: {},
            isLessonsBulkDownloadEnabled: () => enabled,
            isDTULearnLessonsPage: () => lessonsPage,
            isLegacyLessonsTreeDocument: () => legacy,
            maybeStartLegacyApiSectionsHydration() {}, refreshLessonsBulkDownloadUi() {},
            legacySectionHasOnlyUnitUrls: s => !!s.key,
            resolveLegacySectionUnitUrlsViaHiddenFrame: () => new Promise(resolve => legacyPending.push(resolve)),
            applyResolvedUrlsToLegacySections() {},
            buildLegacySectionsViaHiddenFrame: async () => [],
            parseLegacySectionObjectId: s => String(s && s.objectId || ''),
            sanitizeLessonsSectionUnitUrls: a => a,
            logLessonsBulkDebug() {},
            setLessonsBulkControlsDisabled() {},
            updateLessonsBulkRunButton() {},
            setLessonsBulkStatus: (root, text) => statuses.push(text),
            getCurrentLessonsOrgUnitId: () => '123',
            parseLessonsTopicIds: () => null,
            getLessonsTocFolders: () => null,
            getLessonsTocFileModified: () => '',
            fetchFileServerSig: async () => '',
            _lessonsBulkHistory: { read: async () => null, sinceLabel: () => '', itemKey: (k, id) => k + ':' + id, entrySig: () => '', isNew: () => true, save: async () => {} },
            syncLessonsBulkSince() {},
            buildZipFolderPath: (titles) => titles.filter(Boolean).join('/'),
            loadLessonsTocIndex: () => new Promise(resolve => pending.push(resolve)),
            fetchLessonsUnitDownloadResult: async () => ({ links: [], notFile: true }),
            getTopicLabelHintFromTopicUrl: () => '',
            collectTopicFileUrlsInCurrentPage: async () => [],
            downloadSingleBundledZipFromUrls: async () => ({ ok: false }),
            lessonsBulkDelay: async () => {},
            isStrictFileDownloadUrl: () => false,
            ...extra
        }
    });
    const root = { isConnected: true, ownerDocument: {}, querySelectorAll: (sel) => (/data-activity-key/.test(sel) ? [] : [{ checked: true, getAttribute: () => 'section', hasAttribute: () => false }]) };
    const seed = () => { api.getLessonsBulkStateRefs().uiState.sections = [{key:'section',unitUrls:['https://learn.inside.dtu.dk/d2l/le/lessons/123/topics/456']}]; };
    seed();
    return { api, root, seed, pending, legacyPending, statuses, enable(v) { enabled = v; }, page(v) { lessonsPage = v; } };
}
test('turning download off and back on cannot overlap a still-cancelling run', async () => {
    const f = await runnerFixture();
    const first = f.api.runLessonsBulkDownload(f.root);
    assert.equal(f.pending.length, 1);
    f.api.resetLessonsBulkState();
    f.seed();
    const second = f.api.runLessonsBulkDownload(f.root);
    const callsBeforeSettlement = f.pending.length;
    f.pending.forEach(resolve => resolve());
    await Promise.all([first, second]);
    assert.equal(callsBeforeSettlement, 1, 'the previous abort controller must remain active until its run settles');
    assert.ok(f.statuses.some(s => /Cancelled/.test(s)));
    const third = f.api.runLessonsBulkDownload(f.root);
    assert.equal(f.pending.length, 2, 'a fresh run may start after cancellation finishes');
    f.pending[1]();
    await third;
});
test('a run that saved files ends with DTU\'s do-not-forward rule; a run that saved nothing does not', async () => {
    const FORWARD_NOTE = 'For your own study: do not forward.';
    const extra = {
        _lessonsBulkActivity: { FORWARD_NOTE, collectCourseActivity: async () => ({ entries: [], notes: [], failed: [] }) },
        _lessonsBulkVideo: { isVideoUrl: () => false },
        loadLessonsTocIndex: async () => null,
        fetchLessonsUnitDownloadResult: async () => ({ links: ['https://learn.inside.dtu.dk/content/enforced/123/notes.pdf'] }),
        isStrictFileDownloadUrl: () => true,
        describeLessonsBundleResult: () => 'Saved 1 file.',
        describeMultipleDownloadsNote: () => ''
    };
    const ok = await runnerFixture({ extra: { ...extra, downloadSingleBundledZipFromUrls: async () => ({ ok: true, failedNames: [] }) } });
    await ok.api.runLessonsBulkDownload(ok.root);
    assert.match(ok.statuses.at(-1), /Saved 1 file\.\n\nFor your own study: do not forward\./);
    const bad = await runnerFixture({ extra: { ...extra, downloadSingleBundledZipFromUrls: async () => ({ ok: false }) } });
    await bad.api.runLessonsBulkDownload(bad.root);
    assert.doesNotMatch(bad.statuses.at(-1), /forward/);
});
test('Download new skips files saved before, records only what was saved, and Everything takes all', async () => {
    const pdfA = 'https://learn.inside.dtu.dk/content/enforced/123/a.pdf';
    const pdfB = 'https://learn.inside.dtu.dk/content/enforced/123/b.pdf';
    const run = async (mode, record, failedUrls, serverSigs) => {
        const zipped = []; const saves = [];
        const f = await runnerFixture({ extra: {
            fetchFileServerSig: async (u) => (serverSigs && serverSigs[u]) || '',
            _lessonsBulkActivity: { FORWARD_NOTE: 'x', collectCourseActivity: async () => ({ entries: [], notes: [], failed: [] }) },
            _lessonsBulkVideo: { isVideoUrl: () => false },
            loadLessonsTocIndex: async () => null,
            fetchLessonsUnitDownloadResult: async () => ({ links: [pdfA, pdfB] }),
            isStrictFileDownloadUrl: () => true,
            describeLessonsBundleResult: () => 'Saved.',
            describeMultipleDownloadsNote: () => '',
            _lessonsBulkHistory: {
                read: async () => record, sinceLabel: () => '3 Dec', itemKey: (k, id) => k + ':' + id, entrySig: () => '',
                isNew: (rec, key, sig) => !rec || rec.items[key] !== sig,
                save: async (ou, items) => { saves.push(items); }
            },
            downloadSingleBundledZipFromUrls: async (root, urls) => { zipped.push(...urls); return { ok: true, failedNames: [], failedUrls }; }
        } });
        f.root.getAttribute = (n) => (n === 'data-lbd-mode' ? mode : null);
        await f.api.runLessonsBulkDownload(f.root);
        return { zipped, saves, statuses: f.statuses };
    };
    const known = { t: 1, items: { ['f:' + pdfA]: '' } };
    const onlyNew = await run(null, known, [pdfB]);
    assert.deepEqual(onlyNew.zipped, [pdfB], 'a.pdf was saved before');
    assert.deepEqual(onlyNew.saves, [], 'b.pdf failed, so nothing new is recorded');
    const all = await run('all', known, []);
    assert.deepEqual(all.zipped, [pdfA, pdfB]);
    assert.deepEqual(Object.keys(all.saves[0]).sort(), ['f:' + pdfA, 'f:' + pdfB]);
    const none = await run(null, { t: 1, items: { ['f:' + pdfA]: '', ['f:' + pdfB]: '' } }, []);
    assert.deepEqual(none.zipped, []);
    assert.match(none.statuses.at(-1), /^Everything you ticked was saved before \(last 3 Dec\)\. Missing a file\? Pick Everything\./);
    // A file with no date in the course contents (linked from a page) is versioned by the server ETag.
    const saved = { t: 1, items: { ['f:' + pdfA]: 'srv:"v1"', ['f:' + pdfB]: 'srv:"v1"' } };
    const replaced = await run(null, saved, [], { [pdfA]: 'srv:"v2"', [pdfB]: 'srv:"v1"' });
    assert.deepEqual(replaced.zipped, [pdfA], 'the teacher replaced a.pdf: it is saved again');
    assert.equal(replaced.saves[0]['f:' + pdfA], 'srv:"v2"');
});

test('Download new: a video found among the files is stored with its file date, so the next run skips it', async () => {
    const mp4 = 'https://learn.inside.dtu.dk/content/enforced/123/lecture.mp4';
    const run = async (record) => {
        const saves = []; const videos = [];
        const f = await runnerFixture({ extra: {
            _lessonsBulkActivity: { FORWARD_NOTE: 'x', collectCourseActivity: async () => ({ entries: [], notes: [], failed: [] }) },
            _lessonsBulkVideo: { isVideoUrl: (u) => /\.mp4$/.test(u), saveVideo: async (v) => { videos.push(v.url); return { ok: true }; } },
            loadLessonsTocIndex: async () => null,
            getLessonsTocFileModified: () => '2026-12-01T10:00:00.000Z',
            getFilenameFromUrl: (u) => u.split('/').pop(),
            fetchLessonsUnitDownloadResult: async () => ({ links: [mp4] }),
            isStrictFileDownloadUrl: () => true,
            describeLessonsBundleResult: () => 'Saved.',
            describeMultipleDownloadsNote: () => '',
            _lessonsBulkHistory: {
                read: async () => record, sinceLabel: () => '3 Dec', itemKey: (k, id) => k + ':' + id, entrySig: () => '',
                isNew: (rec, key, sig) => !rec || rec.items[key] !== sig,
                save: async (ou, items) => { saves.push(items); }
            },
            downloadSingleBundledZipFromUrls: async () => ({ ok: true, failedNames: [], failedUrls: [] })
        } });
        f.root.getAttribute = () => null;
        await f.api.runLessonsBulkDownload(f.root);
        return { saves, videos };
    };
    const first = await run(null);
    assert.deepEqual(first.videos, [mp4]);
    assert.equal(JSON.stringify(first.saves[0]), JSON.stringify({ ['f:' + mp4]: '2026-12-01T10:00:00.000Z' }));
    const second = await run({ t: 1, items: first.saves[0] });
    assert.equal(second.videos.length, 0, 'the video saved last time is not started again');
});

test('when every file fails the status names them instead of a reason code', async () => {
    const pdf = 'https://learn.inside.dtu.dk/content/enforced/123/gone.pdf';
    const statuses = [];
    const f = await runnerFixture({ extra: {
        _lessonsBulkActivity: { FORWARD_NOTE: 'x', collectCourseActivity: async () => ({ entries: [], notes: [], failed: [] }) },
        _lessonsBulkVideo: { isVideoUrl: () => false },
        loadLessonsTocIndex: async () => null,
        getFilenameFromUrl: (u) => u.split('/').pop(),
        fetchLessonsUnitDownloadResult: async () => ({ links: [pdf] }),
        isStrictFileDownloadUrl: () => true,
        describeLessonsBundleResult: () => 'Saved.',
        describeMultipleDownloadsNote: () => '',
        _lessonsBulkHistory: { read: async () => null, sinceLabel: () => '', itemKey: (k, id) => k + ':' + id, entrySig: () => '', isNew: () => true, save: async () => {} },
        downloadSingleBundledZipFromUrls: async () => ({ ok: false, reason: 'fetch-failed', failByReason: { http: 1 }, failedNames: ['gone.pdf'] })
    } });
    f.root.getAttribute = () => null;
    await f.api.runLessonsBulkDownload(f.root);
    assert.ok(f.statuses.some((s) => /^Nothing new was saved: 1 file could not be downloaded: gone\.pdf\. Open it on DTU Learn to check\./.test(s)), f.statuses.join(' / '));
});

test('a file whose name holds %20 is fetched again with its % escaped after a 404', async () => {
    const asked = [];
    const { extractFunctions } = await import('./_harness.mjs');
    const { api } = extractFunctions('darkmode.lessons-bulk.zip.js', ['fetchFileForBundle'], {
        globals: {
            isStrictFileDownloadUrl: () => true, isTooLargeForZipEntry: () => false, logLessonsBulkDebug() {},
            resolveDownloadFileName: (u) => decodeURIComponent(u.split('/').pop()),
            lessonsBulkFetch: async (u) => { asked.push(u); const ok = /%2520/.test(u); return { ok, status: ok ? 200 : 404, url: u, headers: { get: (h) => (h === 'content-type' ? 'application/pdf' : null) }, arrayBuffer: async () => new ArrayBuffer(3) }; }
        }
    });
    const r = await api.fetchFileForBundle('https://learn.inside.dtu.dk/content/enforced/1-X/Fysik%20(PG)%2010065.pdf', 0);
    assert.equal(r.ok, true);
    assert.equal(r.url, 'https://learn.inside.dtu.dk/content/enforced/1-X/Fysik%20(PG)%2010065.pdf', 'the record keeps the listed URL');
    assert.deepEqual(asked, ['https://learn.inside.dtu.dk/content/enforced/1-X/Fysik%20(PG)%2010065.pdf', 'https://learn.inside.dtu.dk/content/enforced/1-X/Fysik%2520(PG)%252010065.pdf']);
});

test('a teacher HTML page brings the pictures and linked documents beside it, only relative paths below its folder', async () => {
    const asked = [];
    const { extractFunctions } = await import('./_harness.mjs');
    const { api } = extractFunctions('darkmode.lessons-bulk.zip.js', ['fetchPageFiles'], {
        globals: {
            isTooLargeForZipEntry: () => false,
            lessonsBulkFetch: async (u) => { asked.push(u); return { ok: true, headers: { get: () => 'image/png' }, arrayBuffer: async () => new ArrayBuffer(4) }; }
        }
    });
    const html = '<p><img src="Peer%20feedback.png"> <img alt="x" src="./img/a b.png"> <img src="../up.png"> <img src="/abs.png">'
        + ' <img src="https://elsewhere.example/x.png"> <img src="data:image/png;base64,AA"> <img src="Peer%20feedback.png">'
        + ' <a href="FCR%20salmonids.pdf">FCR</a> <a href="Other%20page.html">x</a> <a href="/content/enforced/9-X/abs.pdf">y</a></p>';
    const out = await api.fetchPageFiles(new TextEncoder().encode(html), 'https://learn.inside.dtu.dk/content/enforced/9-X/Task%201/page.html');
    assert.equal(JSON.stringify(out.map((a) => a.rel)), JSON.stringify(['Peer feedback.png', 'img/a b.png', 'FCR salmonids.pdf']));
    assert.deepEqual(asked, ['https://learn.inside.dtu.dk/content/enforced/9-X/Task%201/Peer%20feedback.png', 'https://learn.inside.dtu.dk/content/enforced/9-X/Task%201/img/a%20b.png', 'https://learn.inside.dtu.dk/content/enforced/9-X/Task%201/FCR%20salmonids.pdf']);
});

test('a TOC file name with a bare % keeps its folder and date', async () => {
    const { extractFunctions } = await import('./_harness.mjs');
    const { api } = extractFunctions('darkmode.lessons-bulk.fetch.js', ['tocFilePathKey']);
    const listed = '/content/enforced/9-X/Kit 0.25W 1%%20Resistor.pdf';
    const fetched = 'https://learn.inside.dtu.dk/content/enforced/9-X/Kit%200.25W%201%25%20Resistor.pdf';
    assert.equal(api.tocFilePathKey(listed), '/content/enforced/9-x/kit 0.25w 1% resistor.pdf');
    assert.equal(api.tocFilePathKey(fetched), api.tocFilePathKey(listed));
});

test('disabled content download does not request metadata or files', async () => {
    const f = await runnerFixture();
    f.enable(false);
    await f.api.runLessonsBulkDownload(f.root);
    assert.equal(f.pending.length, 0);
});

test('late Lessons TOC mounting is placed on page changes and stops when mounted', async () => {
    const { extractFunctions, readSource } = await import('./_harness.mjs');
    let passes = 0, enabled = true, placement = null;
    const { api, context } = extractFunctions('darkmode.lessons-bulk.js', ['runLessonsBulkDownloadChecks', ...(readSource('darkmode.lessons-bulk.js').includes('function scheduleLessonsBulkBootstrap(') ? ['scheduleLessonsBulkBootstrap'] : [])], {
        prelude: 'let _lessonsBulkUiInserted = false, _lessonsBulkBootstrapWatch = null;',
        globals: {
            window: { location: { hostname: 'learn.inside.dtu.dk' } },
            isTopWindow: () => true, isLessonsBulkDownloadEnabled: () => enabled, isDTULearnLessonsPage: () => true,
            insertLessonsBulkDownloadControl: () => { passes++; if (passes === 4) context.evalInserted(); },
            removeLessonsBulkDownloadControl() {},
            schedulePlacement(options) {
                placement = options;
                return { active: () => true, trigger() {}, stop() {} };
            }
        }
    });
    // Set the same insertion flag the production mount path sets.
    const vm = await import('node:vm');
    context.evalInserted = () => vm.runInContext('_lessonsBulkUiInserted = true', context);
    api.runLessonsBulkDownloadChecks();
    assert.equal(passes, 1);
    assert.ok(placement);
    for (let i = 0; i < 3; i++) placement.run();
    assert.equal(passes, 4);
    assert.equal(placement.run(), true, 'the placement pass reports done as soon as the control mounts');
    vm.runInContext('_lessonsBulkUiInserted = false', context);
    api.runLessonsBulkDownloadChecks();
    enabled = false;
    assert.equal(placement.run(), true, 'switching the setting off stops the bootstrap');
});

async function settleLegacyPreflight(f, runs) {
    f.legacyPending.forEach(resolve => resolve(['https://learn.inside.dtu.dk/d2l/le/lessons/123/topics/456']));
    for (let i = 0; i < 8; i++) await Promise.resolve();
    f.pending.forEach(resolve => resolve());
    await Promise.all(runs);
}
for (const action of ['disable', 'cancel', 'leave']) {
    test(`legacy download preflight cannot request metadata after ${action}`, async () => {
        const f = await runnerFixture({ legacy: true }); const run = f.api.runLessonsBulkDownload(f.root);
        assert.equal(f.legacyPending.length, 1);
        if (action === 'disable') { f.enable(false); f.api.resetLessonsBulkState(); }
        if (action === 'cancel') f.api.cancelLessonsBulkRun();
        if (action === 'leave') { f.page(false); f.root.isConnected = false; }
        await settleLegacyPreflight(f, [run]);
        assert.equal(f.pending.length, 0);
    });
}
test('duplicate download clicks cannot overlap legacy preflight', async () => {
    const f = await runnerFixture({ legacy: true });
    const first = f.api.runLessonsBulkDownload(f.root), second = f.api.runLessonsBulkDownload(f.root);
    const count = f.legacyPending.length;
    await settleLegacyPreflight(f, [first, second]);
    assert.equal(count, 1); assert.equal(f.pending.length, 1);
});

test('a lesson page that could not be fetched is reported as unread, not as empty', async () => {
    const topic = LEARN + '/d2l/le/lessons/123/topics/456';
    const load = (fetch) => loadModulesInternals(['darkmode.lessons-bulk.zip.js', 'darkmode.lessons-bulk.tree.js', 'darkmode.lessons-bulk.fetch.js', 'darkmode.lessons-bulk.pdf-ink.js', 'darkmode.lessons-bulk.activity.js', 'darkmode.lessons-bulk.video.js', 'darkmode.lessons-bulk.history.js', 'darkmode.lessons-bulk.js'],
        ['fetchLessonsUnitDownloadResult', 'describeLessonsBulkEmptyResult'],
        { location: { ...location, hostname: 'not-learn.test' }, fetch }).api;

    const offline = load(async () => { throw new Error('network down'); });
    assert.equal((await offline.fetchLessonsUnitDownloadResult(topic)).unread, true);
    const denied = load(async () => ({ ok: false, status: 403, url: topic, text: async () => '' }));
    assert.equal((await denied.fetchLessonsUnitDownloadResult(topic)).unread, true);
    const empty = load(async (url) => ({ ok: true, status: 200, url: String(url), text: async () => '<p>No files</p>', json: async () => ({}) }));
    const read = await empty.fetchLessonsUnitDownloadResult(topic);
    assert.equal(read.unread, false);
    assert.equal(read.links.length, 0);

    assert.equal(empty.describeLessonsBulkEmptyResult([{ links: [] }, { links: [] }]),
        'No downloadable files found in selected sections.');
    assert.equal(empty.describeLessonsBulkEmptyResult([{ links: [], unread: true }, { links: [] }, { links: [], unread: true }]),
        'Could not read 2 of 3 lesson pages. Try again.');
});

test('a unit section keeps the Brightspace-hosted videos of the topics below it', async () => {
    const toc = { Modules: [{ ModuleId: 1240030, Title: 'Week 9', Topics: [
        { TopicId: 1250301, TypeIdentifier: 'ContentService', Url: 'd2l:brightspace:content:eu-west-1:x:video:abc/latest', Title: 'L09 video 1.mp4' }
    ], Modules: [] }] };
    const { api } = loadModulesInternals(['darkmode.lessons-bulk.zip.js', 'darkmode.lessons-bulk.tree.js', 'darkmode.lessons-bulk.fetch.js', 'darkmode.lessons-bulk.pdf-ink.js', 'darkmode.lessons-bulk.activity.js', 'darkmode.lessons-bulk.video.js', 'darkmode.lessons-bulk.history.js', 'darkmode.lessons-bulk.js'],
        ['loadLessonsTocIndex', 'fetchLessonsUnitDownloadResult'],
        {
            location: { ...location, hostname: 'not-learn.test' },
            fetch: async (url) => ({ ok: true, status: 200, url: String(url), json: async () => (/\/content\/toc$/.test(String(url)) ? toc : {}), text: async () => '' })
        });
    await api.loadLessonsTocIndex('123');
    const result = await api.fetchLessonsUnitDownloadResult(LEARN + '/d2l/le/lessons/123/units/1240030');
    assert.deepEqual(plain(result.videos || []), [{ orgUnitId: '123', topicId: '1250301', title: 'L09 video 1.mp4' }]);
});

test('the legacy module tree reads topics and child modules from the structure API', async () => {
    const structure = { Modules: [{ Id: 50009, Title: 'Week 2' }], Topics: [{ TopicId: 40041, Title: 'Slides' }] };
    const { api } = loadModulesInternals(['darkmode.lessons-bulk.zip.js', 'darkmode.lessons-bulk.tree.js', 'darkmode.lessons-bulk.fetch.js', 'darkmode.lessons-bulk.pdf-ink.js', 'darkmode.lessons-bulk.activity.js', 'darkmode.lessons-bulk.video.js', 'darkmode.lessons-bulk.history.js', 'darkmode.lessons-bulk.js'],
        ['buildLegacyModuleTreeViaApi'],
        {
            location: { ...location, hostname: 'not-learn.test' },
            fetch: async (url) => ({ ok: true, json: async () => (/\/modules\/50005\//.test(String(url)) ? structure : {}) })
        });
    const tree = await api.buildLegacyModuleTreeViaApi('123', '50005', 'Week 1', 0, new Set());
    assert.equal(tree.id, '50005');
    assert.deepEqual(Array.from(tree.topicIds), ['40041']);
    assert.deepEqual(Array.from(tree.children, (c) => c.id), ['50009']);
});

test('the hidden-frame scanner moves to the next URL on an empty tree read, then resolves and removes its frame', async () => {
    const treeDoc = { querySelector: (sel) => (/navigation-item/.test(sel) ? {} : null), querySelectorAll: () => [] };
    let removed = 0;
    const iframe = {
        style: {}, setAttribute() {}, remove() { removed++; },
        set src(url) { this._src = url; this.contentDocument = treeDoc; setTimeout(() => this.onload(), 0); },
        get src() { return this._src; }
    };
    const hostDoc = { createElement: () => iframe, body: { appendChild() {} } };
    const { api } = extractFunctions('darkmode.lessons-bulk.tree.js', ['findLegacyTreeDocFromRoot', 'scanLegacyTreeInHiddenFrame'], {
        globals: { markExt() {}, lessonsBulkDelay: async () => {}, setTimeout, clearTimeout }
    });
    const reads = [];
    let logged = null;
    const out = await api.scanLegacyTreeInHiddenFrame(hostDoc, ['https://a/1', 'https://a/2'], 5000, async (doc, url) => {
        reads.push(url);
        return url.endsWith('2') ? ['unit'] : [];
    }, (list, url, attempts) => { logged = [list.length, url, attempts]; });
    assert.deepEqual(plain(out), ['unit']);
    assert.deepEqual(reads, ['https://a/1', 'https://a/2']);
    assert.deepEqual(logged, [1, 'https://a/2', 2]);
    assert.equal(removed, 1);

    const failed = await api.scanLegacyTreeInHiddenFrame(hostDoc, ['https://a/1'], 5000, async () => { throw new Error('x'); });
    assert.deepEqual(plain(failed), [], 'a failing read on the last URL gives an empty list, not a rejection');
});

test('an open Learn tree: a unit section stands for everything under it, not only the topics on screen', () => {
    // 22051, 11 Dec: once Learn opened the tree, "Assignments" kept only the 3 visible file topics; its links to
    // assignments (tree links that are not lesson URLs) were left out, so ticking it saved 3 files instead of 14.
    const base = '/d2l/le/lessons/9/';
    const item = (href, parent) => {
        const el = { tagName: 'D2L-LIST-ITEM-NAV', parentElement: parent || null, getAttribute: (n) => (n === 'action-href' ? href : null) };
        return el;
    };
    const top = item(base + 'units/100001');
    const closed = item(base + 'units/100002', top);
    const open = item(base + 'units/100003', top);
    const t1 = item(base + 'topics/100031', open);
    const t2 = item(base + 'topics/100032', open);
    const tocHost = { shadowRoot: {} };
    const { api } = extractFunctions('darkmode.lessons-bulk.tree.js', ['buildLessonsTreeSections', 'sanitizeLessonsSectionUnitUrls', 'getValidLessonsContentId', 'isValidLessonsContentId', 'getNumericIdString', 'parseLessonsTopicIdFromUrl', 'parseLessonsUnitIdFromUrl'], {
        globals: {
            window: { location: { href: 'https://learn.inside.dtu.dk' + base } }, document: {},
            getLessonsRuntimeDocument: () => ({}), getLessonsTocHost: () => tocHost,
            deepQueryAll: () => [top, closed, open, t1, t2],
            getLessonsTreeLabel: () => 'x',
            toAbsoluteSamePageUrl: (u) => (!u ? '' : /^https:/.test(u) ? u : 'https://learn.inside.dtu.dk' + u),
            buildLessonsTreeSectionsLegacy: () => [], logLessonsBulkDebug() {}
        }
    });
    const sections = plain(api.buildLessonsTreeSections());
    const urls = (n) => sections[n].unitUrls.map((u) => u.replace(/^.*lessons\/9\//, '')).sort();
    assert.deepEqual(urls(0), ['units/100001']);
    assert.deepEqual(urls(1), ['units/100002']);
    assert.deepEqual(urls(2), ['units/100003']);
});

test('a legacy section load for the previous course cannot fill or end the next course\'s load', async () => {
    const cache = { orgUnitId: '', sections: [], loading: false, promise: null, ts: 0, lastAttemptTs: 0, source: '', runId: 0 };
    let ou = 'A';
    const pending = [];
    const { api } = extractFunctions('darkmode.lessons-bulk.tree.js', ['maybeStartLegacyApiSectionsHydration'], {
        prelude: 'var _lessonsLegacyApiSectionsCache = globalThis.cacheObj; var _lessonsBulkUiState = { activeDoc: null };',
        globals: {
            cacheObj: cache,
            document: {},
            getLessonsRuntimeDocument: (d) => d,
            isLegacyLessonsTreeDocument: () => true,
            getCurrentLessonsOrgUnitId: () => ou,
            normalizeLessonsBulkSections: (s) => s || [],
            shouldAttemptLegacyHiddenSectionBuild: () => false,
            buildLegacySectionsViaHiddenFrame: async () => [],
            buildLegacyApiSectionsDeep: () => new Promise((resolve) => pending.push(resolve)),
            isLegacyQualityBetter: () => false,
            logLessonsBulkDebug() {},
            refreshLessonsBulkDownloadUi() {}
        }
    });
    const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
    api.maybeStartLegacyApiSectionsHydration({}, null);
    await settle();
    ou = 'B';
    api.maybeStartLegacyApiSectionsHydration({}, null);
    await settle();
    assert.equal(pending.length, 2);
    pending[0]([{ key: 'from-A' }]);
    await settle();
    assert.equal(cache.orgUnitId, 'B');
    assert.deepEqual(plain(cache.sections), []);
    assert.equal(cache.loading, true, 'B is still loading');
    pending[1]([{ key: 'from-B' }]);
    await settle();
    assert.deepEqual(plain(cache.sections), [{ key: 'from-B' }]);
    assert.equal(cache.loading, false);
});

test('Download new: a file linked from a page is versioned by the server ETag', async () => {
    const LEARN = 'https://learn.inside.dtu.dk';
    const calls = [];
    let etag = '"v1"';
    const { api } = extractFunctions('darkmode.lessons-bulk.fetch.js', ['fetchFileServerSig'], {
        globals: {
            URL,
            window: { location: { origin: LEARN } },
            lessonsBulkFetch: async (url, opts) => {
                calls.push([url, opts.method]);
                return { ok: true, redirected: false, headers: { get: (h) => (h === 'etag' ? etag : null) } };
            }
        }
    });
    const first = await api.fetchFileServerSig('/content/enforced/1-x/Week1/slides.pdf');
    etag = '"v2"';
    const second = await api.fetchFileServerSig(LEARN + '/content/enforced/1-x/Week1/slides.pdf');
    assert.equal(first, 'srv:"v1"');
    assert.notEqual(second, first, 'a replaced file gets a new version, so Download new saves it again');
    assert.equal(await api.fetchFileServerSig('https://example.com/a.pdf'), '', 'other sites get no request');
    assert.deepEqual(calls.map((c) => c[1]), ['HEAD', 'HEAD']);
});
