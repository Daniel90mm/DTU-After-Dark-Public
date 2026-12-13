// Style-fight guard (2026-12-13). On 2026-12-12 two painters (the top page and a child frame) restyled the
// same quiz wrappers in turn, 6000+ times in seconds, and Firefox hung. Each of our painters calls
// allowRestyle(el) first: an element restyled more than MAX_PER_WINDOW times in WINDOW_MS is judged to be in
// a fight, left as it is for the rest of the page's life, and counted. Past MAX_FIGHTING elements the whole
// dark engine stops (isStopped), observers disconnect, and the page keeps the stylesheet-only dark theme.
// It counts inside the write path, not on a timer: a loop that lives in observer callbacks never lets a timer run.
(function () {
    'use strict';
    var WINDOW_MS = 1000;
    var MAX_PER_WINDOW = 100; // a page animating style at 60 frames a second stays under
    var MAX_FIGHTING = 25;
    var seen = new WeakMap(); // restyles by a painter
    var seenReactions = new WeakMap(); // style changes an observer reacted to, whoever wrote them
    var fighting = new WeakSet();
    var fightingCount = 0;
    var stopped = false;
    var onStop = [];
    var warned = false;

    function now() {
        return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    }

    function log(kind) {
        if (warned) return;
        warned = true;
        try { console.warn('[DTU After Dark] stopped restyling: ' + kind + ' (a style loop was detected)'); } catch (e) { }
    }

    function stop() {
        if (stopped) return;
        stopped = true;
        log('too many elements fighting');
        onStop.forEach(function (fn) { try { fn(); } catch (e) { } });
    }

    function count(map, el) {
        if (stopped) return false;
        if (!el || typeof el !== 'object') return true;
        if (fighting.has(el)) return false;
        var t = now();
        var rec = map.get(el);
        if (!rec || t - rec.t0 > WINDOW_MS) {
            map.set(el, { t0: t, n: 1 });
            return true;
        }
        rec.n++;
        if (rec.n <= MAX_PER_WINDOW) return true;
        fighting.add(el);
        fightingCount++;
        log('one element restyled ' + rec.n + ' times in under ' + WINDOW_MS + ' ms');
        if (fightingCount > MAX_FIGHTING) stop();
        return false;
    }

    // Painters call this before they write an inline style.
    function allowRestyle(el) { return count(seen, el); }
    // Observers call this for each style change they are about to repaint. A loop between any two painters, also
    // one that never calls allowRestyle (red header, typebox colours, page background), shows here as one element
    // whose style keeps changing and keeps being reacted to.
    function allowReaction(el) { return count(seenReactions, el); }

    globalThis.DTUAfterDarkLoopGuard = {
        allowRestyle: allowRestyle,
        allowReaction: allowReaction,
        isStopped: function () { return stopped; },
        whenStopped: function (fn) { if (stopped) fn(); else onStop.push(fn); },
        fightingCount: function () { return fightingCount; }
    };
})();
