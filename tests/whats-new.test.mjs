import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('darkmode.settings.whats-new.js', ROOT), 'utf8'), sandbox);
const api = sandbox.DTUAfterDarkWhatsNew;
// Middle dot, en and em dash, arrows: never in UI copy.
const BANNED = new RegExp('[' + [0xb7, 0x2013, 0x2014, 0x2192, 0x21d2, 0x2190, 0x2194].map((c) => String.fromCharCode(c)).join('') + ']');

test('the released version has student notes, at most 4 short lines of known kinds', () => {
    const version = JSON.parse(fs.readFileSync(new URL('manifest.json', ROOT), 'utf8')).version;
    assert.ok(api.NOTES[version], 'darkmode.settings.whats-new.js has no notes for ' + version);
    for (const [v, items] of Object.entries(api.NOTES)) {
        assert.ok(items.length >= 1 && items.length <= 4, v + ': 1 to 4 lines');
        for (const [kind, text] of items) {
            assert.ok(['new', 'better', 'fixed'].includes(kind), v + ': kind ' + kind);
            assert.ok(text.length <= 100, v + ': keep it short: ' + text);
            assert.ok(!BANNED.test(text), v + ': banned character in ' + text);
        }
    }
});

test('a build between releases shows the newest older notes', () => {
    const versions = Object.keys(api.NOTES).sort(api.compareVersions);
    const newest = versions[versions.length - 1];
    assert.equal(api.notesFor(newest).version, newest);
    assert.equal(api.notesFor(newest + '.1').version, newest);
    assert.equal(api.notesFor('0.0.1'), null);
    assert.ok(api.compareVersions('9.10.0', '9.3.6') > 0);
});
