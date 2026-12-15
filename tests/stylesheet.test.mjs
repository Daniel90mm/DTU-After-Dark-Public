import assert from 'node:assert/strict';
import test from 'node:test';
import { readSource } from './_harness.mjs';

const css = readSource('darkmode.css');
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');

function rules() {
    // Flat walk: returns [selector, body] for every innermost block.
    const out = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(stripped)) !== null) out.push([m[1].trim(), m[2]]);
    return out;
}

test('comments close and braces balance', () => {
    assert.equal((css.match(/\/\*/g) || []).length, (css.match(/\*\//g) || []).length);
    let depth = 0;
    for (const ch of stripped) {
        if (ch === '{') depth++;
        if (ch === '}') depth--;
        assert.ok(depth >= 0, 'closing brace without an opener');
    }
    assert.equal(depth, 0);
});

test('hex colours have a valid length', () => {
    const bad = [...stripped.matchAll(/#([0-9a-f]+)\b(?![-\w])/gi)]
        .map((m) => m[1])
        .filter((hex) => ![3, 4, 6, 8].includes(hex.length));
    assert.deepEqual(bad, []);
});

test('declarations are well formed', () => {
    const problems = [];
    for (const [selector, body] of rules()) {
        if (/^@/.test(selector)) continue;
        for (const decl of body.split(';').map((d) => d.trim()).filter(Boolean)) {
            if (!/^(--|-)?[a-z][a-z0-9-]*\s*:/i.test(decl)) problems.push(`${selector} -> ${decl}`);
            if (/!\s+important|!importnat|!imporant/i.test(decl)) problems.push(`${selector} -> ${decl}`);
            if (/:\s*!important/i.test(decl)) problems.push(`${selector} -> empty value`);
        }
    }
    assert.deepEqual(problems, []);
});

test('no rule has an empty selector or a dangling comma', () => {
    for (const [selector] of rules()) {
        assert.ok(selector.length > 0);
        assert.doesNotMatch(selector, /,\s*$|^\s*,|,\s*,/, selector);
    }
});

test('the dark palette stays on its documented tokens', () => {
    // dark 1, dark 2, text, border, hover -- the five colours docs promise.
    for (const token of ['#1a1a1a', '#2d2d2d', '#e0e0e0', '#404040', '#3d3d3d']) {
        assert.ok(css.includes(token), token);
    }
});

test('session-expired login link and Lessons error banner stay dark', () => {
    assert.match(css, /a\.d2l-link\[href\*="sessionExpired=1"\][^{]*\{\s*background-color:\s*#1a1a1a !important;/);
    assert.match(css, /#root-wrapper \.server-error \{[^}]*background-color:\s*#2d2d2d !important;/);
});

test('D2L palette tokens are remapped to dark surfaces, important, on :root', () => {
    const body = rules().filter(([sel, b]) => sel === ':root' && /--d2l-color-regolith/.test(b)).map(([, b]) => b).join('');
    assert.ok(body, 'a :root rule remaps the D2L surface tokens');
    const decls = [...body.matchAll(/(--d2l-[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*(!important)?\s*;/gi)];
    const names = decls.map((d) => d[1]);
    for (const needed of ['--d2l-color-regolith', '--d2l-color-sylvite', '--d2l-color-gypsum', '--d2l-color-mica', '--d2l-color-celestine-plus-2', '--d2l-theme-background-color-base', '--d2l-theme-background-color-sunken']) {
        assert.ok(names.includes(needed), needed + ' is remapped');
    }
    for (const [, name, hex, important] of decls) {
        assert.ok(important, name + ' needs !important to beat D2L\'s own html rule');
        const n = parseInt(hex.slice(1), 16);
        const lum = 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
        assert.ok(lum < 90, name + ' stays a dark surface, got ' + hex);
    }
});

// Print in light (2026-12-06): one rule in darkmode.css and one in PRINT_LIGHT_CSS for shadow roots and frames.
test('the print rule is layered and the same in darkmode.css and PRINT_LIGHT_CSS', async () => {
    const { loadModuleInternals } = await import('./_harness.mjs');
    const { context } = loadModuleInternals('darkmode.dark-engine.styles.js', [], {});
    const shadow = context.DTUAfterDarkDarkEngineStyles.PRINT_LIGHT_CSS;
    const norm = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
    const at = css.indexOf('@layer dtu-print');
    assert.ok(at > 0, 'darkmode.css has the dtu-print layer');
    assert.equal(norm(css.slice(at)), norm(shadow));
    assert.match(shadow, /@media print/);
});

// Print in light, the inline half: stylesheet rules cannot beat an inline !important colour,
// so darkmode.js takes its inline colours off on beforeprint and puts them back on afterprint.
test('beforeprint strips our inline !important colours and afterprint restores them', async () => {
    const { extractFunctions } = await import('./_harness.mjs');
    const src = readSource('darkmode.js');
    const stashDecls = src.match(/var _lightPrintStash = null;[\s\S]*?var LIGHT_PRINT_PROPS = \[[^\]]*\];/);
    assert.ok(stashDecls, 'startLightPrinting stash declarations found in darkmode.js');

    function fakePrintEl(props) {
        const store = {};
        Object.entries(props).forEach(([k, v]) => { store[k] = v; });
        return {
            style: {
                getPropertyPriority: (prop) => (store[prop] ? store[prop][1] : ''),
                getPropertyValue: (prop) => (store[prop] ? store[prop][0] : ''),
                removeProperty: (prop) => { delete store[prop]; },
                setProperty: (prop, value, priority) => { store[prop] = [value, priority || '']; }
            },
            _store: store
        };
    }
    const el1 = fakePrintEl({ color: ['#e0e0e0', 'important'], 'background-color': ['#1a1a1a', 'important'], margin: ['1px', 'important'] });
    const el2 = fakePrintEl({ color: ['rgb(1, 2, 3)', ''] });
    const el3 = fakePrintEl({ 'border-color': ['#404040', 'important'] });
    const elements = [el1, el2, el3];

    const handlers = {};
    const deepCalls = [];
    let invalidated = 0;
    const fakeDocument = { documentElement: { id: 'root' } };
    const { api } = extractFunctions('darkmode.js', ['startLightPrinting'], {
        globals: {
            window: { addEventListener: (kind, fn) => { handlers[kind] = fn; } },
            document: fakeDocument,
            deepQueryAll: (selector, root) => { deepCalls.push([selector, root]); return elements; },
            invalidateDeepRoots: () => { invalidated++; }
        },
        prelude: stashDecls[0]
    });

    api.startLightPrinting();
    assert.equal(typeof handlers.beforeprint, 'function', 'beforeprint listener registered');
    assert.equal(typeof handlers.afterprint, 'function', 'afterprint listener registered');

    handlers.beforeprint();
    assert.equal(invalidated, 1, 'cached deep roots are dropped so shadow styles are re-read');
    assert.deepEqual(deepCalls[0][0], '[style]');
    assert.equal(deepCalls[0][1], fakeDocument.documentElement);
    assert.equal(el1.style.getPropertyValue('color'), '', 'inline light text colour comes off');
    assert.equal(el1.style.getPropertyValue('background-color'), '');
    assert.equal(el1.style.getPropertyValue('margin'), '1px', 'unrelated inline properties stay');
    assert.equal(el2.style.getPropertyValue('color'), 'rgb(1, 2, 3)', 'non-important colours are left alone');
    assert.equal(el3.style.getPropertyValue('border-color'), '');

    handlers.beforeprint();
    assert.equal(deepCalls.length, 1, 'a second beforeprint while stashed is a no-op');

    el1.style.setProperty('color', 'red', 'important'); // the page sets its own colour while printing
    handlers.afterprint();
    assert.equal(el1.style.getPropertyValue('color'), 'red', 'a colour set during printing is not overwritten');
    assert.equal(el1.style.getPropertyValue('background-color'), '#1a1a1a', 'stashed colours come back');
    assert.equal(el1.style.getPropertyPriority('background-color'), 'important');
    assert.equal(el3.style.getPropertyValue('border-color'), '#404040');

    handlers.afterprint();
    assert.equal(el1.style.getPropertyValue('background-color'), '#1a1a1a', 'a second afterprint is a harmless no-op');
});

test('quiz attempt: the chosen answer row is dark and a struck answer has a visible line', () => {
    const find = (needle) => rules().find(([sel]) => sel.includes(needle));
    const selected = find('tr.d2l-rowshadeonhover-selected');
    assert.ok(selected, 'D2L paints the chosen row #e8f2fc under light text without this rule');
    assert.match(selected[1], /background-color:\s*color-mix\(/);
    const struck = find('.d2l-quiz-strike-toggle[pressed]');
    assert.ok(struck, 'D2L draws the strike line in #494c4e, invisible on the dark page');
    assert.match(struck[1], /text-decoration-color:\s*#ff6b6b/);
});

test('quiz results: question headers have a dark frame, not D2L\'s near-white one', () => {
    const head = rules().find(([sel]) => sel.includes('.updated-submission-question-header'));
    assert.ok(head);
    assert.match(head[1], /border-color:\s*#404040/);
});

test('legacy answer balloon: the white frame and tail are inverted to dark, the text beside them is not', () => {
    const balloon = rules().find(([sel]) => sel.includes('.d_BL') && sel.includes('img.d_BL_tail'));
    assert.ok(balloon, 'D2L draws the self assessment feedback balloon white, under light text');
    assert.match(balloon[1], /filter:\s*invert\(0\.823\)/);
    assert.ok(!balloon[0].includes('d_BL_contents'), 'the text must not be inverted');
});

test('quiz attempt: the rule under the title is the page colour, not the generic grey bar', () => {
    const sep = rules().find(([sel]) => sel.includes('hr.D2LSeparator'));
    assert.ok(sep);
    assert.match(sep[1], /background-color:\s*#1a1a1a/);
});
