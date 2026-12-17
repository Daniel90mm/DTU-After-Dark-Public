// Settings filter box (darkmode.settings.js, quality-of-life fix 10; the off-undo toast was removed 2026-12-09).
// The modal is rendered in a fake DOM with fake timers, so the tests drive the real
// toggle change listeners and the real undo timer callback.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModuleInternals, loadModulesInternals, makeLocation, plain } from './_harness.mjs';

const FEATURE_KEYS = {
    contentShortcut: 'kContentShortcut',
    learnNavResourceLinks: 'kLearnNavLinks',
    libraryDropdown: 'kLibrary',
    learnLessonsBulkDownload: 'kCourseDownload',
    campusnetGpaTools: 'kGpa',
    studyplanExamSchedule: 'kExamSchedule',
    participantIntel: 'kParticipantIntel',
    participantIntelDemographics: 'kPiDemographics',
    participantIntelSharedHistory: 'kPiSharedHistory',
    participantIntelRetention: 'kPiRetention',
    kurserGradeStats: 'kGradeStats',
    textbookLinks: 'kTextbooks',
    kurserCourseEval: 'kCourseEval',
    kurserCourseMap: 'kCourseMap',
    smartRoomLinker: 'kRoomLinker'
};

function fixture(opts = {}) {
    const timers = [];
    let nextTimerId = 1;
    const clearedTimers = [];
    const keyHandlers = new Set();
    const flagCalls = [];
    const flags = new Map(Object.values(FEATURE_KEYS).map((k) => [k, true]));
    if (opts.flagsOff) opts.flagsOff.forEach((k) => flags.set(k, false));
    const localStore = new Map(Object.entries(opts.localStorage || {}));
    const localStorage = {
        getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
        setItem: (k, v) => { localStore.set(k, String(v)); },
        removeItem: (k) => { localStore.delete(k); }
    };
    if (opts.busEnabled === false) localStore.set('dtuDarkModeBusEnabled', 'false');
    if (opts.busEnabled !== false) localStore.set('dtuDarkModeBusEnabled', 'true');

    const document = {
        activeElement: null,
        addEventListener(k, fn) { if (k === 'keydown') keyHandlers.add(fn); },
        removeEventListener(k, fn) { keyHandlers.delete(fn); }
    };

    function classTokens(el) { return el.className.split(/\s+/).filter(Boolean); }
    function element(tag) {
        const el = {
            tagName: tag.toUpperCase(),
            tag,
            children: [],
            attrs: {},
            listeners: {},
            parentNode: null,
            tabIndex: tag === 'button' || tag === 'input' ? 0 : -1,
            id: '',
            className: '',
            disabled: false,
            checked: false,
            value: '',
            style: { overflow: '', setProperty() {}, getPropertyValue() { return ''; }, removeProperty() {} },
            setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
            getAttribute(k) { return k === 'id' ? (this.id || this.attrs[k] || null) : (this.attrs[k] ?? null); },
            removeAttribute(k) { delete this.attrs[k]; },
            appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
            remove() {
                if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
                this.parentNode = null;
            },
            addEventListener(k, fn) { (this.listeners[k] = this.listeners[k] || []).push(fn); },
            removeEventListener(k, fn) { if (this.listeners[k]) this.listeners[k] = this.listeners[k].filter((f) => f !== fn); },
            focus() { document.activeElement = this; },
            closest() { return null; },
            getClientRects() { return [1]; },
            contains(e) { return e === this || this.children.some((c) => c.contains(e)); }
        };
        let ownText = '';
        Object.defineProperty(el, 'textContent', {
            get() { return ownText + el.children.map((c) => c.textContent).join(''); },
            set(v) { ownText = String(v == null ? '' : v); el.children = []; }
        });
        el.classList = {
            add(...names) { const t = new Set(classTokens(el)); names.forEach((n) => t.add(n)); el.className = [...t].join(' '); },
            remove(...names) { const t = new Set(classTokens(el)); names.forEach((n) => t.delete(n)); el.className = [...t].join(' '); },
            toggle(name, force) {
                const t = new Set(classTokens(el));
                const on = force === undefined ? !t.has(name) : !!force;
                if (on) t.add(name); else t.delete(name);
                el.className = [...t].join(' ');
                return on;
            },
            contains(name) { return classTokens(el).includes(name); }
        };
        function matchesSimple(node, sel) {
            sel = sel.trim();
            if (!sel || sel === '*') return true;
            if (sel.startsWith('.')) return classTokens(node).includes(sel.slice(1));
            if (sel.startsWith('#')) return node.id === sel.slice(1) || node.attrs.id === sel.slice(1);
            if (sel.startsWith('[')) return Object.prototype.hasOwnProperty.call(node.attrs, sel.slice(1).split(/[=\]]/)[0]);
            return node.tag === sel.toLowerCase();
        }
        function descendants(node) { return node.children.flatMap((c) => [c, ...descendants(c)]); }
        el.querySelectorAll = (selector) => descendants(el).filter((n) => String(selector).split(',').some((part) => matchesSimple(n, part)));
        el.querySelector = (selector) => el.querySelectorAll(selector)[0] || null;
        return el;
    }
    document.createElement = element;
    document.body = element('body');
    document.head = element('head');
    document.documentElement = element('html');
    document.documentElement.appendChild(document.head);
    document.documentElement.appendChild(document.body);
    document.querySelectorAll = () => [];
    document.querySelector = (selector) => {
        if (String(selector).includes(' ')) return null;
        return document.documentElement.querySelector(selector);
    };
    document.getElementById = (id) => document.documentElement.querySelector('#' + id);

    const mockLocation = makeLocation('https://learn.inside.dtu.dk/d2l/home');
    // makeLocation has no hostname setter issue; ensure the shape settings code reads.
    mockLocation.hostname = 'learn.inside.dtu.dk';
    const mockWindow = {
        location: mockLocation,
        innerWidth: 1200,
        innerHeight: 800,
        devicePixelRatio: 1,
        matchMedia: () => ({ matches: false }),
        navigator: { userAgent: 'Chrome/120' }
    };
    mockWindow.top = mockWindow;

    const deps = {
        isTopWindow: () => true,
        isDarkModeEnabled: () => true,
        isFollowingDeviceTheme: () => false,
        getFeatureKeys: () => ({ ...FEATURE_KEYS }),
        getSettingKeys: () => ({
            busEnabled: 'dtuDarkModeBusEnabled',
            deadlinesEnabled: 'dtuDarkModeDeadlinesEnabled',
            exchangeDeadlineEnabled: 'dtuDarkModeExchangeDeadlineEnabled',
            searchWidgetEnabled: 'dtuDarkModeSearchWidgetEnabled'
        }),
        isMojanglesEnabled: () => localStorage.getItem('mojanglesTextEnabled') !== 'false',
        isBusEnabled: () => localStorage.getItem('dtuDarkModeBusEnabled') === 'true',
        isDeadlinesEnabled: () => localStorage.getItem('dtuDarkModeDeadlinesEnabled') !== 'false',
        isSearchWidgetEnabled: () => true,
        isApiQuotaExhausted: () => !!opts.quotaExhausted,
        showQuotaExhaustedMessage: (scope) => { deps.quotaMessages.push(scope); },
        quotaMessages: [],
        getBusConfig: () => ({ lines: [{ line: '1A' }] }),
        isFeatureFlagEnabled: (k) => flags.get(k) === true,
        setFeatureFlagEnabled: (k, enabled) => { flagCalls.push([k, enabled]); flags.set(k, !!enabled); },
        getAccentThemeId: () => 'dtu_red',
        getAccentThemes: () => ({ dtu_red: { label: 'DTU red' }, custom: { label: 'Custom' } }),
        getAccentThemeOrder: () => ['dtu_red', 'custom'],
        getAccentCustomHex: () => '#990000',
        getAccentCustomDefault: () => '#990000',
        setAccentThemeId: () => {},
        setAccentCustomHex: () => {},
        applyAfterDarkAdminMenuThemeVars: () => {},
        markExt: () => {}
    };

    const { api } = loadModulesInternals([
        'darkmode.settings.bridge.js',
        'darkmode.settings.pause.js',
        'darkmode.settings.footer.js',
        'darkmode.settings.whats-new.js',
        'darkmode.settings.js'
    ], ['showSettingsModal', 'hideSettingsModal', 'settingsRowMatchesFilter', 'settingsFilterWords'], {
        document,
        window: mockWindow,
        localStorage,
        navigator: mockWindow.navigator,
        console: { warn() {}, error() {}, log() {} },
        requestAnimationFrame: (fn) => fn(),
        setTimeout: (fn, ms) => { const id = nextTimerId++; timers.push({ id, fn, ms, cleared: false }); return id; },
        clearTimeout: (id) => { clearedTimers.push(id); const t = timers.find((x) => x.id === id); if (t) t.cleared = true; },
        DTUAfterDarkDom: loadModuleInternals('darkmode.dom.js', [], { document, localStorage }).context.DTUAfterDarkDom,
        DTUAfterDarkSettingsDeps: deps
    });

    function allElements(root = document.documentElement) {
        return [root, ...root.children.flatMap((c) => allElements(c))];
    }
    function byId(id) { return allElements().find((e) => e.id === id) || null; }
    function byClass(name) { return allElements().filter((e) => e.className && e.className.split(/\s+/).includes(name)); }
    function rowFor(input) {
        let node = input;
        while (node && !(node.className && node.className.split(/\s+/).includes('dtu-set-row'))) node = node.parentNode;
        return node;
    }
    function fire(el, type, ev = {}) {
        const event = { preventDefault() {}, stopPropagation() {}, ...ev };
        (el.listeners[type] || []).slice().forEach((fn) => fn(event));
        return event;
    }
    function setToggle(input, checked) {
        input.checked = checked;
        fire(input, 'change');
    }

    return {
        api, document, mockWindow, deps, flags, flagCalls, localStorage, timers, clearedTimers, keyHandlers,
        allElements, byId, byClass, rowFor, fire, setToggle,
        open() {
            api.showSettingsModal();
            const overlay = byClass('dtu-settings-modal-overlay')[0];
            assert.ok(overlay, 'settings overlay rendered');
            return overlay;
        },
        filterInput() { return byId('dtu-am-filter-input'); },
        typeFilter(text) {
            const input = this.filterInput();
            assert.ok(input, 'filter input rendered');
            input.value = text;
            fire(input, 'input');
            return input;
        },
        toggleInput(tid) { return byId(tid + '-modal'); }
    };
}

test('filter matching is case-insensitive, word by word, over title, description and section', () => {
    const f = fixture();
    const m = f.api.settingsRowMatchesFilter;
    assert.equal(m('Course Content Download', 'Download selected Lessons sections as a ZIP file', 'Dashboard Widgets', 'course download'), true);
    assert.equal(m('Course Content Download', 'Download selected Lessons sections as a ZIP file', 'Dashboard Widgets', 'COURSE Download'), true);
    assert.equal(m('Course Content Download', 'Download selected Lessons sections as a ZIP file', 'Dashboard Widgets', '  course   zip '), true, 'words may match the description');
    assert.equal(m('Library', 'Quick links and live events/news from DTU Library', 'Shortcuts & Navigation', 'course'), false);
    assert.equal(m('Participant Intelligence', 'Optional local-only insights', 'Social', 'social'), true, 'the section label is searched too');
    assert.equal(m('Library', 'Quick links', 'Shortcuts & Navigation', ''), true, 'empty filter matches everything');
    assert.equal(m('Library', 'Quick links', 'Shortcuts & Navigation', '   '), true);
    assert.deepEqual(plain(f.api.settingsFilterWords('  A  b ')), ['a', 'b']);
});

test('the filter box sits over the settings and narrows the 20 toggles across sections', () => {
    const f = fixture();
    const overlay = f.open();
    const filter = f.filterInput();
    assert.ok(filter, 'filter input exists');
    assert.equal(filter.getAttribute('aria-label'), 'Filter settings');
    assert.equal(filter.placeholder, 'Filter settings');
    // The box is the first thing in the content area, above every panel.
    const content = f.byClass('dtu-am-content')[0];
    assert.equal(content.children[0].className, 'dtu-am-filter-wrap');
    assert.equal(content.children[0].children[0], filter);
    assert.ok(overlay.contains(filter));

    const libraryRow = f.rowFor(f.toggleInput('library-dropdown-toggle'));
    const courseRow = f.rowFor(f.toggleInput('feature-lessons-bulk-download-toggle'));
    const roomRow = f.rowFor(f.toggleInput('feature-smart-room-linker-toggle'));
    assert.ok(libraryRow && courseRow && roomRow, 'toggle rows rendered');

    f.typeFilter('course download');
    assert.notEqual(courseRow.style.display, 'none', 'matching toggle stays visible');
    assert.equal(libraryRow.style.display, 'none', 'non-matching toggle hides');
    assert.equal(roomRow.style.display, 'none');
    // Panels with a match are shown even when their sidebar section is not active.
    const dashboardPanel = courseRow.parentNode;
    assert.equal(dashboardPanel.style.display, 'block');
    assert.ok(dashboardPanel.classList.contains('dtu-active'));
    assert.equal(libraryRow.parentNode.style.display, 'none', 'a panel with no match hides');

    f.typeFilter('MazeMap');
    assert.notEqual(roomRow.style.display, 'none', 'description text is searched');
    assert.equal(courseRow.style.display, 'none');

    f.typeFilter('social');
    const intelRow = f.rowFor(f.toggleInput('feature-participant-intel-toggle'));
    assert.notEqual(intelRow.style.display, 'none', 'section label is searched');
});

test('no match says so, and clearing the filter restores the section view', () => {
    const f = fixture();
    f.open();
    const courseRow = f.rowFor(f.toggleInput('feature-lessons-bulk-download-toggle'));
    const empty = f.byClass('dtu-am-filter-empty')[0];
    assert.ok(empty, 'no-match line rendered');
    assert.equal(empty.style.display, 'none');

    f.typeFilter('zzzzqq');
    assert.equal(courseRow.style.display, 'none');
    assert.notEqual(empty.style.display, 'none');
    assert.match(empty.textContent, /No settings match "zzzzqq"\./);

    f.typeFilter('');
    assert.notEqual(courseRow.style.display, 'none', 'rows are back');
    assert.equal(empty.style.display, 'none');
    const activePanels = f.byClass('dtu-am-panel').filter((p) => p.classList.contains('dtu-active'));
    assert.equal(activePanels.length, 1, 'only the active section panel is shown again');
    assert.equal(activePanels[0].style.display || '', '');
});

test('choosing a sidebar section clears an active filter', () => {
    const f = fixture();
    f.open();
    f.typeFilter('library');
    assert.equal(f.filterInput().value, 'library');
    const nav = f.allElements().find((e) => e.getAttribute && e.getAttribute('data-cat') === 'dashboard');
    assert.ok(nav, 'dashboard nav item rendered');
    f.fire(nav, 'click');
    assert.equal(f.filterInput().value, '');
    const courseRow = f.rowFor(f.toggleInput('feature-lessons-bulk-download-toggle'));
    assert.notEqual(courseRow.style.display, 'none');
    const dashboardPanel = courseRow.parentNode;
    assert.ok(dashboardPanel.classList.contains('dtu-active'));
});
