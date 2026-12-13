import assert from 'node:assert/strict';
import test from 'node:test';
import { readSource } from './_harness.mjs';

test('legacy pages dark-style the rich-text editor, which the shadow injector skips there', () => {
    const shell = readSource('darkmode.learn-accent-shell.js');
    assert.match(shell, /function styleLegacyHtmlEditors\(scope\)/);
    assert.match(shell, /\n        styleLegacyHtmlEditors\(scope\);/);
    assert.match(shell, /styles\.htmlEditorShadowStyles/);
    assert.match(readSource('darkmode.dark-engine.styles.js'), /htmlEditorShadowStyles: htmlEditorShadowStyles/);
});
