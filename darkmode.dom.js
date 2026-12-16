// Shared DOM helpers for every content script. Loaded right after config.js in
// every content-script group, so each module reads them once at its top
// (var markExt = globalThis.DTUAfterDarkDom.markExt) instead of keeping a copy.
(function () {
    'use strict';

    // Marks a node as the extension's own, so the dark-mode engine and the page
    // observer leave it alone.
    function markExt(el) {
        if (el && el.setAttribute) el.setAttribute('data-dtu-ext', '1');
        return el;
    }

    var IS_TOP = (function () {
        try { return window === window.top; } catch (e) { return false; }
    })();

    function isTopWindow() {
        return IS_TOP;
    }

    // null and undefined read as empty; 0 reads as "0".
    function normalizeWhitespace(value) {
        return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    }

    function el(tag, className, text) {
        var node = markExt(document.createElement(tag));
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function ensureStyles(id, css) {
        if (!id) throw new Error('DTUAfterDarkDom.ensureStyles needs a style element id');
        if (document.getElementById(id)) return;
        var style = markExt(document.createElement('style'));
        style.id = id;
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);
    }

    function makeButton(text, onClick) {
        var button = el('button', null, text);
        button.type = 'button';
        button.addEventListener('click', onClick);
        return button;
    }

    // A read-on date for a footnote. options.month is the Intl month style and
    // options.invalid is shown when value is not a date.
    function formatReadDate(value, options) {
        if (!options || !options.month || typeof options.invalid !== 'string') {
            throw new Error('DTUAfterDarkDom.formatReadDate needs { month, invalid }');
        }
        var date = new Date(value);
        if (isNaN(date.getTime())) return options.invalid;
        try {
            return date.toLocaleDateString('en-GB', { day: 'numeric', month: options.month, year: 'numeric' });
        } catch (e) {
            return typeof value === 'string' ? value.slice(0, 10) : date.toISOString().slice(0, 10);
        }
    }

    function dep(deps, name) {
        return deps && typeof deps[name] === 'function' ? deps[name] : null;
    }

    // Enumerating shadow roots means walking every element under every root, so it
    // dominates deepQueryAll: on the Learn homepage four modules asked for nav
    // elements several times per mutation batch and each call repeated the whole
    // walk. The root list is memoized instead; the matching itself still runs
    // fresh on every call, so newly added elements inside known roots are never
    // missed. The cache is dropped whenever a mutation batch adds nodes, and in
    // any case after DEEP_ROOTS_TTL_MS, because attaching a shadow root to an
    // element already in the DOM produces no mutation record of its own.
    const DEEP_ROOTS_TTL_MS = 400;
    let _deepRootsCache = new WeakMap();
    let _deepRootsGeneration = 0;

    // Matches are memoized too. Feature checks ask the same few questions
    // repeatedly -- the course-search poller alone runs every 400 ms and queries
    // the nav twice per tick -- and re-running querySelectorAll across every
    // shadow root each time is the remaining cost.
    //
    // Only non-empty results are cached, deliberately. A stale non-empty answer
    // is harmless: the element is verified to still be connected before reuse.
    // A stale *empty* answer is not, because "is my UI already there?" is exactly
    // how the insert paths guard themselves, and answering no twice would insert
    // twice. A miss for something that does not exist yet is cheap anyway.
    const DEEP_RESULTS_TTL_MS = 400;
    const DEEP_RESULTS_MAX_CACHED = 64;
    let _deepResultsCache = new WeakMap();

    function invalidateDeepRoots() {
        _deepRootsGeneration++;
    }

    function collectDeepRoots(startRoot) {
        const cached = _deepRootsCache.get(startRoot);
        const now = Date.now();
        if (cached && cached.generation === _deepRootsGeneration &&
            (now - cached.at) < DEEP_ROOTS_TTL_MS) {
            return cached.roots;
        }

        const roots = [];
        const pending = [startRoot];
        while (pending.length > 0) {
            const searchRoot = pending.pop();
            if (!searchRoot || !searchRoot.querySelectorAll) continue;
            roots.push(searchRoot);

            const walker = document.createTreeWalker(searchRoot, NodeFilter.SHOW_ELEMENT, null);
            let el = walker.nextNode();
            while (el) {
                if (el.shadowRoot) pending.push(el.shadowRoot);
                el = walker.nextNode();
            }
        }

        try {
            _deepRootsCache.set(startRoot, {
                roots: roots,
                generation: _deepRootsGeneration,
                at: now
            });
        } catch (eCache) { }
        return roots;
    }

    function cachedDeepResults(root, selector) {
        const perRoot = _deepResultsCache.get(root);
        if (!perRoot) return null;
        const entry = perRoot.get(selector);
        if (!entry) return null;
        if (entry.generation !== _deepRootsGeneration) return null;
        if ((Date.now() - entry.at) >= DEEP_RESULTS_TTL_MS) return null;
        // A cached node that has since left the document would be handed back as
        // a live match, so verify before reuse rather than trusting the clock.
        for (let i = 0; i < entry.results.length; i++) {
            const el = entry.results[i];
            if (!el || el.isConnected === false) return null;
        }
        return entry.results;
    }

    function storeDeepResults(root, selector, results) {
        if (!results.length) return;
        if (results.length > DEEP_RESULTS_MAX_CACHED) return;
        let perRoot = _deepResultsCache.get(root);
        if (!perRoot) {
            perRoot = new Map();
            try { _deepResultsCache.set(root, perRoot); } catch (eStore) { return; }
        }
        perRoot.set(selector, {
            // Callers get their own array and some mutate it, so keep a private copy.
            results: results.slice(),
            generation: _deepRootsGeneration,
            at: Date.now()
        });
    }

    // Recursively find all elements matching a selector, traversing shadow roots
    function deepQueryAll(selector, root) {
        if (!root) return [];

        const cacheRoot = root.shadowRoot || root;
        const cached = cachedDeepResults(cacheRoot, selector);
        if (cached) return cached.slice();

        const results = [];
        if (root.matches && root.matches(selector)) {
            results.push(root);
        }

        const roots = collectDeepRoots(cacheRoot);
        for (const searchRoot of roots) {
            if (!searchRoot.querySelectorAll) continue;
            searchRoot.querySelectorAll(selector).forEach(match => results.push(match));
        }

        storeDeepResults(cacheRoot, selector, results);
        return results;
    }

    // Runs a feature's placement pass when the page changes instead of on a fixed
    // interval. Mutations and composed shadow-root events are coalesced so a burst
    // of changes still costs at most one pass per frame (or microtask when frames
    // are unavailable). The pass returns true once the feature is placed or the
    // page cannot host it; the cap is the hard stop for everything else.
    function schedulePlacement(options) {
        if (!options || typeof options.run !== 'function') {
            throw new Error('DTUAfterDarkDom.schedulePlacement needs a run function');
        }
        if (typeof options.capMs !== 'number' || !isFinite(options.capMs) || options.capMs <= 0) {
            throw new Error('DTUAfterDarkDom.schedulePlacement needs a positive capMs');
        }
        if (typeof MutationObserver !== 'function') {
            throw new Error('DTUAfterDarkDom.schedulePlacement needs MutationObserver');
        }
        if (!document || typeof document.addEventListener !== 'function') {
            throw new Error('DTUAfterDarkDom.schedulePlacement needs a document');
        }
        var target = document.documentElement || document.body || document;

        var stopped = false;
        var scheduled = false;
        var frameId = 0;
        var stopTimer = null;
        var observer = null;
        var startedAt = Date.now();

        function cancelFrame(id) {
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
        }

        function scheduleFrame(callback) {
            if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
            if (typeof queueMicrotask === 'function') {
                queueMicrotask(callback);
                return 0;
            }
            Promise.resolve().then(callback);
            return 0;
        }

        function stop() {
            if (stopped) return;
            stopped = true;
            scheduled = false;
            if (frameId) {
                cancelFrame(frameId);
                frameId = 0;
            }
            if (stopTimer !== null) {
                clearTimeout(stopTimer);
                stopTimer = null;
            }
            if (observer) {
                observer.disconnect();
                observer = null;
            }
            document.removeEventListener('dtu-after-dark-shadow-attached', trigger, true);
            document.removeEventListener('visibilitychange', onVisible);
        }

        // The cap counts only while the tab is visible: frames do not run in a
        // background tab, so a page opened there would otherwise use up its cap
        // before any pass ran.
        function armCap() {
            startedAt = Date.now();
            stopTimer = setTimeout(onCap, options.capMs);
        }

        function onCap() {
            stopTimer = null;
            if (document.hidden) {
                document.addEventListener('visibilitychange', onVisible);
                return;
            }
            stop();
        }

        function onVisible() {
            if (stopped || document.hidden) return;
            document.removeEventListener('visibilitychange', onVisible);
            armCap();
            trigger();
        }

        function attempt() {
            scheduled = false;
            frameId = 0;
            if (stopped) return;
            if ((Date.now() - startedAt) >= options.capMs) {
                stop();
                return;
            }
            if (options.run() === true) stop();
        }

        function trigger() {
            if (stopped || scheduled) return;
            scheduled = true;
            frameId = scheduleFrame(attempt);
        }

        observer = new MutationObserver(trigger);
        observer.observe(target, { childList: true, subtree: true });
        document.addEventListener('dtu-after-dark-shadow-attached', trigger, true);
        armCap();
        trigger();

        return {
            trigger: trigger,
            stop: stop,
            active: function () { return !stopped; }
        };
    }

    // DTU's dates and times are Danish, and the browser's own time zone can be
    // another one (a student abroad): its local fields are then hours or a day
    // off. These read and build Danish wall-clock time instead.
    var _copenhagenFormat = null;

    // The wall clock in Denmark at ts (default now): year, month (1 to 12), day,
    // hour, minute, second, and weekday (0 is Sunday).
    function copenhagenParts(ts) {
        if (!_copenhagenFormat) {
            _copenhagenFormat = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Europe/Copenhagen', hourCycle: 'h23', year: 'numeric', month: '2-digit',
                day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
            });
        }
        var p = {};
        _copenhagenFormat.formatToParts(new Date(ts == null ? Date.now() : ts)).forEach(function (part) {
            if (part.type !== 'literal') p[part.type] = +part.value;
        });
        p.weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
        return p;
    }

    // A date in Denmark as YYYY-MM-DD (default: today).
    // Resolves with `value` once the page's HTML is parsed. A content script that runs while the page
    // still streams in reads a half-built page (kurser course table, 2026-11-19 and 2026-12-14).
    function afterParse(value) {
        if (document.readyState !== 'loading') return Promise.resolve(value);
        return new Promise(function (resolve) {
            document.addEventListener('DOMContentLoaded', function () { resolve(value); }, { once: true });
        });
    }

    function copenhagenDateIso(ts) {
        var p = copenhagenParts(ts);
        return p.year + '-' + (p.month < 10 ? '0' : '') + p.month + '-' + (p.day < 10 ? '0' : '') + p.day;
    }

    // The instant a Danish wall-clock time names (month 1 to 12; a day past the
    // month's end rolls over). A time in the hour skipped in spring counts as UTC+1.
    function copenhagenTs(year, month, day, hour, minute) {
        var wall = Date.UTC(year, month - 1, day, hour || 0, minute || 0);
        var offsets = [7200000, 3600000];
        for (var i = 0; i < offsets.length; i++) {
            var p = copenhagenParts(wall - offsets[i]);
            if (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) === wall) return wall - offsets[i];
        }
        return wall - 3600000;
    }

    // A modal dialog's Tab key handler: Tab and Shift+Tab cycle through the
    // dialog's own controls and never reach the page behind it.
    function keepTabInside(container, e) {
        if (!container || !e || e.key !== 'Tab') return;
        var focusables = Array.prototype.filter.call(
            container.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'),
            function (n) { return !n.disabled && n.tabIndex >= 0 && n.getClientRects().length > 0 && !n.closest('[inert]'); });
        var active = document.activeElement;
        if (!focusables.length) { e.preventDefault(); container.focus(); return; }
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (!container.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && (active === first || active === container)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    }

    // True in the frame that launches Atomic Search. The page around it inverts that frame
    // (ltiLaunchStyles in darkmode.dark-engine.styles.js, same selector), so dark mode here would
    // turn Learn's launch step light grey before Atomic's own page loads.
    function isAtomicSearchFrame() {
        try {
            var frame = window.frameElement;
            return !!(frame && frame.matches('iframe[src*="resourceCode=dtu-644730"]'));
        } catch (e) {
            return false;
        }
    }

    // "New" label on a feature until it is first used (Daniel, 2026-11-26; replaced the first-visit
    // popups). Any stored value under key means used: each feature lives on one site, so the site's
    // localStorage is enough. Inline !important styles: host pages paint their buttons' children.
    // onAccent: the label sits on an accent-filled button, so it turns white with accent text.
    function newLabelSeen(key) {
        try { return localStorage.getItem(key) !== null; } catch (e) { return true; }
    }

    function newLabel(key, onAccent) {
        if (newLabelSeen(key)) return null;
        var label = markExt(document.createElement('span'));
        label.className = 'dtu-new-label';
        label.setAttribute('data-dtu-new-label', key);
        label.textContent = 'New';
        var s = label.style;
        [['display', 'inline-block'], ['margin', '0 0 0 6px'], ['padding', '1px 6px'], ['border', '0'],
            ['border-radius', '4px'], ['font-family', 'inherit'], ['font-size', '11px'], ['font-weight', '700'],
            ['font-style', 'normal'], ['line-height', '1.4'], ['letter-spacing', '0'], ['text-transform', 'none'],
            ['text-decoration', 'none'], ['vertical-align', 'middle'], ['white-space', 'nowrap'],
            ['background', onAccent ? '#ffffff' : 'var(--dtu-ad-accent-deep, #990000)'],
            ['color', onAccent ? 'var(--dtu-ad-accent-deep, #990000)' : 'var(--dtu-ad-accent-deep-on, #ffffff)']
        ].forEach(function (p) { s.setProperty(p[0], p[1], 'important'); });
        return label;
    }

    // Removes every element tagged data-dtu-new-label=key (the label and any hint line beside it).
    function markNewLabelSeen(key) {
        try { localStorage.setItem(key, '1'); } catch (e) { }
        Array.prototype.forEach.call(document.querySelectorAll('[data-dtu-new-label="' + key + '"]'), function (n) { n.remove(); });
    }

    // Colour helpers, one copy for every module (the dark engine and the smart-room linker read them).
    function parseRgb(value) {
        var m = String(value || '').match(/^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)(?:\D+([\d.]+))?/i);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
    }

    function relativeLuminance(c) {
        var f = function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    }

    function contrastRatio(a, b) {
        var la = relativeLuminance(a), lb = relativeLuminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    // The first solid background at or above el (across shadow roots), or null when none is painted.
    function solidBackgroundBehind(el) {
        for (var n = el; n; n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null) {
            if (n.nodeType !== 1) continue;
            var c = parseRgb(getComputedStyle(n).backgroundColor);
            if (c && c.a >= 0.5) return c;
        }
        return null;
    }

    globalThis.DTUAfterDarkDom = {
        parseRgb: parseRgb,
        relativeLuminance: relativeLuminance,
        contrastRatio: contrastRatio,
        solidBackgroundBehind: solidBackgroundBehind,
        newLabel: newLabel,
        newLabelSeen: newLabelSeen,
        markNewLabelSeen: markNewLabelSeen,
        isAtomicSearchFrame: isAtomicSearchFrame,
        markExt: markExt,
        keepTabInside: keepTabInside,
        copenhagenParts: copenhagenParts,
        copenhagenDateIso: copenhagenDateIso,
        afterParse: afterParse,
        copenhagenTs: copenhagenTs,
        isTopWindow: isTopWindow,
        normalizeWhitespace: normalizeWhitespace,
        el: el,
        ensureStyles: ensureStyles,
        makeButton: makeButton,
        formatReadDate: formatReadDate,
        dep: dep,
        invalidateDeepRoots: invalidateDeepRoots,
        deepRootsGeneration: function () { return _deepRootsGeneration; },
        collectDeepRoots: collectDeepRoots,
        cachedDeepResults: cachedDeepResults,
        storeDeepResults: storeDeepResults,
        deepQueryAll: deepQueryAll,
        schedulePlacement: schedulePlacement
    };
})();
