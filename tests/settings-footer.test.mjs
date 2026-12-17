import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { loadModuleInternals, loadModulesInternals } from './_harness.mjs';

const ROOT = new URL('../', import.meta.url);

function fixture() {
    const keyHandlers = new Set();
    const document = { activeElement: null, addEventListener(k, fn) { if (k === 'keydown') keyHandlers.add(fn); }, removeEventListener(k, fn) { keyHandlers.delete(fn); } };
    function element(tag) {
        return {
            tag, children: [], attrs: {}, listeners: {}, parentNode: null, tabIndex: tag === 'button' || tag === 'input' ? 0 : -1,
            closest() { return null; },
            style: { overflow: '', setProperty() {} },
            setAttribute(k, v) { this.attrs[k] = String(v); },
            getAttribute(k) { return this.attrs[k] ?? null; },
            appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
            remove() { this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; },
            addEventListener(k, fn) { this.listeners[k] = fn; },
            focus() { document.activeElement = this; }, select() {}, getClientRects() { return [1]; },
            contains(e) { return e === this || this.children.some(c => c.contains(e)); },
            querySelectorAll(selector) {
                const all = this.children.flatMap(c => [c, ...c.querySelectorAll('*')]);
                if (selector === '*') return all;
                if (selector === 'button' || selector === 'input') return all.filter(c => c.tag === selector);
                return all.filter(c => c.tag === 'button' || c.tag === 'input');
            },
            querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
            get firstChild() { return this.children[0] || null; }
        };
    }
    document.body = element('body'); document.documentElement = element('html');
    document.body.style.overflow = 'auto'; document.documentElement.style.overflow = 'scroll';
    document.createElement = element;
    document.querySelector = () => document.body.children.find(c => c.className === 'dtu-paused-url-rules-modal') || null;
    const opener = element('button'); opener.isConnected = true; opener.focus();
    const mockWindow = { location: { origin: 'https://learn.inside.dtu.dk', pathname: '/d2l/home', href: 'https://learn.inside.dtu.dk/d2l/home?private=value' } };
    const { api } = loadModulesInternals([
        'darkmode.settings.bridge.js',
        'darkmode.settings.pause.js',
        'darkmode.settings.footer.js',
        'darkmode.settings.whats-new.js',
        'darkmode.settings.js'
    ], ['showPausedUrlRulesModal', 'removePausedUrlRulesModal', 'getAfterDarkDebugIdeasMailtoHref', 'createAfterDarkDisclaimerFooter'], {
        document, window: mockWindow, requestAnimationFrame: fn => fn(), setTimeout: fn => fn(),
        DTUAfterDarkDom: loadModuleInternals('darkmode.dom.js', [], { document }).context.DTUAfterDarkDom,
        DTUAfterDarkSettingsDeps: {
            isTopWindow: () => true,
            isDarkModeEnabled: () => true,
            getCurrentUrlWithoutHash: () => 'https://learn.inside.dtu.dk/d2l/home',
            markExt() {},
            getUrlPausePatterns: () => [],
            buildSuggestedPausePatternsForCurrentUrl: () => [],
            normalizeUrlPausePattern: v => v,
            getMatchingUrlPausePatterns: () => [],
            isFollowingDeviceTheme: () => true,
            getAccentThemeId: () => 'dtu_red',
            getFeatureKeys: () => ({ library: 'kLib', courseMap: 'kMap' }),
            isFeatureFlagEnabled: (k) => k !== 'kMap',
            isBusEnabled: () => false,
            isDeadlinesEnabled: () => true
        }
    });
    api.showPausedUrlRulesModal();
    const overlay = document.querySelector(); const modal = overlay.children[0];
    return { api, mockWindow, document, modal, overlay, opener, keyHandlers, key(key, shiftKey = false) {
        const e = { key, shiftKey, preventDefault() { this.prevented = true; }, stopPropagation() {} };
        for (const fn of keyHandlers) fn(e);
        if (!keyHandlers.size) overlay.listeners.keydown?.(e);
        return e;
    } };
}

test('paused URL dialog has a name, a labelled input and live status', () => {
    const f = fixture();
    assert.equal(f.modal.getAttribute('role'), 'dialog');
    assert.equal(f.modal.getAttribute('aria-modal'), 'true');
    assert.ok(f.modal.getAttribute('aria-labelledby'));
    assert.ok(f.modal.querySelector('input').getAttribute('aria-label'));
    assert.equal(f.modal.querySelectorAll('*').filter(e => e.getAttribute('role') === 'status').length, 1);
});

test('paused URL dialog wraps Tab and Shift+Tab within its controls', () => {
    const f = fixture(); const controls = f.modal.querySelectorAll('button, input');
    controls.at(-1).focus(); assert.equal(f.key('Tab').prevented, true); assert.equal(f.document.activeElement, controls[0]);
    controls[0].focus(); assert.equal(f.key('Tab', true).prevented, true); assert.equal(f.document.activeElement, controls.at(-1));
    f.opener.focus(); f.key('Tab'); assert.equal(f.document.activeElement, controls[0]);
});

test('closing paused URLs restores scroll and focus, and removes its key handler', () => {
    const f = fixture(); assert.equal(f.document.body.style.overflow, 'hidden');
    f.key('Escape');
    assert.equal(f.document.querySelector(), null); assert.equal(f.keyHandlers.size, 0);
    assert.equal(f.document.body.style.overflow, 'auto'); assert.equal(f.document.documentElement.style.overflow, 'scroll');
    assert.equal(f.document.activeElement, f.opener);
});

test('feedback prepares an email with the page path, version, browser, theme and features that are off', () => {
    const f = fixture(); const url = new URL(f.api.getAfterDarkDebugIdeasMailtoHref());
    assert.equal(url.protocol, 'mailto:'); assert.equal(url.pathname, 'daniel-yttesen@hotmail.com');
    assert.equal(url.searchParams.get('subject'), 'DTU After Dark - Debug/Ideas');
    const body = url.searchParams.get('body');
    assert.match(body, /^Hi Daniel,\n\nIdea or issue:\n\n\n\nTechnical details \(delete anything you do not want to share\):\n/);
    assert.match(body, /\nPage: https:\/\/learn\.inside\.dtu\.dk\/d2l\/home\n/);
    assert.match(body, /\nExtension: DTU After Dark[^\n]*\n/);
    assert.match(body, /\nTheme: dark \(follows device\), accent dtu_red\n/);
    assert.match(body, /\nFeatures off: courseMap, bus\n/);
    assert.match(body, /\nSystem: [^\n]+\n/);
    assert.match(body, /\nRecent problems: none\n$/);
});

test('feedback names the page without its course, unit or topic ids', () => {
    const f = fixture();
    f.mockWindow.location.pathname = '/d2l/le/lessons/326408/units/1250709';
    const body = new URL(f.api.getAfterDarkDebugIdeasMailtoHref()).searchParams.get('body');
    assert.match(body, /\nPage: https:\/\/learn\.inside\.dtu\.dk\/d2l\/le\/lessons\/N\/units\/N\n/);
    assert.doesNotMatch(body, /326408|1250709/);
});

test('feedback lists the last 3 recent problems and drops the oldest when the link grows too long', () => {
    const f = fixture();
    const p = (n, len = 20, ch = 'x') => ({ day: '2026-11-2' + n, text: 'Problem ' + n + ' ' + ch.repeat(len) });
    const body3 = new URL(f.api.getAfterDarkDebugIdeasMailtoHref([p(1), p(2), p(3), p(4)])).searchParams.get('body');
    assert.match(body3, /\nRecent problems:\n- 2026-11-22 Problem 2 x+\n- 2026-11-23 Problem 3 x+\n- 2026-11-24 Problem 4 x+\n$/);
    const long = f.api.getAfterDarkDebugIdeasMailtoHref([p(1, 300, '%'), p(2, 300, '%'), p(3, 300, '%')]); // each % takes 3 characters in the link
    assert.ok(long.length <= 1900, 'link fits: ' + long.length);
    assert.doesNotMatch(new URL(long).searchParams.get('body'), /Problem 1 /);
    assert.match(new URL(long).searchParams.get('body'), /Problem 3 /);
});

test('feedback never puts the query string or hash of the page in the draft', async () => {
    const f = fixture(); const footer = f.api.createAfterDarkDisclaimerFooter();
    const button = footer.querySelectorAll('button').find(e => e.getAttribute('aria-label') === 'Send feedback or bug report by email');
    assert.equal(button.type, 'button');
    button.listeners.click({ preventDefault() {}, stopPropagation() {} });
    await new Promise((r) => setImmediate(r));
    const draft = new URL(f.mockWindow.location.href);
    assert.equal(draft.protocol, 'mailto:');
    assert.doesNotMatch(draft.searchParams.get('body'), /private=value/);
});

test('every Settings switch, select and colour input has a name for screen readers', () => {
    for (const file of ['darkmode.settings.js', 'darkmode.settings.pause.js', 'darkmode.settings.footer.js']) {
        const lines = fs.readFileSync(new URL(file, ROOT), 'utf8').split('\n');
        lines.forEach((line, i) => {
            if (!/createElement\('select'\)|\.type = '(?:checkbox|color)'/.test(line)) return;
            const near = lines.slice(Math.max(0, i - 4), i + 10).join('\n');
            assert.match(near, /aria-label/, `${file}:${i + 1} control has no aria-label`);
        });
    }
});

test('a missing Settings deps object warns once and still returns the fallback', () => {
    const warned = [];
    const { api } = loadModuleInternals('darkmode.settings.bridge.js', ['callDep', 'getDepValue'], {
        console: { warn: message => warned.push(message) }
    });
    assert.equal(api.callDep('isDarkModeEnabled', [], false), false);
    assert.equal(api.getDepValue('accentThemeOrder', 'fallback'), 'fallback');
    assert.equal(warned.length, 1);
    assert.match(warned[0], /DTUAfterDarkSettingsDeps is missing/);
});

test('a missing Settings dependency is named once, not on every call', () => {
    const warned = [];
    const { api } = loadModuleInternals('darkmode.settings.bridge.js', ['callDep'], {
        console: { warn: message => warned.push(message) },
        DTUAfterDarkSettingsDeps: {}
    });
    assert.equal(api.callDep('saveDarkModePreference', [true], 'fallback'), 'fallback');
    assert.equal(api.callDep('saveDarkModePreference', [false], 'fallback'), 'fallback');
    assert.equal(warned.length, 1);
    assert.match(warned[0], /DTUAfterDarkSettingsDeps\.saveDarkModePreference is missing/);
});
