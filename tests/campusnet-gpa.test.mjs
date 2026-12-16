import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { extractFunctions, loadDom } from './_harness.mjs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);

class FakeStyle {
    constructor() {
        this.cssText = '';
        this.properties = new Map();
        this.writes = 0;
    }

    setProperty(name, value, priority = '') {
        this.writes++;
        this.properties.set(name, { value: String(value), priority });
    }

    getPropertyValue(name) {
        return this.properties.get(name)?.value || '';
    }

    getPropertyPriority(name) {
        return this.properties.get(name)?.priority || '';
    }

    removeProperty(name) {
        this.writes++;
        this.properties.delete(name);
    }
}

class FakeElement {
    constructor(tagName) {
        this.tagName = String(tagName).toLowerCase();
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = {};
        this.writes = 0;
        this.className = '';
        this.id = '';
        this.style = new FakeStyle();
        this.textContent = '';
    }

    get classList() {
        const element = this;
        return {
            contains(name) { return element.className.split(/\s+/).filter(Boolean).includes(name); },
            toggle(name, force) {
                element.writes++;
                const classes = new Set(element.className.split(/\s+/).filter(Boolean));
                const enabled = force === undefined ? !classes.has(name) : !!force;
                if (enabled) classes.add(name);
                else classes.delete(name);
                element.className = Array.from(classes).join(' ');
            },
            remove(name) {
                element.className = element.className.split(/\s+/).filter(item => item && item !== name).join(' ');
            }
        };
    }

    appendChild(child) {
        if (child.parentNode) child.remove();
        this.children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
    }

    addEventListener(type, fn) { (this.listeners = this.listeners || {})[type] = (this.listeners[type] || []).concat(fn); }

    get nextSibling() {
        if (!this.parentNode) return null;
        return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] || null;
    }

    get previousElementSibling() {
        if (!this.parentNode) return null;
        return this.parentNode.children[this.parentNode.children.indexOf(this) - 1] || null;
    }

    after(child) { this.parentNode.insertBefore(child, this.nextSibling); }

    insertBefore(child, before) {
        if (child.parentNode) child.remove();
        const index = this.children.indexOf(before);
        this.children.splice(index < 0 ? this.children.length : index, 0, child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
    }

    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(child => child !== this);
        this.parentNode = null;
        this.parentElement = null;
    }

    after(child) {
        if (!this.parentNode) return;
        const index = this.parentNode.children.indexOf(this);
        this.parentNode.insertBefore(child, this.parentNode.children[index + 1] || null);
    }

    setAttribute(name, value) {
        this.writes++;
        const stringValue = String(value);
        this.attributes[name] = stringValue;
        if (name === 'id') this.id = stringValue;
        if (name === 'class') this.className = stringValue;
    }

    getAttribute(name) {
        if (name === 'id') return this.id || null;
        if (name === 'class') return this.className || null;
        return this.attributes[name] ?? null;
    }

    removeAttribute(name) {
        this.writes++;
        delete this.attributes[name];
    }

    matches(selector) {
        const match = String(selector).match(/^([a-z0-9-]+)?(?:\.([a-z0-9_-]+))?$/i);
        if (!match) return false;
        const [, tagName, className] = match;
        return (!tagName || this.tagName === tagName.toLowerCase())
            && (!className || this.classList.contains(className));
    }

    querySelectorAll(selector) {
        const found = [];
        function visit(node) {
            for (const child of node.children) {
                if (child.matches(selector)) found.push(child);
                visit(child);
            }
        }
        visit(this);
        return found;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    cloneNode(deep) {
        const clone = new FakeElement(this.tagName);
        clone.className = this.className;
        clone.id = this.id;
        clone.attributes = { ...this.attributes };
        clone.textContent = this.textContent;
        if (deep) this.children.forEach(child => clone.appendChild(child.cloneNode(true)));
        return clone;
    }
}

class FakeDocument {
    constructor() {
        this.documentElement = new FakeElement('html');
        this.head = new FakeElement('head');
        this.body = new FakeElement('body');
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
    }

    createElement(tagName) { return new FakeElement(tagName); }
    querySelector(selector) {
        if (this.documentElement.matches(selector)) return this.documentElement;
        return this.documentElement.querySelector(selector);
    }
    querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
    getElementById(id) {
        let found = null;
        function visit(element) {
            if (found) return;
            if (element.id === id) {
                found = element;
                return;
            }
            element.children.forEach(visit);
        }
        visit(this.documentElement);
        return found;
    }
}

const SCREENSHOT_GRADES = [
    ['02451', 'Introduction to machine learning', '7 (C)', 5],
    ['34127', 'Experimental optics and photonics', '12 (A)', 5],
    ['42621', 'Science, Technology and Society', 'BE (P)', 5],
    ['B34', 'Detection of the oxygenation of blood', '10 (B)', 20],
    ['02112', 'Embedded systems programming', '12 (A)', 5],
    ['22051', 'Signals and linear systems', '10 (B)', 5],
    ['22062', 'Introduction to medical data science', '10 (B)', 5],
    ['34021', 'Introduction to optics and photonics', '10 (B)', 5],
    ['34721', 'Linear control design 1', '7 (C)', 5],
    ['02402', 'Statistics', '10 (B)', 5],
    ['22050', 'Continuous time signals', '7 (C)', 5],
    ['22476', 'Electromagnetism', '7 (C)', 10],
    ['27020', 'Interdisciplinary bioengineering', '7 (C)', 5],
    ['KU006', 'Clinical Practice in Hospitals', 'BE (P)', 5],
    ['10060', 'Physics', '4 (D)', 10],
    ['22437', 'Rapid prototyping AC', '4 (D)', 10],
    ['KU011', 'Cell and tissue biology', '7 (C)', 10],
    ['01002', 'Mathematics 1b', '7 (C)', 10],
    ['22439', 'Rapid prototyping digital', '4 (D)', 5],
    ['26022', 'Chemistry', '4 (D)', 5],
    ['KU003', 'Human Diseases', '7 (C)', 10],
    ['01001', 'Mathematics 1a', '4 (D)', 10],
    ['02002', 'Computer programming', '02 (E)', 5],
    ['22438', 'Rapid prototyping analogue', '7 (C)', 5],
    ['KU002', 'Human biology', '10 (B)', 10]
];

function appendCell(document, row, text, childTag = null) {
    const cell = document.createElement('td');
    if (childTag) {
        const child = document.createElement(childTag);
        child.textContent = String(text);
        cell.appendChild(child);
    } else {
        cell.textContent = String(text);
    }
    row.appendChild(cell);
}

function buildGradesFixture(document, grades = SCREENSHOT_GRADES) {
    const wrapper = document.createElement('section');
    const table = document.createElement('table');
    table.className = 'gradesList';
    const header = document.createElement('tr');
    header.className = 'gradesListHeader';
    ['Number', 'Title', 'Grade', 'ECTS', 'Date'].forEach(text => appendCell(document, header, text));
    table.appendChild(header);
    grades.forEach(([code, title, grade, ects], index) => {
        const row = document.createElement('tr');
        row.className = index % 2 ? 'context_alternating' : 'context_direct';
        appendCell(document, row, code);
        appendCell(document, row, title);
        appendCell(document, row, grade, 'span');
        appendCell(document, row, ects);
        appendCell(document, row, 's26');
        table.appendChild(row);
    });
    wrapper.appendChild(table);
    document.body.appendChild(wrapper);
    return table;
}

function loadCampusnetGpaApi({ document = new FakeDocument(), dark = false, deps = true, storage = null, location = { hostname: 'test.invalid', pathname: '/' }, suppressLog = null } = {}) {
    const fileUrl = new URL('darkmode.campusnet-gpa.js', ROOT);
    let source = fs.readFileSync(fileUrl, 'utf8');
    source = source.replace(
        /\}\)\(\);\s*$/,
        `globalThis.__campusnetGpaTestApi = {
            calculateCampusnetWeightedGpa: typeof calculateCampusnetWeightedGpa === 'function'
                ? calculateCampusnetWeightedGpa : undefined,
            getCampusnetActualGradeSummary: typeof getCampusnetActualGradeSummary === 'function'
                ? getCampusnetActualGradeSummary : undefined,
            applyCampusnetActualGradeExcludedRowInlineStyles:
                typeof applyCampusnetActualGradeExcludedRowInlineStyles === 'function'
                    ? applyCampusnetActualGradeExcludedRowInlineStyles : undefined,
            applyCampusnetActualGradeExclusionState,
            applyCampusnetActualGradeColumnLayout,
            clearCampusnetActualGradeColumnLayout,
            createSimRow,
            saveSimEntries,
            findMissingGrades,
            campusnetTermForExam,
            updateProjectedGPA: typeof updateProjectedGPA === 'function'
                ? updateProjectedGPA : undefined,
            publicApi: globalThis.DTUAfterDarkCampusnetGpa,
            get observers() { return globalThis.observers; }
        };})();`
    );

    const sandbox = {
        console,
        document,
        globalThis: null,
        localStorage: storage || { getItem() { return null; }, setItem() {} },
        window: { location },
        // Records each observer; a test fires the callbacks to stand in for the parser adding nodes.
        MutationObserver: class { constructor(fn) { this.fn = fn; (sandbox.observers = sandbox.observers || []).push(this); } observe() {} disconnect() { this.off = true; } }
    };
    if (deps) {
        sandbox.DTUAfterDarkCampusnetGpaDeps = {
            isTopWindow() { return true; },
            isFeatureEnabled() { return true; },
            isDarkMode() { return dark; },
            setSuppressHeavyWork(value) { if (suppressLog) suppressLog.push(value); }
        };
    }
    sandbox.globalThis = sandbox;
    loadDom(sandbox);
    vm.runInNewContext(source, sandbox, { filename: fileURLToPath(fileUrl) });
    return sandbox.__campusnetGpaTestApi;
}

function loadCampusnetHostShellTestApi() {
    const fileUrl = new URL('darkmode.host-shells.js', ROOT);
    let source = fs.readFileSync(fileUrl, 'utf8');
    source = source.replace(
        /\}\)\(\);\s*$/,
        `globalThis.__campusnetHostShellTestApi = {
            styleCampusnetGradeCourseNumbers:
                typeof styleCampusnetGradeCourseNumbers === 'function'
                    ? styleCampusnetGradeCourseNumbers : undefined
        };})();`
    );

    const sandbox = {
        console,
        document: new FakeDocument(),
        globalThis: null,
        window: { location: { hostname: 'campusnet.dtu.dk', pathname: '/cnnet/Grades/' } }
    };
    sandbox.globalThis = sandbox;
    loadDom(sandbox);
    vm.runInNewContext(source, sandbox, { filename: fileURLToPath(fileUrl) });
    return sandbox.__campusnetHostShellTestApi;
}

test('the CampusNet table parser gives 7.32 GPA while excluding pass/fail courses', () => {
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    const api = loadCampusnetGpaApi({ document });

    const result = api.getCampusnetActualGradeSummary?.(table);

    assert.deepEqual(
        result && {
            totalWeighted: result.totalWeighted,
            totalECTS: result.totalECTS,
            gpa: result.gpa
        },
        { totalWeighted: 1245, totalECTS: 170, gpa: 7.32 }
    );
});

test('the CampusNet GPA public API exposes no speculative degree-progress renderer', () => {
    const api = loadCampusnetGpaApi();

    assert.equal(api.publicApi?.insertECTSProgressBar, undefined);
});

test('missing GPA dependencies fail loudly instead of silently disabling the tools', () => {
    const api = loadCampusnetGpaApi({ deps: false });

    assert.throws(
        () => api.publicApi.insertGPARow(),
        /CampusNet GPA dependencies are missing/);
});

test('CampusNet grade course numbers read as accent links after extension-owned styles are refreshed', () => {
    const api = loadCampusnetHostShellTestApi();
    const link = new FakeElement('a');
    link.setAttribute('data-dtu-accent-link', '1');
    link.style.setProperty('color', '#e65b5b', 'important');
    const firstCell = new FakeElement('td');
    firstCell.style.setProperty('color', '#e65b5b', 'important');
    firstCell.appendChild(link);
    const toggleButton = new FakeElement('button');
    toggleButton.className = 'gpa-actual-toggle-btn';
    toggleButton.style.setProperty('color', '#e65b5b', 'important');
    firstCell.appendChild(toggleButton);
    const headerLink = new FakeElement('a');
    headerLink.style.setProperty('color', '#e65b5b', 'important');
    const excludedLink = new FakeElement('a');
    excludedLink.style.setProperty('color', '#a8afb8', 'important');
    const excludedCell = new FakeElement('td');
    excludedCell.style.setProperty('color', '#a8afb8', 'important');
    excludedCell.appendChild(excludedLink);
    const row = {
        classList: { contains() { return false; } },
        querySelector(selector) {
            return selector === 'td:first-child' ? firstCell : null;
        }
    };
    const excludedRow = {
        classList: { contains(name) { return name === 'gpa-actual-excluded'; } },
        querySelector(selector) {
            return selector === 'td:first-child' ? excludedCell : null;
        }
    };
    const table = {
        querySelectorAll(selector) {
            if (selector === 'tr.context_direct, tr.context_alternating') return [row, excludedRow];
            if (selector === 'tr.gradesListHeader td a') return [headerLink];
            return [];
        }
    };

    assert.equal(typeof api.styleCampusnetGradeCourseNumbers, 'function');
    api.styleCampusnetGradeCourseNumbers(table);

    assert.match(link.style.getPropertyValue('color'), /^var\(--dtu-ad-accent-mark-(?:dark|light), #[0-9a-f]{6}\)$/);
    assert.equal(link.style.getPropertyPriority('color'), 'important');
    assert.equal(link.style.getPropertyValue('text-decoration'), 'underline');
    assert.equal(firstCell.style.getPropertyValue('color'), '');
    assert.equal(link.getAttribute('data-dtu-accent-link'), null);
    assert.equal(excludedCell.style.getPropertyValue('color'), '#a8afb8');
    assert.equal(excludedLink.style.getPropertyValue('color'), '#a8afb8', 'a row hidden from the GPA keeps its muted link');
    assert.equal(toggleButton.style.getPropertyValue('color'), '#e65b5b');
    assert.equal(headerLink.style.getPropertyValue('color'), '#e65b5b');
});

for (const dark of [true, false]) {
    test(`restoring a hidden CampusNet grade immediately restores its course number link in ${dark ? 'dark' : 'light'} mode`, () => {
        const api = loadCampusnetGpaApi({ dark });
        const link = new FakeElement('a');
        link.style.setProperty('color', 'inherit', 'important');
        const firstCell = new FakeElement('td');
        firstCell.appendChild(link);
        const row = {
            querySelectorAll(selector) {
                if (selector === 'td') return [firstCell];
                if (selector === 'td span, td a') return [link];
                if (selector === '[data-gpa-actual-inline-muted="1"]') {
                    return [firstCell, link].filter(element =>
                        element.getAttribute('data-gpa-actual-inline-muted') === '1');
                }
                return [];
            }
        };
        const entry = { row, cells: [firstCell] };

        api.applyCampusnetActualGradeExcludedRowInlineStyles(entry, true);
        assert.equal(link.style.getPropertyValue('color'), dark ? '#a8afb8' : '#6b7280');

        api.applyCampusnetActualGradeExcludedRowInlineStyles(entry, false);

        assert.equal(link.style.getPropertyValue('color'),
            dark ? 'var(--dtu-ad-accent-mark-dark, #ff6b6b)' : 'var(--dtu-ad-accent-mark-light, #990000)');
        assert.equal(link.style.getPropertyPriority('color'), 'important');
        assert.equal(link.style.getPropertyValue('text-decoration'), 'underline');
    });
}

function allText(element) {
    if (!element) return '';
    return [element.textContent, element.title, ...element.children.map(allText)].filter(Boolean).join(' ');
}

test('the GPA waits for the whole grades table, which CampusNet still parses when the extension starts', () => {
    const document = new FakeDocument();
    const listeners = {};
    document.readyState = 'loading';
    document.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
    const table = buildGradesFixture(document);
    loadCampusnetGpaApi({ document, location: { hostname: 'campusnet.dtu.dk', pathname: '/cnnet/Grades/Grades.aspx' } });
    assert.equal(table.querySelector('.gpa-row'), null);
    document.readyState = 'interactive';
    (listeners.DOMContentLoaded || []).forEach((fn) => fn());
    assert.match(allText(table.querySelector('.gpa-row')), /7\.32/);
});

test('the GPA is drawn as soon as the parser has closed the grades table, not at DOMContentLoaded', () => {
    // CampusNet's scripts sit at the end of the page: DOMContentLoaded came seconds after the
    // table was painted, and the rows drawn then pushed the page down (layout shift, 2026-12-02).
    const document = new FakeDocument();
    document.readyState = 'loading';
    document.addEventListener = () => {};
    const table = buildGradesFixture(document);
    const api = loadCampusnetGpaApi({ document, location: { hostname: 'campusnet.dtu.dk', pathname: '/cnnet/Grades/Grades.aspx' } });
    const fire = () => (api.observers || []).filter((o) => !o.off).forEach((o) => o.fn([]));
    fire();
    assert.equal(table.querySelector('.gpa-row'), null, 'table still open: rows may follow');
    document.body.appendChild(document.createElement('footer'));
    fire();
    assert.match(allText(table.querySelector('.gpa-row')), /7\.32/);
    assert.ok(table.querySelector('.gpa-sim-add-row'));
});

test('an unreadable ignored-course list withholds the GPA instead of counting ignored courses again', () => {
    const throwing = { getItem() { throw new Error('storage blocked'); }, setItem() {} };
    const stored = raw => ({ getItem: k => k === 'gpaExcludedActualRows' ? raw : null, setItem() {} });
    for (const storage of [stored('{'), stored('{"a":1}'), throwing]) {
        const document = new FakeDocument();
        const table = buildGradesFixture(document);
        const api = loadCampusnetGpaApi({ document, storage });
        const result = api.getCampusnetActualGradeSummary(table);
        assert.equal(result.gpa, null);
        assert.equal(result.exclusionsUnreadable, true);

        api.publicApi.insertGPARow();
        const text = allText(table.querySelector('.gpa-row'));
        assert.match(text, /Ignored courses could not be read/);
        assert.doesNotMatch(text, /7\.32/);
        // One cell across grade, ECTS and note, so the message stays on one line.
        assert.doesNotMatch(text, /\u2014/);
        assert.equal(table.querySelector('.gpa-row').children.length, 2);
    }
    // No saved list is the normal first visit, not a failure.
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    const result = loadCampusnetGpaApi({ document, storage: stored(null) }).getCampusnetActualGradeSummary(table);
    assert.equal(result.gpa, 7.32);
    assert.equal(result.exclusionsUnreadable, false);
});

test('unchanged actual-grade controls and excluded styling make zero writes', () => {
    const api = loadCampusnetGpaApi();
    const row = new FakeElement('tr');
    const cell = row.appendChild(new FakeElement('td'));
    const link = cell.appendChild(new FakeElement('a'));
    const btn = new FakeElement('button');
    const all = [row, cell, link, btn];
    row.querySelectorAll = selector => selector === 'td' ? [cell]
        : selector === 'td span, td a' ? [link]
        : selector.startsWith('[data-gpa-actual-inline-muted') ? [cell, link].filter(e => e.getAttribute('data-gpa-actual-inline-muted') === '1') : [];
    const entry = { row, cells: [cell] };
    for (const excluded of [false, true, false]) {
        api.applyCampusnetActualGradeExclusionState(entry, btn, excluded);
        all.forEach(e => { e.writes = e.style.writes = 0; });
        for (let i = 0; i < 10; i++) api.applyCampusnetActualGradeExclusionState(entry, btn, excluded);
        assert.equal(all.reduce((n,e) => n + e.writes + e.style.writes, 0), 0, 'idle state must not rewrite attributes or styles');
    }
});

test('malformed saved simulations cannot crash the GPA calculator and say what was lost', () => {
    for (const [raw, notice] of [
        ['{', 'Saved planned grades could not be read.'],
        ['{}', 'Saved planned grades could not be read.'],
        ['null', 'Saved planned grades could not be read.'],
        ['[null,1,[]]', '3 saved planned grades could not be read.'],
        ['[{"grade":99,"ects":5},{"grade":7,"ects":-5}]', '2 saved planned grades could not be read.']
    ]) {
        const document = new FakeDocument();
        const table = buildGradesFixture(document);
        const api = loadCampusnetGpaApi({ document, storage: { getItem: k => k === 'gpaSimEntries' ? raw : null, setItem() {} } });
        assert.doesNotThrow(() => api.publicApi.insertGPASimulator());
        assert.equal(table.querySelectorAll('.gpa-sim-row').length, 0);
        assert.equal(table.querySelectorAll('.gpa-sim-add-row').length, 1);
        assert.equal(allText(table.querySelector('.gpa-sim-unread-row')), notice);
    }
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    loadCampusnetGpaApi({ document }).publicApi.insertGPASimulator();
    assert.equal(table.querySelector('.gpa-sim-unread-row'), null, 'no saved plan is not a failure');
});

test('valid saved simulations are restored after filtering malformed entries', () => {
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    const raw = JSON.stringify([null, { code: '34032', name: 'Optics', grade: 7, ects: 5 }]);
    const api = loadCampusnetGpaApi({ document, storage: { getItem: k => k === 'gpaSimEntries' ? raw : null, setItem() {} } });
    api.publicApi.insertGPASimulator();
    const rows = table.querySelectorAll('.gpa-sim-row');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].querySelector('input').value, '34032');
    assert.equal(allText(table.querySelector('.gpa-sim-unread-row')), '1 saved planned grade could not be read.');
});

test('CSSOM color and background serialization does not restart idle styling', () => {
    const api = loadCampusnetGpaApi({ dark: true });
    const btn = new FakeElement('button');
    const row = new FakeElement('tr');
    row.querySelectorAll = () => [];
    const set = btn.style.setProperty.bind(btn.style);
    btn.style.setProperty = (name, value, priority) => {
        set(name, value === '0' ? '0px' : value, priority);
        if (name === 'background-image') set('background', 'none transparent', priority);
    };
    api.applyCampusnetActualGradeExclusionState({ row, cells: [] }, btn, false);
    btn.style.writes = 0;
    api.applyCampusnetActualGradeExclusionState({ row, cells: [] }, btn, false);
    assert.equal(btn.style.writes, 0);
    // An outside renderer changing a value must still be repaired.
    btn.style.setProperty('color', 'black');
    api.applyCampusnetActualGradeExclusionState({ row, cells: [] }, btn, false);
    assert.equal(btn.style.getPropertyValue('color'), 'var(--dtu-ad-accent-soft)');
});

test('grade columns keep fixed widths so hiding or adding a grade cannot shift them, and switching off restores them', () => {
    const api = loadCampusnetGpaApi();
    const table = new FakeElement('table');
    table.className = 'gradesList';
    const header = new FakeElement('tr');
    header.className = 'gradesListHeader';
    for (let i = 0; i < 5; i++) header.appendChild(new FakeElement('td'));
    table.appendChild(header);

    api.applyCampusnetActualGradeColumnLayout(table);
    assert.equal(table.style.getPropertyValue('table-layout'), 'fixed');
    assert.equal(table.style.getPropertyValue('width'), '100%');
    assert.deepEqual(header.children.map(cell => cell.style.getPropertyValue('width')), ['220px', '', '96px', '84px', '100px']);

    const writes = table.writes;
    api.applyCampusnetActualGradeColumnLayout(table);
    assert.equal(table.writes, writes, 'an unchanged layout makes no writes');

    api.clearCampusnetActualGradeColumnLayout(table);
    assert.equal(table.style.getPropertyValue('table-layout'), '');
    assert.equal(table.getAttribute('data-gpa-fixed-columns'), null);
    assert.deepEqual(header.children.map(cell => cell.style.getPropertyValue('width')), ['', '', '', '', '']);
});

test('a planned grade row has no accent stripe and its inputs fit the fixed columns', () => {
    const api = loadCampusnetGpaApi({ dark: true });
    const row = api.createSimRow({ code: '', name: '', grade: 7, ects: 5 });
    assert.equal(row.style.getPropertyValue('border-left'), '');
    const select = row.children[2].children[0];
    const ects = row.children[3].children[0];
    assert.match(select.style.cssText, /width: auto/);
    assert.deepEqual(Array.from(select.children, o => o.textContent), ['12 (A)', '10 (B)', '7 (C)', '4 (D)', '02 (E)', '00 (Fx)', '-3 (F)']);
    assert.match(ects.style.cssText, /max-width: 100%/);
    const css = fs.readFileSync(new URL('darkmode.css', ROOT), 'utf8');
    const simRule = css.match(/table\.gradesList tr\.gpa-sim-row \{[^}]*\}/)[0];
    assert.doesNotMatch(simRule, /border-left/);
});

test('"Add planned grade" sits beside "Only show passed courses" and the estimate note only shows with planned grades', () => {
    for (const saved of [null, JSON.stringify([{ code: '22052', name: 'Signals', grade: 10, ects: 5 }])]) {
        const document = new FakeDocument();
        const table = buildGradesFixture(document);
        const controls = document.createElement('div');
        controls.className = 'educationPassedOnly';
        document.body.appendChild(controls);
        const api = loadCampusnetGpaApi({ document, storage: { getItem: k => k === 'gpaSimEntries' ? saved : null, setItem() {} } });
        api.publicApi.insertGPASimulator();

        const button = controls.children.find(child => child.className === 'gpa-sim-add-btn');
        assert.ok(button, 'button is placed with the page controls');
        assert.equal(button.children.map(child => child.textContent).join(''), '+Add planned gradeNew', 'New label until a planned grade is first added');
        assert.equal(button.style.getPropertyValue('background'), 'transparent', 'outlined, not a filled pill');
        assert.equal(table.querySelector('.gpa-sim-add-row').style.getPropertyValue('display'), 'none');
        assert.equal(table.querySelectorAll('.gpa-sim-disclaimer-row').length, saved ? 1 : 0);
    }
});

test('a failed save while adding a planned grade still switches page watching back on', () => {
    const document = new FakeDocument();
    buildGradesFixture(document);
    const controls = document.createElement('div');
    controls.className = 'educationPassedOnly';
    document.body.appendChild(controls);
    const suppressLog = [];
    const storage = { getItem() { return null; }, setItem() { throw new Error('QuotaExceededError'); } };
    const api = loadCampusnetGpaApi({ document, storage, suppressLog });
    api.publicApi.insertGPASimulator();
    const button = controls.children.find(child => child.className === 'gpa-sim-add-btn');
    const click = (button.listeners && button.listeners.click || [])[0];
    assert.ok(click, 'Add planned grade has a click handler');
    assert.throws(() => click({ preventDefault() {} }), /QuotaExceededError/);
    assert.deepEqual(suppressLog, [true, false]);
});

test('the projected GPA uses the same weighted average as the actual GPA', () => {
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    const saved = JSON.stringify([{ code: '22052', name: 'Signals', grade: 10, ects: 5 }]);
    const api = loadCampusnetGpaApi({
        document,
        storage: { getItem: k => k === 'gpaSimEntries' ? saved : null, setItem() {} }
    });
    api.publicApi.insertGPASimulator();
    api.publicApi.insertGPARow();
    table.querySelector('.gpa-sim-row').children[2].children[0].value = '10';
    api.updateProjectedGPA();

    const cells = table.querySelector('.gpa-projected-row').children;
    assert.equal(cells[1].textContent, '7.40');
    assert.equal(cells[2].textContent, '175', 'DTU style: whole ECTS, a hidden ".0" follows');
    assert.equal(cells[3].textContent, '+0.08');
});

test('a -3 grade written with a Unicode minus still counts', () => {
    const document = new FakeDocument();
    const table = buildGradesFixture(document, [
        ['01001', 'Mathematics 1a', '12 (A)', 5],
        ['01002', 'Mathematics 1b', '\u22123 (F)', 5]
    ]);
    const api = loadCampusnetGpaApi({ document });
    const summary = api.getCampusnetActualGradeSummary(table);
    assert.equal(summary.totalECTS, 10);
    assert.equal(summary.totalWeighted / summary.totalECTS, 4.5);
});

test('a cleared ECTS field is saved and restored empty, never as 5', () => {
    const document = new FakeDocument();
    const table = buildGradesFixture(document);
    let saved = null;
    const storage = { getItem: () => null, setItem(k, v) { if (k === 'gpaSimEntries') saved = v; } };
    const api = loadCampusnetGpaApi({ document, storage });
    const row = api.createSimRow({ code: '22052', name: 'Signals', grade: 10, ects: 5 });
    row.className = 'gpa-sim-row';
    table.appendChild(row);
    row.children[2].children[0].value = '10'; // the fake select does not follow option.selected
    row.children[3].children[0].value = '';
    api.saveSimEntries();
    assert.equal(JSON.parse(saved)[0].ects, null, saved);

    const document2 = new FakeDocument();
    const table2 = buildGradesFixture(document2);
    const api2 = loadCampusnetGpaApi({ document: document2, storage: { getItem: k => k === 'gpaSimEntries' ? saved : null, setItem() {} } });
    api2.publicApi.insertGPASimulator();
    const rows = table2.querySelectorAll('.gpa-sim-row');
    assert.equal(rows.length, 1);
    assert.equal(String(rows[0].children[3].children[0].value), '');
    assert.equal(table2.querySelector('.gpa-sim-unread-row'), null);
    assert.equal(table2.querySelector('.gpa-projected-row'), null, 'no ECTS means no projection');
});

test('Add course finds the last planned row by class, not with :last-of-type (which matches by tag)', () => {
    const src = fs.readFileSync(new URL('darkmode.campusnet-gpa.js', ROOT), 'utf8');
    assert.doesNotMatch(src, /\.[a-zA-Z_-]+:(?:last|first|nth)-of-type/);
});

test('a grade that arrived since the last visit gets one small "New" mark, shown on that visit only', () => {
    const saved = new Map();
    const storage = { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => saved.set(k, String(v)) };
    const location = { hostname: 'campusnet.dtu.dk', pathname: '/cnnet/Grades/Grades.aspx' };
    const visit = (grades) => {
        const document = new FakeDocument();
        document.readyState = 'complete';
        const table = buildGradesFixture(document, grades);
        loadCampusnetGpaApi({ document, storage, location });
        return table.querySelectorAll('.gpa-new-grade').map((chip) => allText(chip.parentNode));
    };
    assert.deepEqual(visit(SCREENSHOT_GRADES), [], 'the first visit only remembers the rows');
    const withNew = [...SCREENSHOT_GRADES, ['02402', 'Introduction to Statistics', '10', '5']];
    const marked = visit(withNew);
    assert.equal(marked.length, 1);
    assert.match(marked[0], /Introduction to Statistics New/);
    assert.deepEqual(visit(withNew), [], 'gone on the next visit');
    // A page where every row looks new (CampusNet changed its rows) shows no marks.
    assert.deepEqual(visit(withNew.map(([c, t, g, e]) => [c + 'x', t, g, e])), []);
});

test('the New mark does not change the row signature that ignored courses are saved under', () => {
    const src = fs.readFileSync(new URL('darkmode.campusnet-gpa.js', ROOT), 'utf8');
    assert.match(src, /clone\.querySelectorAll\('\.gpa-actual-toggle-btn, \.gpa-new-grade'\)/);
});

test('an exam past DTU\'s grading deadline with no grade for its term is listed; a graded or not yet due one is not', () => {
    const api = loadCampusnetGpaApi();
    assert.equal(api.campusnetTermForExam('2025-12-10'), 'v25');
    assert.equal(api.campusnetTermForExam('2026-01-22'), 'v25');
    assert.equal(api.campusnetTermForExam('2026-05-20'), 's26');
    assert.equal(api.campusnetTermForExam('2026-08-14'), 's26');
    assert.equal(api.campusnetTermForExam('2026-10-01'), null);
    const watch = [
        { code: '02110', name: 'Algorithms 2', exam: '2026-12-10', grading: '2027-01-18' },
        { code: '02402', name: 'Statistics', exam: '2026-12-19', grading: '2027-01-26' },
        { code: '01005', name: 'Maths 1', exam: '2026-12-06', grading: '2027-01-12' },
        { code: '34034', name: 'Lasers', exam: '2026-12-07', grading: '2027-02-20' }
    ];
    const grades = [
        { code: '02402', term: 'v26' },
        { code: '01005', term: 's26' }
    ];
    const missing = JSON.parse(JSON.stringify(api.findMissingGrades(watch, grades, '2027-01-27')));
    assert.deepEqual(missing.map((m) => [m.code, m.daysAgo]), [['02110', 9], ['01005', 15]],
        '02402 is graded in v26; 01005 has only an older s26 grade (a retake); 34034 is not due');
});

test('Target GPA: the average still needed, or why there is none', () => {
    const { api } = extractFunctions('darkmode.campusnet-gpa.js', ['gpaTargetOutcome', 'gpaTargetText']);
    // 90 ECTS at 7.0 now (weighted 630), 30 ECTS left.
    const need = api.gpaTargetOutcome(630, 90, 8, 30);
    assert.equal(need.kind, 'need');
    assert.equal(need.value.toFixed(2), '11.00');
    assert.equal(api.gpaTargetText(need, 30), 'Average 11.00 needed on 30 ECTS');
    const tooHigh = api.gpaTargetOutcome(630, 90, 10, 30);
    assert.equal(api.gpaTargetText(tooHigh, 30), 'Not reachable: 12 in all 30 ECTS gives 8.25');
    const easy = api.gpaTargetOutcome(630, 90, 5, 30);
    assert.equal(api.gpaTargetText(easy, 30), '02 in all 30 ECTS still gives 5.75');
    assert.equal(api.gpaTargetText(api.gpaTargetOutcome(0, 0, 10, 15), 15), 'Average 10.00 needed on 15 ECTS', 'no grades yet');
    assert.equal(api.gpaTargetOutcome(630, 90, NaN, 30), null);
    assert.equal(api.gpaTargetOutcome(630, 90, 13, 30), null, 'a target above 12 is no target');
    assert.equal(api.gpaTargetOutcome(630, 90, 8, 0), null);
    assert.equal(api.gpaTargetText(null, NaN), 'Type a target and the ECTS you still have to take');
});

test('ECTS are written as DTU writes them: whole numbers get a hidden ".0", others show their decimal', () => {
    const made = [];
    const fakeCell = () => ({ textContent: '', kids: [], appendChild(c) { this.kids.push(c); return c; } });
    const { api } = extractFunctions('darkmode.campusnet-gpa.js', ['setGpaEctsText', 'makeGpaHiddenDecimal'], {
        globals: { document: { createElement: () => { const el = { attrs: {}, style: { props: {}, setProperty(k, v) { this.props[k] = v; } }, setAttribute(k, v) { this.attrs[k] = v; } }; made.push(el); return el; } } }
    });
    const whole = api.setGpaEctsText(fakeCell(), 10);
    assert.equal(whole.textContent, '10');
    assert.equal(whole.kids.length, 1);
    assert.equal(whole.kids[0].textContent, '.0');
    assert.equal(whole.kids[0].style.props.visibility, 'hidden');
    assert.equal(whole.kids[0].attrs['aria-hidden'], 'true');
    const half = api.setGpaEctsText(fakeCell(), 17.5);
    assert.equal(half.textContent, '17.5');
    assert.equal(half.kids.length, 0);
    assert.equal(api.setGpaEctsText(fakeCell(), '').kids.length, 0, 'empty stays empty');
});

test('Enter in any field we add never submits CampusNet\'s form (its first submit button publishes the grades)', () => {
    const { api } = extractFunctions('darkmode.campusnet-gpa.js', ['styleGpaField'], {
        globals: { isDarkMode: () => true, setCampusnetGpaStyles() {} }
    });
    const listeners = {};
    const field = { tagName: 'INPUT', style: { setProperty() {} }, addEventListener: (t, fn) => { listeners[t] = fn; } };
    api.styleGpaField(field, 'right');
    let prevented = false;
    listeners.keydown({ key: 'Enter', preventDefault() { prevented = true; }, stopPropagation() {} });
    assert.ok(prevented, 'Enter is stopped');
    let other = false;
    listeners.keydown({ key: '7', preventDefault() { other = true; }, stopPropagation() {} });
    assert.equal(other, false, 'typing is untouched');
    // Every input and select the GPA tools create goes through styleGpaField.
    const src = fs.readFileSync(new URL('darkmode.campusnet-gpa.js', ROOT), 'utf8');
    const made = (src.match(/createElement\('(?:input|select)'\)/g) || []).length;
    const styled = (src.match(/styleGpaField\((?!el, align)/g) || []).length;
    assert.equal(styled, made, 'a field without styleGpaField would let Enter publish');
});
