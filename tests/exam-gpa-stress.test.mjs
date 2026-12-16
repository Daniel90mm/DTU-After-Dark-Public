// Stress tests for the Study Planner exam schedule, the shared iCalendar
// writer, CampusNet GPA tools and the deadline period data.
//
// From a DeepSeek stress run (2026-12-16); each failed before its fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { loadDom, loadModuleInternals, plain, readSource } from './_harness.mjs';

const examHtml = readSource('tests/fixtures/exam-dates-2026-11-07.html');
const coursePages = JSON.parse(readSource('tests/fixtures/kurser-exam-fields.json'));

function loadExam() {
    const sandbox = {};
    sandbox.globalThis = sandbox;
    loadDom(sandbox);
    vm.runInNewContext(readSource('darkmode.ics.js'), sandbox);
    vm.runInNewContext(readSource('darkmode.studyplan-exam-schedule-core.js'), sandbox);
    return {
        core: sandbox.DTUAfterDarkExamScheduleCore,
        ics: sandbox.DTUAfterDarkIcs
    };
}

const { core, ics } = loadExam();
const sections = core.parseExamTable(examHtml).sections;
const autumn = core.parsePlannerPeriod('13 weeks autumn 2026');
const spring = core.parsePlannerPeriod('13 weeks spring 2027');
const winterSection = core.findExamSection(sections, autumn);
const summerSection = core.findExamSection(sections, spring);
const fields = (code) => core.parseCourseExamFields(coursePages[code]);
const written = (examText, name = 'Some course') => ({
    examText,
    assessmentText: 'Written examination',
    durationText: 'Written exam: 4 hours',
    name,
    volume: '2026-2027'
});

function loadDeadlinesData() {
    const sandbox = {};
    sandbox.globalThis = sandbox;
    loadDom(sandbox);
    vm.runInNewContext(readSource('darkmode.deadlines.data.js'), sandbox);
    return sandbox.DTUAfterDarkDeadlinesData;
}

// ===== GPA fake DOM (enough for the table parser and simulator) =====

class FakeStyle {
    constructor() {
        this.cssText = '';
        this.properties = new Map();
    }
    setProperty(name, value, priority = '') {
        this.properties.set(name, { value: String(value), priority });
    }
    getPropertyValue(name) {
        return this.properties.get(name)?.value || '';
    }
    getPropertyPriority(name) {
        return this.properties.get(name)?.priority || '';
    }
    removeProperty(name) {
        this.properties.delete(name);
    }
}

function matchesCompound(element, compound) {
    if (!element || !compound || compound === '*') return true;
    let rest = compound.trim();
    const tagMatch = /^[a-z0-9-]+/i.exec(rest);
    if (tagMatch) {
        if (element.tagName !== tagMatch[0].toLowerCase()) return false;
        rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length) {
        let match;
        if ((match = /^\.([a-z0-9_-]+)/i.exec(rest))) {
            if (!element.classList.contains(match[1])) return false;
        } else if ((match = /^#([a-z0-9_-]+)/i.exec(rest))) {
            if (element.id !== match[1]) return false;
        } else if ((match = /^\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest))) {
            const actual = element.getAttribute(match[1].trim());
            const wanted = match[2] ?? match[3] ?? match[4];
            if (actual === null) return false;
            if (wanted !== undefined && String(actual) !== String(wanted)) return false;
        } else if (rest.startsWith(':first-child')) {
            if (!element.parentNode || element.parentNode.children[0] !== element) return false;
            rest = rest.slice(':first-child'.length);
            continue;
        } else if (rest.startsWith(':last-child')) {
            const siblings = element.parentNode ? element.parentNode.children : [];
            if (!element.parentNode || siblings[siblings.length - 1] !== element) return false;
            rest = rest.slice(':last-child'.length);
            continue;
        } else {
            return false;
        }
        rest = rest.slice(match[0].length);
    }
    return true;
}

function matchesSelector(element, selector) {
    return String(selector).split(',').some((group) => {
        const parts = group.trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return false;
        if (!matchesCompound(element, parts[parts.length - 1])) return false;
        let node = element.parentElement;
        for (let i = parts.length - 2; i >= 0; i--) {
            while (node && !matchesCompound(node, parts[i])) node = node.parentElement;
            if (!node) return false;
            node = node.parentElement;
        }
        return true;
    });
}

class FakeElement {
    constructor(tagName) {
        this.tagName = String(tagName).toLowerCase();
        this.children = [];
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = {};
        this.className = '';
        this.id = '';
        this.style = new FakeStyle();
        this.textContent = '';
        this.value = '';
        this.title = '';
        this.type = '';
        this.placeholder = '';
        this.hidden = false;
        this.colSpan = 1;
        this.listeners = {};
    }
    get classList() {
        const element = this;
        return {
            contains(name) { return element.className.split(/\s+/).filter(Boolean).includes(name); },
            toggle(name, force) {
                const classes = new Set(element.className.split(/\s+/).filter(Boolean));
                const enabled = force === undefined ? !classes.has(name) : !!force;
                if (enabled) classes.add(name); else classes.delete(name);
                element.className = Array.from(classes).join(' ');
            },
            add(name) {
                const classes = new Set(element.className.split(/\s+/).filter(Boolean));
                classes.add(name);
                element.className = Array.from(classes).join(' ');
            },
            remove(name) {
                element.className = element.className.split(/\s+/).filter((item) => item && item !== name).join(' ');
            }
        };
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
        if (!this.parentNode) return null;
        return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] || null;
    }
    get previousElementSibling() {
        if (!this.parentNode) return null;
        return this.parentNode.children[this.parentNode.children.indexOf(this) - 1] || null;
    }
    appendChild(child) {
        if (child.parentNode) child.remove();
        this.children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
    }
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
        this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
        this.parentNode = null;
        this.parentElement = null;
    }
    removeChild(child) {
        this.children = this.children.filter((item) => item !== child);
        child.parentNode = null;
        child.parentElement = null;
        return child;
    }
    after(child) {
        if (!this.parentNode) return;
        const index = this.parentNode.children.indexOf(this);
        this.parentNode.insertBefore(child, this.parentNode.children[index + 1] || null);
    }
    setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'id') this.id = String(value);
        if (name === 'class') this.className = String(value);
    }
    getAttribute(name) {
        if (name === 'id') return this.id || null;
        if (name === 'class') return this.className || null;
        return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }
    removeAttribute(name) {
        delete this.attributes[name];
    }
    matches(selector) { return matchesSelector(this, selector); }
    querySelectorAll(selector) {
        const found = [];
        const visit = (node) => {
            for (const child of node.children) {
                if (matchesSelector(child, selector)) found.push(child);
                visit(child);
            }
        };
        visit(this);
        return found;
    }
    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn) {
        (this.listeners[type] = this.listeners[type] || []).push(fn);
    }
    click() {
        (this.listeners.click || []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {} }));
    }
    focus() {}
    cloneNode(deep) {
        const clone = new FakeElement(this.tagName);
        clone.className = this.className;
        clone.id = this.id;
        clone.attributes = { ...this.attributes };
        clone.textContent = this.textContent;
        if (deep) this.children.forEach((child) => clone.appendChild(child.cloneNode(true)));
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
        if (matchesSelector(this.documentElement, selector)) return this.documentElement;
        return this.documentElement.querySelector(selector);
    }
    querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
}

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
    return cell;
}

function buildGradesTable(document, rows) {
    const table = document.createElement('table');
    table.className = 'gradesList';
    const header = document.createElement('tr');
    header.className = 'gradesListHeader';
    ['Number', 'Title', 'Grade', 'ECTS', 'Date'].forEach((text) => appendCell(document, header, text));
    table.appendChild(header);
    rows.forEach(([code, title, grade, ects, term = 's26'], index) => {
        const row = document.createElement('tr');
        row.className = index % 2 ? 'context_alternating' : 'context_direct';
        appendCell(document, row, code);
        appendCell(document, row, title);
        appendCell(document, row, grade, 'span');
        appendCell(document, row, ects);
        appendCell(document, row, term);
        table.appendChild(row);
    });
    document.body.appendChild(table);
    return table;
}

function makeLocalStorage(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { store.set(key, String(value)); },
        removeItem: (key) => { store.delete(key); },
        clear: () => store.clear(),
        dump: () => Object.fromEntries(store)
    };
}

function loadGpa({ document, storage = makeLocalStorage(), names = ['getCampusnetActualGradeEntries', 'getCampusnetActualGradeSummary', 'calculateCampusnetWeightedGpa', 'createSimRow', 'updateProjectedGPA'] } = {}) {
    const { api, context } = loadModuleInternals('darkmode.campusnet-gpa.js', names, {
        document,
        window: { location: { hostname: 'test.invalid', pathname: '/' } },
        localStorage: storage,
        DTUAfterDarkCampusnetGpaDeps: {
            isTopWindow() { return true; },
            isFeatureEnabled() { return true; },
            isDarkMode() { return false; },
            setSuppressHeavyWork() {}
        }
    });
    return { api, context, storage };
}

// ===== Bugs =====

test('an ignored course stays ignored when CampusNet shows its title in the other language', () => {
    /**
     * Invariant 1: a course the student chose to ignore never enters the GPA.
     * CampusNet writes course titles in Danish or English (the module's own
     * "language-proof key" comment says so), but the ignore signature includes
     * the title. Switching the page language, or DTU correcting a title,
     * changes the signature, so the ignored course comes back into the GPA.
     * Right behaviour: the saved ignore still matches the same course row.
     */
    const firstDocument = new FakeDocument();
    const firstTable = buildGradesTable(firstDocument, [
        ['02110', 'Algorithms and Data Structures 2', '7 (C)', 5, 's26']
    ]);
    const first = loadGpa({ document: firstDocument });
    const signature = first.api.getCampusnetActualGradeEntries(firstTable)[0].signature;
    assert.ok(signature);

    const storage = makeLocalStorage({ gpaExcludedActualRows: JSON.stringify([signature]) });
    const secondDocument = new FakeDocument();
    const secondTable = buildGradesTable(secondDocument, [
        ['02110', 'Algoritmer og datastrukturer 2', '7 (C)', 5, 's26']
    ]);
    const second = loadGpa({ document: secondDocument, storage });
    const summary = second.api.getCampusnetActualGradeSummary(secondTable);
    assert.equal(summary.excludedCount, 1,
        'the same ignored course must stay ignored when CampusNet shows its title in another language');
    assert.equal(summary.gpa, null, 'an ignored course must not produce a GPA');
    assert.equal(summary.totalECTS, 0);
});

test('a July 3-week course keeps its exam line on the course page through June', () => {
    /**
     * Invariant 4: a course with an unknown date shows a clear state, never a
     * wrong date. DTU's exam table has no July exam day, and
     * resolveThreeWeekExam says so ("DTU's table has no exam day for July
     * courses"). On the kurser page the July 2027 period starts on 5 July, but
     * coursePageExams uses periodStartIso (1 June for every summer month) and
     * drops the line from 1 June onwards, leaving the page saying no exam
     * period is in the table. Right behaviour: the July 2027 line remains with
     * its not-confirmed state until the period is over.
     */
    const julyFields = {
        scheduleText: 'July',
        examText: 'The last day of the 3-weeks teaching',
        assessmentText: 'Written examination',
        durationText: '',
        name: 'Some course',
        volume: '2026-2027'
    };
    const before = plain(core.coursePageExams('34539', julyFields, sections, '2027-05-31'));
    assert.equal(before.length, 1, 'before June the July course is listed');
    assert.equal(before[0].label, 'July 2027');
    assert.equal(before[0].result.status, 'unconfirmed');
    assert.match(before[0].result.reason, /no exam day for July courses/);

    const duringJune = plain(core.coursePageExams('34539', julyFields, sections, '2027-06-15'));
    assert.equal(duringJune.length, 1,
        'the July 2027 course is still ahead on 15 June, so its unknown-date line must not disappear');
    assert.equal(duringJune[0].result.status, 'unconfirmed');
    assert.match(duringJune[0].result.reason, /no exam day for July courses/);
});

test('a course hidden under the old key (title and term) stays hidden', () => {
    const firstDocument = new FakeDocument();
    const firstTable = buildGradesTable(firstDocument, [
        ['02110', 'Algorithms and Data Structures 2', '7 (C)', 5, 's26']
    ]);
    const first = loadGpa({ document: firstDocument });
    const entry = first.api.getCampusnetActualGradeEntries(firstTable)[0];
    assert.match(entry.legacySignature, /algorithms and data structures 2/);
    const storage = makeLocalStorage({ gpaExcludedActualRows: JSON.stringify([entry.legacySignature]) });
    const secondDocument = new FakeDocument();
    const secondTable = buildGradesTable(secondDocument, [
        ['02110', 'Algorithms and Data Structures 2', '7 (C)', 5, 's26']
    ]);
    const summary = loadGpa({ document: secondDocument, storage }).api.getCampusnetActualGradeSummary(secondTable);
    assert.equal(summary.excludedCount, 1);
    assert.equal(summary.gpa, null);
});
