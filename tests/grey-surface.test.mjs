import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModuleInternals, makeLocation } from './_harness.mjs';

// The two generic dark-mode rules of 2026-12-15: legacy wrappers take the surface under them (no grey
// blocks on the page), and authored dark text is lifted so it reads on the dark page.
function load(url) {
    return loadModuleInternals(['darkmode.dark-engine.page-cases.js', 'darkmode.dark-engine.styles.js', 'darkmode.dark-engine.js'],
        ['applyLighterDarkStyle', 'liftedTextColor', 'contrastOnPage', 'parseRgb'], {
            document: { querySelectorAll: () => [], documentElement: {}, addEventListener: () => {} },
            window: { location: makeLocation(url) },
            MutationObserver: class { observe() {} },
            customElements: { get: () => ({}), whenDefined: () => Promise.resolve() },
            setTimeout: () => 0,
            clearTimeout: () => {},
            DTUAfterDarkDarkEngineDeps: { isDarkModeEnabled: () => false }
        }).api;
}

function fakeEl(matching, frameInWidget) {
    const props = {};
    return {
        tagName: 'DIV',
        style: {
            setProperty: (p, v, pr) => { props[p] = [v, pr]; },
            getPropertyValue: (p) => (props[p] ? props[p][0] : ''),
            getPropertyPriority: (p) => (props[p] ? props[p][1] : '')
        },
        matches: (sel) => sel.split(',').map((s) => s.trim()).some((s) => matching.includes(s)),
        closest: () => null,
        hasAttribute: () => false,
        getAttribute: () => '',
        ownerDocument: { location: makeLocation('https://learn.inside.dtu.dk/d2l/lms/grades/my_grades/main.d2l?ou=1'),
            defaultView: { frameElement: frameInWidget ? { closest: () => ({}) } : null } },
        props
    };
}

test('a legacy wrapper (.dco) takes the surface under it, not the card grey', () => {
    const api = load('https://learn.inside.dtu.dk/d2l/lms/grades/my_grades/main.d2l?ou=1');
    const el = fakeEl(['.dco']);
    api.applyLighterDarkStyle(el);
    assert.equal(el.props['background-color'][0], 'transparent');
    assert.equal(el.props.color[0], '#e0e0e0');
});

test('inside a homepage widget iframe the wrapper keeps the card grey', () => {
    const api = load('https://learn.inside.dtu.dk/d2l/home/1');
    const el = fakeEl(['.dco'], true);
    api.applyLighterDarkStyle(el);
    assert.equal(el.props['background-color'][0], '#2d2d2d');
});

test('authored dark text: neutral gets no hue, coloured text is lightened to contrast 4.5', () => {
    const api = load('https://learn.inside.dtu.dk/d2l/home');
    assert.equal(api.liftedTextColor({ r: 0, g: 0, b: 0 }), '');
    assert.equal(api.liftedTextColor({ r: 32, g: 33, b: 34 }), '');
    const blue = api.liftedTextColor({ r: 31, g: 56, b: 100 });
    assert.match(blue, /^rgb\(/);
    assert.ok(api.contrastOnPage(api.parseRgb(blue)) >= 4.5, blue);
    assert.ok(api.contrastOnPage({ r: 0, g: 0, b: 0 }) < 3);
});
