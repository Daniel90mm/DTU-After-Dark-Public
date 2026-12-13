// A style fight (two painters restyling one element in turn) hung Firefox on a quiz page on 2026-12-12.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readSource } from './_harness.mjs';

function load() {
    const ctx = { console: { warn() { } }, performance: { now: () => ctx.t } , t: 0 };
    ctx.globalThis = ctx;
    vm.runInNewContext(readSource('darkmode.loop-guard.js'), ctx);
    return { guard: ctx.DTUAfterDarkLoopGuard, ctx };
}

test('an element restyled a few times is always allowed, also across time', () => {
    const { guard, ctx } = load();
    const el = {};
    for (let i = 0; i < 500; i++) { ctx.t += 50; assert.equal(guard.allowRestyle(el), true); }
    assert.equal(guard.fightingCount(), 0);
});

test('an element restyled over 100 times in one second is left alone from then on', () => {
    const { guard, ctx } = load();
    const el = {};
    let refused = 0;
    for (let i = 0; i < 300; i++) { ctx.t += 1; if (!guard.allowRestyle(el)) refused++; }
    assert.equal(refused, 200);
    ctx.t += 60000;
    assert.equal(guard.allowRestyle(el), false, 'a fighting element stays excluded');
    assert.equal(guard.allowRestyle({}), true, 'other elements are unaffected');
    assert.equal(guard.isStopped(), false);
});

test('many fighting elements stop the engine and run the stop callbacks once', () => {
    const { guard, ctx } = load();
    let calls = 0;
    guard.whenStopped(() => calls++);
    for (let e = 0; e < 40; e++) {
        const el = {};
        for (let i = 0; i < 150; i++) guard.allowRestyle(el);
    }
    assert.equal(guard.isStopped(), true);
    assert.equal(calls, 1);
    assert.equal(guard.allowRestyle({}), false);
    let late = 0;
    guard.whenStopped(() => late++);
    assert.equal(late, 1, 'a callback registered after the stop runs at once');
});

test('the engine paints through the guard', () => {
    const src = readSource('darkmode.dark-engine.js');
    assert.match(src, /function applyDarkStyle\(el\) \{\n.*\n\s*if \(!loopGuard\.allowRestyle\(el\)\) return;/);
    assert.match(src, /function applyLighterDarkStyle\(el\) \{\n.*\n\s*if \(!loopGuard\.allowRestyle\(el\)\) return;/);
});

test('an observer reacting to one element over 100 times a second is told to stop, whoever wrote the style', () => {
    const { guard, ctx } = load();
    const el = {};
    let refused = 0;
    for (let i = 0; i < 300; i++) { ctx.t += 1; if (!guard.allowReaction(el)) refused++; }
    assert.equal(refused, 200);
    assert.equal(guard.allowRestyle(el), false, 'the same element is out for painters too');
    assert.equal(guard.allowReaction({}), true);
});

test('both observers react through the guard', () => {
    assert.match(readSource('darkmode.js'), /DTUAfterDarkLoopGuard\.allowReaction\(el\)\) continue;/);
    assert.match(readSource('darkmode.dark-engine.js'), /if \(!loopGuard\.allowReaction\(el\)\) return;/);
});
