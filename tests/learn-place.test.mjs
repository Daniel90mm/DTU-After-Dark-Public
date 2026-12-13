// Learn remembers your place on course Content pages (darkmode.learn-place.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadModuleInternals, makeLocalStorage, plain } from './_harness.mjs';

const PLACE_KEY = 'dtuAfterDarkLearnPlaceV1';

function fakeDeps(overrides = {}) {
    const sets = [];
    return {
        sets,
        deps: {
            featureLearnPlaceKey: 'dtuAfterDarkFeatureLearnPlace',
            isFeatureFlagEnabled: () => true,
            storageLocalGet: (defaults, cb) => cb(defaults),
            storageLocalSet: (values) => { sets.push(values); },
            deepQueryAll: () => [],
            ...overrides
        }
    };
}

function loadPure(overrides = {}) {
    const { deps, sets } = fakeDeps(overrides);
    const { api } = loadModuleInternals('darkmode.learn-place.js', [
        'parseLearnOrgUnitId', 'parseLearnUnitIdFromHref', 'sanitizeLearnPlaceStore',
        'getLearnCoursePlace', 'withLearnCoursePlace', 'mergeLearnOpenIds',
        'readLearnScrollPositions', 'applyLearnScrollPositions',
        'readModernFolders', 'readLegacyFolders'
    ], {
        DTUAfterDarkLearnPlaceDeps: deps,
        location: { hostname: 'example.com', href: 'https://example.com/' },
        localStorage: makeLocalStorage()
    });
    return { api, sets };
}

test('course and folder ids come from the real Content and Lessons urls', () => {
    const { api } = loadPure();
    assert.equal(api.parseLearnOrgUnitId('https://learn.inside.dtu.dk/d2l/le/lessons/271419/units/55'), '271419');
    assert.equal(api.parseLearnOrgUnitId('/d2l/le/content/12345/View'), '12345');
    assert.equal(api.parseLearnOrgUnitId('https://learn.inside.dtu.dk/d2l/home/12345'), '');
    assert.equal(api.parseLearnOrgUnitId('https://learn.inside.dtu.dk/d2l/le/lessons/'), '');
    assert.equal(api.parseLearnUnitIdFromHref('/d2l/le/lessons/271419/units/98765?x=1'), '98765');
    assert.equal(api.parseLearnUnitIdFromHref('/d2l/le/lessons/271419/topics/98765'), '');
});

test('stored places keep numeric ids only, deduped and capped', () => {
    const { api } = loadPure();
    const store = api.sanitizeLearnPlaceStore({
        v: 1,
        courses: {
            '12345': { open: ['111', '111', ' 222 ', 'abc', 333, ''], scroll: { doc: 120.6, menu: -5, tree: 'x', top: 40 }, t: 7 },
            'not-a-course': { open: ['1'], scroll: {}, t: 1 },
            '999': 'junk'
        }
    });
    assert.deepEqual(plain(store), {
        v: 1,
        courses: { '12345': { open: ['111', '222', '333'], scroll: { doc: 121, top: 40 }, t: 7 } }
    });
    assert.equal(api.getLearnCoursePlace(store, 'missing'), null);
    assert.deepEqual(plain(api.getLearnCoursePlace(store, '12345').open), ['111', '222', '333']);
});

test('saving a place keeps only the newest forty courses', () => {
    const { api } = loadPure();
    let store = { v: 1, courses: {} };
    for (let i = 0; i < 45; i++) {
        store = api.withLearnCoursePlace(store, String(1000 + i), { open: ['1'], scroll: { doc: i } }, 100 + i);
    }
    const keys = Object.keys(store.courses);
    assert.equal(keys.length, 40);
    assert.ok(store.courses['1044']);
    assert.equal(store.courses['1000'], undefined);
    assert.throws(() => api.withLearnCoursePlace(store, 'abc', { open: [] }, 1), /numeric course id/);
});

test('capture keeps saved folders the page does not show, drops ones closed on the page', () => {
    const { api } = loadPure();
    assert.deepEqual(
        plain(api.mergeLearnOpenIds(['111', '999'], ['111', '222'], ['222'])),
        ['222', '999']
    );
});

test('scroll positions read and apply by role', () => {
    const { api } = loadPure();
    const menu = { scrollTop: 17 };
    const doc = {
        scrollingElement: { scrollTop: 300 },
        querySelector: (sel) => (sel === '.navigation-menu' ? menu : null)
    };
    const win = { scrollY: 55, scrollTo() {} };
    assert.deepEqual(plain(api.readLearnScrollPositions(doc, win)), { doc: 300, menu: 17, top: 55 });

    const targetMenu = { scrollTop: 0 };
    const targetDoc = {
        scrollingElement: { scrollTop: 0 },
        querySelector: (sel) => (sel === '.navigation-menu' ? targetMenu : null)
    };
    let scrolledTo = null;
    api.applyLearnScrollPositions({ doc: 90, menu: 33, top: 12 }, targetDoc, { scrollTo: (x, y) => { scrolledTo = [x, y]; } });
    assert.equal(targetDoc.scrollingElement.scrollTop, 90);
    assert.equal(targetMenu.scrollTop, 33);
    assert.deepEqual(scrolledTo, [0, 12]);
});

function legacyFixture() {
    const clicks = [];
    function item(id, expanded) {
        const box = {
            _aria: expanded ? 'true' : 'false',
            getAttribute: (name) => (name === 'aria-expanded' ? box._aria : null),
            querySelector: () => triangle,
            ownerDocument: { defaultView: null }
        };
        const triangle = {
            dispatchEvent: () => { clicks.push(id); box._aria = box._aria === 'true' ? 'false' : 'true'; return true; }
        };
        return {
            _box: box,
            getAttribute: (name) => (name === 'data-objectid' ? id : null),
            querySelector: () => box
        };
    }
    const items = [item('111', false), item('222', true)];
    const menu = { scrollTop: 0 };
    const tree = { querySelectorAll: () => items };
    const scrolling = { scrollTop: 0 };
    const doc = {
        scrollingElement: scrolling,
        location: { href: 'https://learn.inside.dtu.dk/d2l/le/content/12345/View', hostname: 'learn.inside.dtu.dk' },
        addEventListener() {},
        removeEventListener() {},
        querySelector: (sel) => (sel === '.navigation-tree' ? tree : (sel === '.navigation-menu' ? menu : (sel.includes('.navigation-tree .navigation-item') ? items[0] : null))),
        querySelectorAll: () => []
    };
    return { doc, items, menu, scrolling, clicks };
}

test('legacy folders read their aria-expanded box and expand through the triangle', () => {
    const { api } = loadPure();
    const fx = legacyFixture();
    const folders = api.readLegacyFolders(fx.doc);
    assert.deepEqual(plain(folders.map((f) => ({ id: f.id, expanded: f.expanded, kind: f.kind }))), [
        { id: '111', expanded: false, kind: 'legacy' },
        { id: '222', expanded: true, kind: 'legacy' }
    ]);
});

function loadOnDoc(doc, { storageValue, deepQueryAll }) {
    const localStorage = makeLocalStorage(storageValue ? { [PLACE_KEY]: JSON.stringify(storageValue) } : {});
    const { deps, sets } = fakeDeps({
        deepQueryAll,
        storageLocalGet: (defaults, cb) => cb(storageValue ? { [PLACE_KEY]: storageValue } : defaults)
    });
    const { api } = loadModuleInternals('darkmode.learn-place.js', [
        'attemptLearnPlaceRestorePass', 'captureLearnPlaceNow', 'stopLearnPlace', 'runLearnPlaceChecks'
    ], {
        DTUAfterDarkLearnPlaceDeps: deps,
        location: { hostname: 'learn.inside.dtu.dk', href: 'https://learn.inside.dtu.dk/d2l/le/content/12345/View' },
        document: doc,
        localStorage,
        MouseEvent: class { constructor(type) { this.type = type; } }
    });
    return { api, localStorage, sets };
}

test('coming back to a legacy Content page reopens saved folders, restores scroll, then captures changes', () => {
    const fx = legacyFixture();
    const { api, localStorage } = loadOnDoc(fx.doc, {
        storageValue: { v: 1, courses: { '12345': { open: ['111', '999'], scroll: { doc: 120, menu: 40 }, t: 5 } } },
        deepQueryAll: () => []
    });

    // First pass only clicks the collapsed saved folder.
    assert.equal(api.attemptLearnPlaceRestorePass(), false);
    assert.deepEqual(fx.clicks, ['111']);
    assert.equal(fx.items[0]._box._aria, 'true');
    // Second pass settles: scroll restored, capture on.
    assert.equal(api.attemptLearnPlaceRestorePass(), true);
    assert.equal(fx.scrolling.scrollTop, 120);
    assert.equal(fx.menu.scrollTop, 40);

    // The student closes 111 and opens 222; 999 stays saved though not shown.
    fx.items[0]._box._aria = 'false';
    fx.items[1]._box._aria = 'true';
    api.captureLearnPlaceNow();
    const stored = JSON.parse(localStorage.getItem(PLACE_KEY));
    assert.deepEqual(stored.courses['12345'].open.slice().sort(), ['222', '999']);
    assert.equal(stored.courses['12345'].scroll.doc, 120);

    // A saved folder the tree shows only later (999) is still opened when it
    // appears, without applying the scroll again.
    fx.items.push((function () {
        const box = {
            _aria: 'false',
            getAttribute: (name) => (name === 'aria-expanded' ? box._aria : null),
            querySelector: () => triangle,
            ownerDocument: { defaultView: null }
        };
        const triangle = {
            dispatchEvent: () => { fx.clicks.push('999'); box._aria = 'true'; return true; }
        };
        return {
            _box: box,
            getAttribute: (name) => (name === 'data-objectid' ? '999' : null),
            querySelector: () => box
        };
    })());
    fx.scrolling.scrollTop = 5;
    api.runLearnPlaceChecks();
    assert.equal(api.attemptLearnPlaceRestorePass(), false);
    assert.equal(fx.clicks[fx.clicks.length - 1], '999');
    assert.equal(fx.scrolling.scrollTop, 5);
});

test('modern folders expand through their shadow toggle button, never the row itself', () => {
    const clicks = [];
    function modernItem(unitId, expanded) {
        const toggle = {
            _aria: expanded ? 'true' : 'false',
            getAttribute: (name) => (name === 'aria-expanded' ? toggle._aria : null),
            click() { clicks.push(unitId); toggle._aria = 'true'; item.expanded = true; }
        };
        const item = {
            expanded,
            getAttribute: (name) => ({
                'action-href': '/d2l/le/lessons/12345/units/' + unitId,
                expandable: ''
            }[name] ?? null),
            shadowRoot: { querySelector: (sel) => (sel.includes('aria-expanded') ? toggle : null) }
        };
        return item;
    }
    const items = [modernItem('555', false), modernItem('666', false)];
    const tocHost = { shadowRoot: {} };
    const scrolling = { scrollTop: 0 };
    const doc = {
        scrollingElement: scrolling,
        location: { href: 'https://learn.inside.dtu.dk/d2l/le/lessons/12345/', hostname: 'learn.inside.dtu.dk' },
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => []
    };
    const { api } = loadOnDoc(doc, {
        storageValue: { v: 1, courses: { '12345': { open: ['555'], scroll: { doc: 77 }, t: 5 } } },
        deepQueryAll: (sel, root) => {
            if (sel === 'd2l-lessons-toc') return [tocHost];
            if (sel === 'd2l-list-item-nav' && root === tocHost.shadowRoot) return items;
            return [];
        }
    });

    assert.equal(api.attemptLearnPlaceRestorePass(), false);
    assert.deepEqual(clicks, ['555']);
    assert.equal(api.attemptLearnPlaceRestorePass(), true);
    assert.equal(scrolling.scrollTop, 77);
});

test('the live D2L toggle: a button inside the item\'s d2l-button-icon shadow root', () => {
    // As seen 2026-12-11: no expanded property on a closed item, and the button with
    // aria-expanded sits one shadow root deeper, inside d2l-button-icon.
    const clicks = [];
    const button = {
        _aria: 'false',
        getAttribute: (name) => (name === 'aria-expanded' ? button._aria : null),
        click() { clicks.push('777'); button._aria = 'true'; }
    };
    const icon = { shadowRoot: { querySelector: (sel) => (sel === 'button[aria-expanded]' ? button : null) } };
    const item = {
        getAttribute: (name) => ({ 'action-href': '/d2l/le/lessons/12345/units/777', expandable: '' }[name] ?? null),
        shadowRoot: { querySelector: (sel) => (sel === '.d2l-list-expand-collapse d2l-button-icon' ? icon : null) }
    };
    const tocHost = { shadowRoot: {} };
    const doc = {
        scrollingElement: { scrollTop: 0 },
        location: { href: 'https://learn.inside.dtu.dk/d2l/le/lessons/12345/', hostname: 'learn.inside.dtu.dk' },
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => []
    };
    const { api } = loadOnDoc(doc, {
        storageValue: { v: 1, courses: { '12345': { open: ['777'], scroll: {}, t: 5 } } },
        deepQueryAll: (sel, root) => {
            if (sel === 'd2l-lessons-toc') return [tocHost];
            if (sel === 'd2l-list-item-nav' && root === tocHost.shadowRoot) return [item];
            return [];
        }
    });
    assert.equal(api.attemptLearnPlaceRestorePass(), false);
    assert.deepEqual(clicks, ['777'], 'the closed folder is read as closed and opened');
    assert.equal(api.attemptLearnPlaceRestorePass(), true);
    assert.deepEqual(clicks, ['777'], 'an open folder is not clicked again');
});

test('with no saved place nothing is clicked and the page is left alone', () => {
    const fx = legacyFixture();
    const { api } = loadOnDoc(fx.doc, {
        storageValue: { v: 1, courses: {} },
        deepQueryAll: () => []
    });
    assert.equal(api.attemptLearnPlaceRestorePass(), true);
    assert.deepEqual(fx.clicks, []);
    assert.equal(fx.scrolling.scrollTop, 0);
});
