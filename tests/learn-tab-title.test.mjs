// Learn tab titles start with the course code (darkmode.learn-tab-title.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { extractFunctions, readSource } from './_harness.mjs';

const { courseFirstTitle } = extractFunctions('darkmode.learn-tab-title.js', ['courseFirstTitle']).api;

test('the course number moves to the front, nothing else changes', () => {
    assert.equal(courseFirstTitle('Assignments - 34034 Lasers and photonic systems, Fall 2026 - DTU Learn - Technical University of Denmark'),
        '34034 Assignments - Lasers and photonic systems, Fall 2026 - DTU Learn - Technical University of Denmark');
    assert.equal(courseFirstTitle('Week 01 - 34034 Lasers and photonic systems, Fall 2026'), '34034 Week 01 - Lasers and photonic systems, Fall 2026');
    assert.equal(courseFirstTitle('Content - 02451 Introduction to Machine Learning, Fall 2026 - DTU Learn'),
        '02451 Content - Introduction to Machine Learning, Fall 2026 - DTU Learn');
    assert.equal(courseFirstTitle('Assignment 2 - 02451 Introduction to Machine Learning, Fall 2026 - DTU Learn'),
        '02451 Assignment 2 - Introduction to Machine Learning, Fall 2026 - DTU Learn');
});

test('course codes with letters move to the front too', () => {
    // 41B02 and 23F11 are real codes in course-map-data.json; KU codes are the
    // third form darkmode.participant-intel-host.js reads from Learn titles.
    assert.equal(courseFirstTitle('Assignments - 41B02 Industrial Fires, Fall 2026 - DTU Learn'),
        '41B02 Assignments - Industrial Fires, Fall 2026 - DTU Learn');
    assert.equal(courseFirstTitle('Content - 23F11 Chemical food safety, Spring 2027 - DTU Learn'),
        '23F11 Content - Chemical food safety, Spring 2027 - DTU Learn');
    assert.equal(courseFirstTitle('Grades - KU123 Course Name, Fall 2026 - DTU Learn'),
        'KU123 Grades - Course Name, Fall 2026 - DTU Learn');
});

test('a code with no course name after it still moves to the front, with no spare dash', () => {
    assert.equal(courseFirstTitle('Content - 02451'), '02451 Content');
    assert.equal(courseFirstTitle('Content - 02451 - DTU Learn'), '02451 Content - DTU Learn');
    assert.equal(courseFirstTitle('Assignments - 41B02 - DTU Learn'), '41B02 Assignments - DTU Learn');
});

test('titles without a course number, or already done, stay as they are', () => {
    for (const t of ['Homepage - DTU Learn - Technical University of Denmark', '', '34034 Week 01 - Lasers and photonic systems, Fall 2026', 'Grades - 2026 report']) {
        assert.equal(courseFirstTitle(t), t);
    }
});

test('segments that are not DTU course codes stay as they are', () => {
    for (const t of [
        'News - 10min update',
        'Grades - 123456 report',
        'Assignments - 41b02 Industrial Fires, Fall 2026 - DTU Learn',
        '41B02 Assignments - Industrial Fires, Fall 2026 - DTU Learn',
        'KU123 Grades - Course Name, Fall 2026 - DTU Learn'
    ]) {
        assert.equal(courseFirstTitle(t), t, t);
    }
});

test('rewriting a rewritten title changes nothing more', () => {
    for (const t of [
        'Assignments - 34034 Lasers and photonic systems, Fall 2026 - DTU Learn',
        'Assignments - 41B02 Industrial Fires, Fall 2026 - DTU Learn',
        'Content - KU123 Course Name, Fall 2026 - DTU Learn'
    ]) {
        const once = courseFirstTitle(t);
        assert.equal(courseFirstTitle(once), once, t);
    }
});

function loadTabTitleModule({ hostname = 'learn.inside.dtu.dk', isTop = true, title }) {
    const observed = [];
    class FakeMutationObserver {
        constructor(callback) { this.callback = callback; }
        observe(target, options) { observed.push({ callback: this.callback, target, options }); }
        disconnect() {}
    }
    const listeners = {};
    const document = {
        title,
        head: { tagName: 'HEAD' },
        documentElement: { tagName: 'HTML' },
        addEventListener(type, handler) { listeners[type] = handler; }
    };
    const sandbox = {
        location: { hostname },
        document,
        MutationObserver: FakeMutationObserver
    };
    sandbox.window = sandbox;
    sandbox.top = isTop ? sandbox : {};
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readSource('darkmode.learn-tab-title.js'), sandbox, { filename: 'darkmode.learn-tab-title.js' });
    return { document, observed, listeners };
}

test('the module rewrites the title on load and follows titles D2L sets later', () => {
    const { document, observed } = loadTabTitleModule({
        title: 'Assignments - 41B02 Industrial Fires, Fall 2026 - DTU Learn'
    });
    assert.equal(document.title, '41B02 Assignments - Industrial Fires, Fall 2026 - DTU Learn');
    assert.equal(observed.length, 1);
    assert.equal(observed[0].target, document.head);
    assert.deepEqual({ ...observed[0].options }, { childList: true, subtree: true, characterData: true });

    document.title = 'Week 01 - 34034 Lasers and photonic systems, Fall 2026';
    observed[0].callback();
    assert.equal(document.title, '34034 Week 01 - Lasers and photonic systems, Fall 2026');

    document.title = 'Homepage - DTU Learn - Technical University of Denmark';
    observed[0].callback();
    assert.equal(document.title, 'Homepage - DTU Learn - Technical University of Denmark');
});

test('the module does nothing in a frame or on another host', () => {
    const framed = loadTabTitleModule({ isTop: false, title: 'Assignments - 34034 Lasers and photonic systems, Fall 2026' });
    assert.equal(framed.document.title, 'Assignments - 34034 Lasers and photonic systems, Fall 2026');
    assert.deepEqual(framed.observed, []);

    const otherHost = loadTabTitleModule({ hostname: 'kurser.dtu.dk', title: 'Assignments - 34034 Lasers and photonic systems, Fall 2026' });
    assert.equal(otherHost.document.title, 'Assignments - 34034 Lasers and photonic systems, Fall 2026');
    assert.deepEqual(otherHost.observed, []);
});
