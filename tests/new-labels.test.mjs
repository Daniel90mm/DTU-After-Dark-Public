// "New" labels replaced the first-visit popups (Daniel, 2026-11-26): each feature shows a New
// label until it is first used, through the one helper in darkmode.dom.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDom, makeLocalStorage, readSource } from './_harness.mjs';

function fakeDocument() {
    const made = [];
    return {
        made,
        createElement(tag) {
            const attrs = {};
            const props = {};
            const node = {
                tag, attrs, className: '', textContent: '',
                style: { setProperty(k, v, p) { props[k] = [v, p]; }, props },
                setAttribute(k, v) { attrs[k] = String(v); },
                getAttribute(k) { return k in attrs ? attrs[k] : null; },
                removed: false,
                remove() { this.removed = true; }
            };
            made.push(node);
            return node;
        },
        querySelectorAll(sel) {
            const m = /^\[data-dtu-new-label="(.+)"\]$/.exec(sel);
            return m ? made.filter((n) => !n.removed && n.attrs['data-dtu-new-label'] === m[1]) : [];
        }
    };
}

function load(store = {}) {
    const document = fakeDocument();
    const localStorage = makeLocalStorage(store);
    const sandbox = loadDom({ document, localStorage });
    return { dom: sandbox.DTUAfterDarkDom, document, localStorage };
}

test('a New label shows until its key is stored, then never again', () => {
    const { dom, localStorage } = load();
    const label = dom.newLabel('k1');
    assert.equal(label.textContent, 'New');
    assert.equal(label.attrs['data-dtu-ext'], '1');
    assert.equal(label.style.props.background[1], 'important', 'host pages paint button children: inline !important');
    dom.markNewLabelSeen('k1');
    assert.equal(label.removed, true);
    assert.equal(localStorage.getItem('k1'), '1');
    assert.equal(dom.newLabel('k1'), null);
});

test('any stored value counts as used (old keys: bubble seen, bus dismissed or configured)', () => {
    const { dom } = load({ k2: 'dismissed' });
    assert.equal(dom.newLabel('k2'), null);
});

test('marking removes every element tagged with the key, the hint line too', () => {
    const { dom, document } = load();
    dom.newLabel('k3');
    const line = document.createElement('div');
    line.setAttribute('data-dtu-new-label', 'k3');
    dom.markNewLabelSeen('k3');
    assert.equal(line.removed, true);
});

test('on an accent button the label turns white with accent text', () => {
    const { dom } = load();
    assert.equal(dom.newLabel('k4', true).style.props.background[0], '#ffffff');
});

test('the first-visit popups are gone', () => {
    for (const f of ['darkmode.js', 'darkmode.learn-shell.js', 'darkmode.bus.js', 'darkmode.bus.setup.js']) {
        const src = readSource(f);
        assert.doesNotMatch(src, /showOnboardingHint|scheduleOnboardingHint|showBusSetupPrompt|dtu-bus-setup-prompt|dtu-dark-hint/, f);
    }
});

// Each feature: the label is added where it is drawn and marked seen where it is first used.
const FEATURES = [
    ['darkmode.learn-nav.js', 'darkmode.settings.js', "'dtuDarkModeOnboardingHintSeenV2'"],
    ['darkmode.studyplan-exam-schedule.js', 'darkmode.studyplan-exam-schedule.js', 'EXAM_SCHEDULE_NEW_KEY'],
    ['darkmode.campusnet-gpa.js', 'darkmode.campusnet-gpa.js', 'PLANNED_GRADE_NEW_KEY'],
    ['darkmode.campusnet-gpa.js', 'darkmode.campusnet-gpa.js', 'TARGET_GPA_NEW_KEY'],
    ['darkmode.participant-intel-ui.js', 'darkmode.participant-intel-ui.js', 'PROGRAM_FILTER_NEW_KEY'],
    ['darkmode.kurser-course-map.js', 'darkmode.kurser-course-map.js', 'COURSE_MAP_NEW_KEY']
];
for (const [drawn, used, key] of FEATURES) {
    test('New label wired: ' + drawn, () => {
        assert.ok(readSource(drawn).includes('newLabel') && readSource(drawn).includes(key), 'label drawn in ' + drawn);
        assert.ok(readSource(used).includes('markNewLabelSeen(' + key + ')'), 'marked seen in ' + used);
    });
}

test('Bus times item: shown only while the bus was never switched on or off, and the click stores the setup key', () => {
    const src = readSource('darkmode.bus.js');
    const fn = /function syncBusNewItem\(\) \{[\s\S]*?\n    \}\n/.exec(src)[0];
    assert.match(fn, /getItem\(BUS_ENABLED_KEY\) === null && localStorage\.getItem\(BUS_SETUP_DONE_KEY\) === null/);
    assert.match(fn, /setItem\(BUS_SETUP_DONE_KEY, 'dismissed'\)[\s\S]*showBusConfigModal\(\)/);
    assert.match(fn, /!_busConfigModalOpen/);
});
