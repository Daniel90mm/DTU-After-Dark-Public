// Due date labels in D2L lists (darkmode.due-date-labels.js): "Due in 2 days" next to
// the bare dates in assignment, quiz and content lists, wording from the deadlines
// timeline formatter. The assignment format used here is the one changes.md recorded
// on 2026-03-03 for .d2l-dates-text: "Due on 26 February, 2026 17:00".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadModuleInternals, readSource } from './_harness.mjs';

function matchesSelector(node, selector) {
    if (!node || node.nodeType !== 1) return false;
    if (selector.startsWith('.')) return String(node.className || '').split(/\s+/).includes(selector.slice(1));
    if (selector.startsWith('[')) return node.getAttribute(selector.slice(1, -1)) !== null;
    return node.tagName === selector.toUpperCase();
}

function collectInto(node, selector, out, includeSelf) {
    if (includeSelf && matchesSelector(node, selector)) out.push(node);
    for (const child of node.childNodes || []) {
        if (child.nodeType !== 1) continue;
        if (matchesSelector(child, selector)) out.push(child);
        collectInto(child, selector, out, false);
    }
}

class FakeEl {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.nodeType = 1;
        this.childNodes = [];
        this.attributes = {};
        this.className = '';
        this._text = '';
        this.parentElement = null;
        this.style = {
            props: {},
            setProperty(key, value) { this.props[key] = value; }
        };
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    }
    appendChild(child) {
        child.parentElement = this;
        this.childNodes.push(child);
        return child;
    }
    remove() {
        const parent = this.parentElement;
        if (parent) {
            const at = parent.childNodes.indexOf(this);
            if (at >= 0) parent.childNodes.splice(at, 1);
        }
        this.parentElement = null;
    }
    get textContent() {
        let text = this._text;
        for (const child of this.childNodes) text += child.textContent;
        return text;
    }
    set textContent(value) {
        this._text = String(value == null ? '' : value);
        this.childNodes = [];
    }
    querySelectorAll(selector) {
        const out = [];
        collectInto(this, selector, out, false);
        return out;
    }
}

function fakeEl(tag, className, text) {
    const node = new FakeEl(tag);
    if (className) node.className = className;
    if (text) node.appendChild({ nodeType: 3, textContent: text });
    return node;
}

function loadDue({ pathname = '/d2l/le/lessons/34034/', enabled = true } = {}) {
    const dom = {
        markExt(node) {
            if (node && node.setAttribute) node.setAttribute('data-dtu-ext', '1');
            return node;
        },
        normalizeWhitespace(value) {
            return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
        },
        deepQueryAll(selector, root) {
            const out = [];
            if (root) collectInto(root, selector, out, true);
            return out;
        },
        copenhagenParts() {
            return { year: 2026, month: 11, day: 24, hour: 12, minute: 0, second: 0, weekday: 2 };
        },
        // Keep the module inert at load in tests; annotation is called directly.
        isTopWindow() { return false; }
    };
    const { api, context } = loadModuleInternals(
        ['darkmode.deadlines.data.js', 'darkmode.deadlines.timeline.js', 'darkmode.due-date-labels.js'],
        ['findDueDate', 'formatDueLabelText', 'dateCandidates', 'quizColumnKind', 'annotateDueDateLabels', 'removeDueDateLabels'],
        {
            DTUAfterDarkDom: dom,
            DTUAfterDarkFeatureFlags: {
                FEATURE_DUE_DATE_LABELS_KEY: 'test-due-date-labels-key',
                isFeatureFlagEnabled: () => enabled
            },
            document: {
                createElement: (tag) => new FakeEl(tag),
                documentElement: new FakeEl('html'),
                addEventListener() {}
            },
            location: { hostname: 'learn.inside.dtu.dk', pathname }
        });
    return { api, context };
}

const TODAY = '2026-11-24';

test('the documented assignment format parses, and its label uses the timeline wording', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/dropbox/user/folders_list.d2l' });
    assert.equal(api.findDueDate('Due on 26 February, 2026 17:00', '2026-02-24', 'labelledOrSingle').iso, '2026-02-26');
    assert.deepEqual({ ...api.formatDueLabelText('2026-02-26', '2026-02-24') }, { text: 'Due in 2 days', urgent: true, days: 2 });
    assert.deepEqual({ ...api.formatDueLabelText('2026-11-25', TODAY) }, { text: 'Due tomorrow', urgent: true, days: 1 });
    assert.deepEqual({ ...api.formatDueLabelText(TODAY, TODAY) }, { text: 'Due today', urgent: true, days: 0 });
    assert.equal(api.formatDueLabelText('2026-12-01', TODAY).urgent, true, 'seven days out is urgent');
    assert.equal(api.formatDueLabelText('2026-12-02', TODAY).urgent, false, 'eight days out is not');
    assert.equal(api.formatDueLabelText('2026-11-23', TODAY), null, 'a past due date gets no label');
    assert.deepEqual({ ...api.formatDueLabelText('2027-01-02', '2026-12-31') }, { text: 'Due in 2 days', urgent: true, days: 2 });
});

test('date parsing accepts the month-name forms D2L prints and rejects impossible dates', () => {
    const { api, context } = loadDue();
    const iso = (text, mode = 'labelledOrFirst') => context.DTUAfterDarkDueDateLabels.findDueDateIso(text, TODAY, mode);
    assert.equal(iso('Due Dec 3, 2026 11:59 PM'), '2026-12-03');
    assert.equal(iso('3 December 2026'), '2026-12-03');
    assert.equal(iso('Due 3rd December, 2026'), '2026-12-03');
    assert.equal(iso('2026-12-03', 'first'), '2026-12-03');
    assert.equal(iso('Dec 10', 'first'), '2026-12-10', 'a no-year date reads as this year');
    assert.equal(iso('Due on 31 February, 2026'), null);
    assert.equal(iso('Due on 32 December, 2026'), null);
    assert.equal(iso('No date here'), null);
    assert.equal(
        iso('Available from 1 December, 2026. Due on 10 December, 2026 17:00', 'labelledOrSingle'),
        '2026-12-10',
        'labelled due date wins over an earlier start date');
    assert.equal(
        iso('1 December, 2026 - 10 December, 2026', 'labelledOrSingle'),
        null,
        'two unlabelled dates are not read as a due date');
});

test('quiz table columns are classified by their header, not by guessing dates', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/quizzing/user/quizzes_list.d2l' });
    assert.equal(api.quizColumnKind('Due Date'), 'due');
    assert.equal(api.quizColumnKind('End Date'), 'end');
    assert.equal(api.quizColumnKind('Availability'), 'availability');
    assert.equal(api.quizColumnKind('Quiz Name'), null);
    assert.equal(api.quizColumnKind('Attempts'), null);
    assert.equal(api.findDueDate('24 November, 2026 - 26 November, 2026', TODAY, 'last').iso, '2026-11-26');
});

test('an assignment row gets one label, and a second pass does not add another', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/dropbox/user/folders_list.d2l' });
    const dates = fakeEl('span', 'd2l-dates-text', 'Due on 26 November, 2026 17:00');
    const root = fakeEl('div', '');
    root.appendChild(dates);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 1);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 1);
    const labels = dates.childNodes.filter((n) => n.nodeType === 1);
    assert.equal(labels.length, 1);
    assert.equal(labels[0].getAttribute('data-dtu-due-label'), '1');
    assert.equal(labels[0].getAttribute('data-dtu-due-iso'), '2026-11-26');
    assert.equal(labels[0].textContent, 'Due in 2 days');
    assert.ok(dates.textContent.startsWith('Due on 26 November, 2026 17:00'), 'DTU text is kept');
});

test('a past assignment due date gets no label', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/dropbox/user/folders_list.d2l' });
    const dates = fakeEl('span', 'd2l-dates-text', 'Due on 20 November, 2026 17:00');
    const root = fakeEl('div', '');
    root.appendChild(dates);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 0);
    assert.equal(dates.childNodes.filter((n) => n.nodeType === 1).length, 0);
});

test('a content due date is labelled on Lessons pages', () => {
    const { api } = loadDue({ pathname: '/d2l/le/lessons/34034/' });
    const due = fakeEl('div', 'due-date-container', 'Due 26 November, 2026');
    const root = fakeEl('div', 'navigation-tree');
    root.appendChild(due);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 1);
    const label = due.childNodes.find((n) => n.nodeType === 1);
    assert.equal(label.textContent, 'Due in 2 days');
});

test('a quiz list due column is labelled next to its date', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/quizzing/user/quizzes_list.d2l' });
    const table = fakeEl('table', 'd2l-table');
    const header = fakeEl('tr', 'd_gh');
    header.appendChild(fakeEl('th', '', 'Quiz'));
    header.appendChild(fakeEl('th', '', 'Due Date'));
    header.appendChild(fakeEl('th', '', 'Attempts'));
    const row = fakeEl('tr', '');
    row.appendChild(fakeEl('td', '', 'Week 1'));
    const dueCell = fakeEl('td', '', '26 November, 2026');
    row.appendChild(dueCell);
    row.appendChild(fakeEl('td', '', '2'));
    table.appendChild(header);
    table.appendChild(row);
    const root = fakeEl('div', '');
    root.appendChild(table);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 1);
    assert.equal(dueCell.childNodes.find((n) => n.nodeType === 1).textContent, 'Due in 2 days');
});

test('with the setting off, annotation removes labels instead of adding them', () => {
    const { api } = loadDue({ pathname: '/d2l/lms/dropbox/user/folders_list.d2l', enabled: false });
    const dates = fakeEl('span', 'd2l-dates-text', 'Due on 26 November, 2026 17:00');
    const stale = fakeEl('span', '');
    stale.setAttribute('data-dtu-due-label', '1');
    stale.setAttribute('data-dtu-due-iso', '2026-11-26');
    stale.textContent = 'Due in 2 days';
    dates.appendChild(stale);
    const root = fakeEl('div', '');
    root.appendChild(dates);
    assert.equal(api.annotateDueDateLabels(root, TODAY), 0);
    assert.equal(dates.childNodes.filter((n) => n.nodeType === 1).length, 0);
    assert.equal(api.removeDueDateLabels(root), undefined);
});

test('the module fails loudly when the timeline formatter is not loaded first', () => {
    assert.throws(() => loadModuleInternals('darkmode.due-date-labels.js', [], {
        DTUAfterDarkDom: {
            markExt: (node) => node,
            deepQueryAll: () => [],
            copenhagenParts: () => ({ year: 2026, month: 11, day: 24, hour: 12, minute: 0, second: 0 }),
            isTopWindow: () => false
        },
        DTUAfterDarkFeatureFlags: {
            FEATURE_DUE_DATE_LABELS_KEY: 'test-due-date-labels-key',
            isFeatureFlagEnabled: () => true
        }
    }), /requires darkmode\.deadlines\.timeline\.js loaded first/);
});

test('both manifests load the labels after the timeline in the Learn group', () => {
    for (const file of ['manifest.json', 'manifest_chrome.json']) {
        const manifest = JSON.parse(readSource(file));
        const group = manifest.content_scripts.find((cs) =>
            cs.matches.includes('*://learn.inside.dtu.dk/*') && (cs.js || []).includes('darkmode.deadlines.js'));
        assert.ok(group, file + ' has the Learn features group');
        const at = group.js.indexOf('darkmode.due-date-labels.js');
        assert.ok(at > group.js.indexOf('darkmode.deadlines.timeline.js'), file + ' loads due-date-labels after the timeline');
    }
});
