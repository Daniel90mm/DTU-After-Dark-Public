// Course-number links in the shared smart linker (darkmode.smart-room-linker.js):
// a DTU course code in Learn or CampusNet text links to kurser.dtu.dk, with
// the course title from the bundled catalogue on hover.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModuleInternals, makeLocation, plain, readSource } from './_harness.mjs';

const COURSE_KEY = 'dtuAfterDarkFeatureCourseLinks';
const ROOM_KEY = 'dtuAfterDarkFeatureSmartRoomLinker';

function loadPure(extraGlobals = {}) {
    return loadModuleInternals('darkmode.smart-room-linker.js', [
        'getSmartCourseMatches',
        'getKnownSmartCourseMatches',
        'buildKurserCourseUrl',
        'courseLinkTitle',
        'isSmartCourseLinkerAllowedOnHost',
        'hasSmartCourseCandidate'
    ], { location: makeLocation('https://learn.inside.dtu.dk/d2l/home'), ...extraGlobals }).api;
}

const api = loadPure();

function codes(text) {
    return plain(api.getSmartCourseMatches(text)).map((m) => m.code);
}

test('finds five-digit and letter course codes in prose, in order', () => {
    assert.deepEqual(codes('See 02451 and 01017 before the exam'), ['02451', '01017']);
    assert.deepEqual(codes('Prerequisites: 01017/01019, or 41B02'), ['01017', '01019', '41B02']);
    assert.deepEqual(codes('Already linked: (02451).'), ['02451']);
    // Letter-first codes are kurser courses too (KU002, MA100, LY300; Daniel, 2026-12-17).
    assert.deepEqual(codes('Take KU002 with MA100 or LY300'), ['KU002', 'MA100', 'LY300']);
    assert.deepEqual(codes('Model AB1234 and ku002'), []);
    const text = 'Take 02451 next.';
    for (const m of plain(api.getSmartCourseMatches(text))) assert.equal(text.slice(m.start, m.end), m.code);
});

test('does not match longer numbers, amounts of digits, or lowercase words', () => {
    assert.deepEqual(codes('Course ou 296283 starts'), []);
    assert.deepEqual(codes('Meet at 2800 Kongens Lyngby'), []);
    assert.deepEqual(codes('Wait 10min or 24hrs'), []);
    assert.deepEqual(codes('Deadline 12.10.2026 at 23:59'), []);
    assert.deepEqual(codes('no codes here'), []);
    assert.deepEqual(codes(''), []);
});

test('ISBN segments, decimals and written-out URLs are not course codes', () => {
    assert.deepEqual(codes('ISBN 978-0-262-03561-3 for the course'), []);
    assert.deepEqual(codes('Version 02451.5 of the notes'), []);
    assert.deepEqual(codes('Read https://kurser.dtu.dk/course/02451/info first'), []);
});

test('only codes in the bundled catalogue are linked', () => {
    const catalogue = { '02451': 'Introduction to Machine Learning', '41B02': 'Industrial Fires' };
    const known = plain(api.getKnownSmartCourseMatches('Take 02451 or pay 25000 kr for 99999 seats, not 2800', catalogue)).map((m) => m.code);
    assert.deepEqual(known, ['02451']);
    assert.deepEqual(plain(api.getKnownSmartCourseMatches('KU002 or AB123', { KU002: 'Human Biology' })).map((m) => m.code), ['KU002']);
    assert.deepEqual(plain(api.getKnownSmartCourseMatches('Take 02451', null)), []);
    assert.deepEqual(plain(api.getKnownSmartCourseMatches('Take 02451', {})), []);
});

test('links point at the kurser page and the title carries the course name', () => {
    assert.equal(api.buildKurserCourseUrl('02451'), 'https://kurser.dtu.dk/course/02451');
    assert.equal(api.buildKurserCourseUrl('41b02'), 'https://kurser.dtu.dk/course/41B02');
    assert.equal(api.courseLinkTitle('02451', 'Introduction to Machine Learning'), '02451 Introduction to Machine Learning');
    assert.equal(api.courseLinkTitle('02451', ''), '02451 on kurser.dtu.dk');
    assert.equal(api.courseLinkTitle('02451', null), '02451 on kurser.dtu.dk');
});

test('course linking runs on Learn and CampusNet only', () => {
    assert.equal(api.isSmartCourseLinkerAllowedOnHost(), true);
    const cases = [
        ['https://campusnet.dtu.dk/cnnet/frontpage', true],
        ['https://kurser.dtu.dk/course/02451', false],
        ['https://studieplan.dtu.dk/', false],
        ['https://s.brightspace.com/lib/x.html', false],
        ['https://evaluering.dtu.dk/', false]
    ];
    for (const [href, expected] of cases) {
        const loaded = loadPure({ location: makeLocation(href) });
        assert.equal(loaded.isSmartCourseLinkerAllowedOnHost(), expected, href);
    }
});

function courseLinkerIn(href, { courseOn = true, frame = false } = {}) {
    const deps = {
        isFeatureFlagEnabled: (key) => (key === COURSE_KEY ? courseOn : true),
        isDTULearnLegacyHeavyCourseToolPage: () => /\/d2l\/lms\/(dropbox|classlist|group|news)\//.test(new URL(href).pathname)
    };
    // isTopWindow comes from DTUAfterDarkDom, which reads window.top at load.
    const win = { location: makeLocation(href) };
    win.top = frame ? {} : win;
    return loadModuleInternals('darkmode.smart-room-linker.js', ['shouldRunSmartCourseLinkerInThisWindow'], {
        window: win, location: win.location, DTUAfterDarkSmartRoomLinkerDeps: deps,
        DTUAfterDarkFeatureFlags: { FEATURE_COURSE_LINKS_KEY: COURSE_KEY }
    }).api.shouldRunSmartCourseLinkerInThisWindow();
}

test('course linking follows its own toggle and the Learn heavy-page rule', () => {
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/lms/news/main.d2l?ou=1'), true);
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/lms/discussions/main.d2l?ou=1'), true);
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/home/296283'), true);
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/lms/classlist/classlist.d2l?ou=1'), false);
    assert.equal(courseLinkerIn('https://campusnet.dtu.dk/cnnet/frontpage'), true);
    assert.equal(courseLinkerIn('https://kurser.dtu.dk/course/02451'), false);
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/home', { courseOn: false }), false);
    assert.equal(courseLinkerIn('https://campusnet.dtu.dk/cnnet/frontpage', { frame: true }), false);
    assert.equal(courseLinkerIn('https://learn.inside.dtu.dk/d2l/le/content/1', { frame: true }), true);
});

test('a missing course-links flag key is an error, not a silent default', () => {
    const { api: loaded } = loadModuleInternals('darkmode.smart-room-linker.js', ['shouldRunSmartCourseLinkerInThisWindow'], {
        location: makeLocation('https://learn.inside.dtu.dk/d2l/home'),
        DTUAfterDarkSmartRoomLinkerDeps: { isFeatureFlagEnabled: () => true, isTopWindow: () => true }
    });
    assert.throws(() => loaded.shouldRunSmartCourseLinkerInThisWindow(), /FEATURE_COURSE_LINKS_KEY is missing/);
});

const CATALOGUE_JSON = {
    courses: {
        '02451': { n: 'Introduction to Machine Learning' },
        '01017': { n: 'Discrete Mathematics' },
        '99999': {}
    }
};

function catalogueGlobals(fetchImpl, extraDeps = {}) {
    return {
        location: makeLocation('https://learn.inside.dtu.dk/d2l/home'),
        fetch: fetchImpl,
        DTUAfterDarkSmartRoomLinkerDeps: {
            isFeatureFlagEnabled: () => true,
            isTopWindow: () => true,
            isDarkModeEnabled: () => true,
            featureSmartRoomLinkerKey: ROOM_KEY,
            featureSmartCourseLinkerKey: COURSE_KEY,
            getExtensionUrl: (path) => 'ext://' + path,
            ...extraDeps
        }
    };
}

test('the catalogue loads from the bundled file and maps codes to names', async () => {
    const seenUrls = [];
    const { api: loaded } = loadModuleInternals('darkmode.smart-room-linker.js', ['loadSmartCourseCatalogue'], catalogueGlobals((url) => {
        seenUrls.push(url);
        return Promise.resolve({ ok: true, json: () => Promise.resolve(CATALOGUE_JSON) });
    }));
    const catalogue = await loaded.loadSmartCourseCatalogue();
    assert.deepEqual(seenUrls, ['ext://course-map-data.json']);
    assert.equal(catalogue['02451'], 'Introduction to Machine Learning');
    assert.equal(catalogue['99999'], '');
});

test('a failed catalogue load logs an error and links nothing', async () => {
    const errors = [];
    const globals = catalogueGlobals(() => Promise.reject(new Error('boom')));
    globals.console = { error: (msg) => errors.push(String(msg)), warn() {}, log() {} };
    const { api: loaded } = loadModuleInternals('darkmode.smart-room-linker.js', ['loadSmartCourseCatalogue'], globals);
    assert.equal(await loaded.loadSmartCourseCatalogue(), null);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /course-map-data\.json could not be loaded \(boom\)/);
});

test('loading the catalogue without getExtensionUrl throws', () => {
    const { api: loaded } = loadModuleInternals('darkmode.smart-room-linker.js', ['loadSmartCourseCatalogue'],
        catalogueGlobals(() => Promise.resolve({ ok: true, json: () => Promise.resolve(CATALOGUE_JSON) }), { getExtensionUrl: undefined }));
    assert.throws(() => loaded.loadSmartCourseCatalogue(), /getExtensionUrl is missing/);
});

// --- Wrapping real text nodes (minimal fake DOM) ---

class FakeEl {
    constructor(tag) {
        this.nodeType = 1;
        this.tagName = String(tag).toUpperCase();
        this.childNodes = [];
        this.attributes = {};
        this.style = { setProperty: (k, v) => { this.style[k] = v; } };
        this.parentNode = null;
        this.parentElement = null;
        this.textContent = '';
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    appendChild(c) { this.childNodes.push(c); c.parentNode = this; if (c.nodeType === 1) c.parentElement = this; return c; }
    removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); c.parentNode = null; return c; }
    get firstChild() { return this.childNodes[0] || null; }
    addEventListener() {}
    closest() { return null; }
    querySelector() { return null; }
}

function fakeDocument() {
    return {
        head: new FakeEl('head'),
        documentElement: new FakeEl('html'),
        body: new FakeEl('body'),
        getElementById: () => null,
        createElement: (tag) => new FakeEl(tag),
        createElementNS: (ns, tag) => new FakeEl(tag),
        createTextNode: (text) => ({ nodeType: 3, nodeValue: String(text), textContent: String(text) }),
        createDocumentFragment: () => { const f = new FakeEl('#fragment'); f.nodeType = 11; return f; },
        createTreeWalker: () => ({ nextNode: () => null }),
        querySelectorAll: () => [],
        addEventListener: () => {}
    };
}

async function loadWrapper({ roomOn = true, courseOn = true, dark = true } = {}) {
    const doc = fakeDocument();
    const loaded = loadModuleInternals('darkmode.smart-room-linker.js', [
        'wrapSmartLinksInTextNode', 'loadSmartCourseCatalogue', 'createSmartCourseLink', 'removeSmartCourseLinks'
    ], {
        document: doc,
        location: makeLocation('https://learn.inside.dtu.dk/d2l/home'),
        NodeFilter: { SHOW_ELEMENT: 1 },
        // Computed colours: an inline hex colour as rgb(), a background from el.bg.
        getComputedStyle: (el) => {
            const hex = /^#([0-9a-f]{6})$/i.exec(el.style.color || '');
            const n = hex ? parseInt(hex[1], 16) : null;
            return { color: n == null ? 'rgb(0, 0, 0)' : 'rgb(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')',
                backgroundColor: el.bg || 'rgba(0, 0, 0, 0)' };
        },
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(CATALOGUE_JSON) }),
        DTUAfterDarkSmartRoomLinkerDeps: {
            isFeatureFlagEnabled: (key) => (key === COURSE_KEY ? courseOn : roomOn),
            isTopWindow: () => true,
            isDarkModeEnabled: () => dark,
            isDTULearnLegacyHeavyCourseToolPage: () => false,
            featureSmartRoomLinkerKey: ROOM_KEY,
            featureSmartCourseLinkerKey: COURSE_KEY,
            getExtensionUrl: (path) => path
        }
    });
    await loaded.api.loadSmartCourseCatalogue();
    return { ...loaded, doc };
}

function wrapText(doc, apiLoaded, text) {
    const parent = new FakeEl('p');
    let replacedWith = null;
    parent.replaceChild = (frag) => { replacedWith = frag; };
    const node = { nodeType: 3, nodeValue: text, parentElement: parent };
    const count = apiLoaded.wrapSmartLinksInTextNode(node);
    return { count, frag: replacedWith, parent };
}

// The link lands in the page for real, so its background can be read.
function wrapTextOn(apiLoaded, text, bg) {
    const parent = new FakeEl('h2');
    parent.bg = bg;
    parent.replaceChild = (frag) => { frag.childNodes.slice().forEach((c) => parent.appendChild(c)); };
    apiLoaded.wrapSmartLinksInTextNode({ nodeType: 3, nodeValue: text, parentElement: parent });
    return parent.childNodes.find((c) => c.tagName === 'A' && c.getAttribute('data-dtu-course-code') === '02451');
}

test('a course link on a dark band takes the band text colour; on white it stays blue (2026-12-16)', async () => {
    const { api: loaded } = await loadWrapper({ dark: false });
    // CampusNet's red box header: our light-mode blue read at contrast 1.95 there.
    const onRed = wrapTextOn(loaded, 'WELCOME TO 02451 SOMETHING', 'rgb(125, 0, 0)');
    assert.ok(onRed, 'linked');
    assert.equal(onRed.style.color, 'inherit');
    assert.equal(onRed.style['border-bottom-color'], 'currentColor');
    const onWhite = wrapTextOn(loaded, 'Prereq 02451', 'rgb(255, 255, 255)');
    assert.notEqual(onWhite.style.color, 'inherit');
    // Dark mode's light blue reads on the red band (about 4.8): left alone.
    const { api: darkLoaded } = await loadWrapper({ dark: true });
    assert.notEqual(wrapTextOn(darkLoaded, 'WELCOME TO 02451 SOMETHING', 'rgb(125, 0, 0)').style.color, 'inherit');
});

test('a text node gains a course link with its title and keeps the room link', async () => {
    const { api: loaded, doc } = await loadWrapper();
    const { count, frag } = wrapText(doc, loaded, 'Prereq 02451 in 306-127, ignore 99999 here');
    // 99999 has no name in the catalogue fixture but is a catalogue code, so
    // it is linked with the generic title; words are asserted below.
    assert.equal(count >= 2, true);
    const anchors = frag.childNodes.filter((c) => c.tagName === 'A');
    const course = anchors.find((a) => a.getAttribute('data-dtu-course-code') === '02451');
    assert.ok(course, 'course anchor present');
    assert.equal(course.href, 'https://kurser.dtu.dk/course/02451');
    assert.equal(course.target, '_blank');
    assert.equal(course.title, '02451 Introduction to Machine Learning');
    assert.equal(course.childNodes.length, 0);
    const room = anchors.find((a) => a.getAttribute('data-dtu-mazemap-link') === '1');
    assert.ok(room, 'room anchor present');
    const texts = frag.childNodes.filter((c) => c.nodeType === 3).map((c) => c.nodeValue).join('');
    assert.match(texts, /Prereq/);
    assert.match(texts, /in/);
});

test('with room links off, course numbers still link and rooms stay plain', async () => {
    const { api: loaded, doc } = await loadWrapper({ roomOn: false });
    const { count, frag } = wrapText(doc, loaded, 'Take 01017 in 306-127');
    assert.equal(count, 1);
    const anchors = frag.childNodes.filter((c) => c.tagName === 'A');
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].getAttribute('data-dtu-course-code'), '01017');
    assert.equal(anchors[0].title, '01017 Discrete Mathematics');
});

test('with course links off, positions stay plain and rooms still link', async () => {
    const { api: loaded, doc } = await loadWrapper({ courseOn: false });
    const { count, frag } = wrapText(doc, loaded, 'Take 01017 in 306-127');
    assert.equal(count, 1);
    const anchors = frag.childNodes.filter((c) => c.tagName === 'A');
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].getAttribute('data-dtu-mazemap-building'), '306');
});

test('turning course links off replaces them with their plain code', async () => {
    const { api: loaded, doc } = await loadWrapper();
    const anchor = loaded.createSmartCourseLink('02451', '02451', 'Introduction to Machine Learning');
    let replacedBy = null;
    anchor.replaceWith = (node) => { replacedBy = node; };
    doc.querySelectorAll = () => [anchor];
    loaded.removeSmartCourseLinks();
    assert.equal(replacedBy.nodeValue, '02451');
});

test('the linker source registers the course toggle key through the flags namespace', () => {
    const src = readSource('darkmode.smart-room-linker.js');
    assert.match(src, /featureSmartCourseLinkerKey/);
    assert.match(src, /data-dtu-course-link/);
});
