// Learn remembers your place (idea pool fix 5, Daniel 2026-12-06).
// Coming back to a course Content page restores the folders that were open
// and the scroll position, per course. Only numeric ids are stored: the
// course id, the open unit ids and scroll positions. No names or titles.
(function () {
    'use strict';

    var __dom = globalThis.DTUAfterDarkDom;
    if (!__dom) throw new Error('darkmode.learn-place.js loaded before darkmode.dom.js');
    var isTopWindow = __dom.isTopWindow;
    var schedulePlacement = __dom.schedulePlacement;
    if (typeof schedulePlacement !== 'function') {
        throw new Error('darkmode.learn-place.js requires DTUAfterDarkDom.schedulePlacement');
    }
    var __deps = globalThis.DTUAfterDarkLearnPlaceDeps;
    if (!__deps) throw new Error('darkmode.learn-place.js loaded before darkmode.js set DTUAfterDarkLearnPlaceDeps');
    if (typeof __deps.storageLocalGet !== 'function' || typeof __deps.storageLocalSet !== 'function'
        || typeof __deps.isFeatureFlagEnabled !== 'function' || typeof __deps.deepQueryAll !== 'function') {
        throw new Error('DTUAfterDarkLearnPlaceDeps must provide storageLocalGet, storageLocalSet, isFeatureFlagEnabled and deepQueryAll');
    }
    if (typeof __deps.featureLearnPlaceKey !== 'string' || !__deps.featureLearnPlaceKey) {
        throw new Error('DTUAfterDarkLearnPlaceDeps.featureLearnPlaceKey is missing');
    }

    var LEARN_PLACE_KEY = 'dtuAfterDarkLearnPlaceV1';
    var MAX_PLACE_COURSES = 40;
    var MAX_PLACE_OPEN_IDS = 250;
    var SCROLL_ROLES = ['doc', 'menu', 'container', 'tree', 'top'];

    var placeStore = readLearnPlaceFromLocalStorage();
    var storeLoadStarted = false;
    var currentOrgUnitId = '';
    var visit = null;
    var placeStopped = false;
    var placementWatch = null;
    var retryTimer = null;
    var captureTimer = null;
    var persistTimer = null;
    var attachedDocs = (typeof WeakSet === 'function') ? new WeakSet() : null;
    var docListenerRecords = [];

    function isLearnPlaceEnabled() {
        return !!__deps.isFeatureFlagEnabled(__deps.featureLearnPlaceKey);
    }

    function parseLearnOrgUnitId(href) {
        var text = String(href || '');
        if (!text) return '';
        var m = text.match(/\/d2l\/le\/(?:content|lessons)\/(\d+)(?:\/|$)/i);
        if (m && m[1]) return m[1];
        var q = text.match(/[?&](?:ou|orgUnitId|courseOfferingId|offeringId)=(\d+)/i);
        return (q && q[1]) ? q[1] : '';
    }

    function parseLearnUnitIdFromHref(href) {
        var m = String(href || '').match(/\/units\/(\d+)(?:[/?#]|$)/i);
        return (m && m[1]) ? m[1] : '';
    }

    function sanitizeLearnPlaceScroll(input) {
        var out = {};
        if (!input || typeof input !== 'object') return out;
        SCROLL_ROLES.forEach(function (role) {
            var value = Number(input[role]);
            if (isFinite(value) && value >= 0 && value < 10000000) out[role] = Math.round(value);
        });
        return out;
    }

    function sanitizeLearnPlaceEntry(input) {
        if (!input || typeof input !== 'object') return null;
        var open = [];
        var seen = {};
        if (Array.isArray(input.open)) {
            input.open.forEach(function (raw) {
                var id = String(raw == null ? '' : raw).trim();
                if (!/^\d+$/.test(id) || seen[id]) return;
                seen[id] = true;
                open.push(id);
            });
        }
        var t = Number(input.t);
        return {
            open: open.slice(0, MAX_PLACE_OPEN_IDS),
            scroll: sanitizeLearnPlaceScroll(input.scroll),
            t: isFinite(t) && t > 0 ? t : 0
        };
    }

    function sanitizeLearnPlaceStore(input) {
        var out = { v: 1, courses: {} };
        if (!input || typeof input !== 'object' || !input.courses || typeof input.courses !== 'object') return out;
        Object.keys(input.courses).forEach(function (key) {
            if (!/^\d+$/.test(key)) return;
            var entry = sanitizeLearnPlaceEntry(input.courses[key]);
            if (entry) out.courses[key] = entry;
        });
        var keys = Object.keys(out.courses);
        if (keys.length > MAX_PLACE_COURSES) {
            keys.sort(function (a, b) { return (out.courses[b].t || 0) - (out.courses[a].t || 0); });
            var kept = {};
            keys.slice(0, MAX_PLACE_COURSES).forEach(function (key) { kept[key] = out.courses[key]; });
            out.courses = kept;
        }
        return out;
    }

    function getLearnCoursePlace(store, orgUnitId) {
        var clean = sanitizeLearnPlaceStore(store);
        var key = String(orgUnitId || '');
        return clean.courses[key] || null;
    }

    function withLearnCoursePlace(store, orgUnitId, entry, nowTs) {
        var key = String(orgUnitId || '');
        if (!/^\d+$/.test(key)) throw new Error('withLearnCoursePlace needs a numeric course id');
        var clean = sanitizeLearnPlaceStore(store);
        var next = sanitizeLearnPlaceEntry(entry);
        if (!next) throw new Error('withLearnCoursePlace needs a place entry object');
        next.t = isFinite(Number(nowTs)) && Number(nowTs) > 0 ? Number(nowTs) : 0;
        clean.courses[key] = next;
        return sanitizeLearnPlaceStore(clean);
    }

    // Open ids from the page, plus saved ids for folders the page does not
    // show at all, so a collapsed parent does not erase its children.
    function mergeLearnOpenIds(savedOpen, presentIds, openIds) {
        var present = {};
        (presentIds || []).forEach(function (id) { present[String(id)] = true; });
        var out = [];
        var seen = {};
        (openIds || []).forEach(function (id) {
            var key = String(id);
            if (!seen[key]) { seen[key] = true; out.push(key); }
        });
        (savedOpen || []).forEach(function (id) {
            var key = String(id);
            if (!present[key] && !seen[key]) { seen[key] = true; out.push(key); }
        });
        return out.slice(0, MAX_PLACE_OPEN_IDS);
    }

    function clampScrollValue(value) {
        var n = Number(value);
        if (!isFinite(n) || n < 0) return null;
        return Math.round(n);
    }

    function readScrollTopOf(el) {
        if (!el) return null;
        return clampScrollValue(el.scrollTop);
    }

    function readLearnScrollPositions(doc, win) {
        var out = {};
        if (doc) {
            var scrolling = doc.scrollingElement || doc.documentElement || null;
            var docTop = readScrollTopOf(scrolling);
            if (docTop !== null) out.doc = docTop;
            [['menu', '.navigation-menu'], ['container', '.navigation-container'], ['tree', '.navigation-tree']].forEach(function (pair) {
                var el = null;
                try { el = doc.querySelector ? doc.querySelector(pair[1]) : null; } catch (eScroll) { el = null; }
                var top = readScrollTopOf(el);
                if (top !== null) out[pair[0]] = top;
            });
        }
        if (win) {
            var winTop = clampScrollValue(typeof win.scrollY === 'number' ? win.scrollY : win.pageYOffset);
            if (winTop !== null) out.top = winTop;
        }
        return out;
    }

    function applyLearnScrollPositions(positions, doc, win) {
        var saved = sanitizeLearnPlaceScroll(positions);
        if (!doc && !win) return;
        if (doc) {
            var scrolling = doc.scrollingElement || doc.documentElement || null;
            if (scrolling && typeof saved.doc === 'number') {
                try { scrolling.scrollTop = saved.doc; } catch (eApplyDoc) { }
            }
            [['menu', '.navigation-menu'], ['container', '.navigation-container'], ['tree', '.navigation-tree']].forEach(function (pair) {
                if (typeof saved[pair[0]] !== 'number') return;
                var el = null;
                try { el = doc.querySelector ? doc.querySelector(pair[1]) : null; } catch (eApplySel) { el = null; }
                if (!el) return;
                try { el.scrollTop = saved[pair[0]]; } catch (eApplyEl) { }
            });
        }
        if (win && typeof saved.top === 'number') {
            try {
                if (typeof win.scrollTo === 'function') win.scrollTo(0, saved.top);
                else if (doc && (doc.scrollingElement || doc.documentElement)) {
                    (doc.scrollingElement || doc.documentElement).scrollTop = saved.top;
                }
            } catch (eApplyTop) { }
        }
    }

    function attrOf(el, name) {
        if (!el || typeof el.getAttribute !== 'function') return null;
        try { return el.getAttribute(name); } catch (eAttr) { return null; }
    }

    // D2L draws the toggle as a d2l-button-icon in the item's expand-collapse
    // slot; its real button (with aria-expanded) sits in that icon's own shadow
    // root (seen live 2026-12-11, smart-curriculum 3.35.57).
    function findModernToggleButton(item) {
        if (!item || !item.shadowRoot || typeof item.shadowRoot.querySelector !== 'function') return null;
        try {
            var direct = item.shadowRoot.querySelector('button[aria-expanded]');
            if (direct) return direct;
            var icon = item.shadowRoot.querySelector('.d2l-list-expand-collapse d2l-button-icon');
            return (icon && icon.shadowRoot && icon.shadowRoot.querySelector('button[aria-expanded]')) || null;
        } catch (eToggle) { return null; }
    }

    function modernExpandedState(item, toggle) {
        if (item && typeof item.expanded === 'boolean') return item.expanded;
        var value = attrOf(item, 'expanded');
        if (value !== null) return value !== 'false';
        var aria = attrOf(toggle, 'aria-expanded');
        if (aria === 'true') return true;
        if (aria === 'false') return false;
        return null;
    }

    function readModernFolders(items) {
        var out = [];
        (items || []).forEach(function (item) {
            if (!item) return;
            var href = attrOf(item, 'action-href') || attrOf(item, 'href') || '';
            var id = parseLearnUnitIdFromHref(href);
            if (!id) return;
            var toggle = findModernToggleButton(item);
            var expandable = attrOf(item, 'expandable') !== null || item.expandable === true || !!toggle;
            if (!expandable) return;
            out.push({
                id: id,
                expanded: modernExpandedState(item, toggle),
                kind: 'modern',
                el: item,
                toggle: toggle
            });
        });
        return out;
    }

    function readLegacyFolders(doc) {
        var out = [];
        if (!doc || typeof doc.querySelector !== 'function') return out;
        var tree = null;
        try { tree = doc.querySelector('.navigation-tree'); } catch (eTree) { tree = null; }
        if (!tree || typeof tree.querySelectorAll !== 'function') return out;
        var items = [];
        try { items = Array.prototype.slice.call(tree.querySelectorAll('.navigation-item[data-objectid]')); } catch (eItems) { items = []; }
        items.forEach(function (item) {
            var id = String(attrOf(item, 'data-objectid') || '').trim();
            if (!/^\d+$/.test(id) || !item || typeof item.querySelector !== 'function') return;
            var box = null;
            try {
                box = item.querySelector('.unit-box[aria-expanded], .lesson-box[aria-expanded], [role="treeitem"][aria-expanded]');
            } catch (eBox) { box = null; }
            if (!box) return;
            var aria = attrOf(box, 'aria-expanded');
            var expanded = aria === 'true' ? true : (aria === 'false' ? false : null);
            out.push({ id: id, expanded: expanded, kind: 'legacy', el: item, box: box });
        });
        return out;
    }

    function topLocationHref() {
        try {
            if (typeof location !== 'undefined' && location && location.href) return String(location.href);
        } catch (eLoc) { }
        try {
            if (typeof window !== 'undefined' && window.location && window.location.href) return String(window.location.href);
        } catch (eLoc2) { }
        return '';
    }

    function readLearnPlaceFromLocalStorage() {
        try {
            var raw = localStorage.getItem(LEARN_PLACE_KEY);
            if (!raw) return { v: 1, courses: {} };
            return sanitizeLearnPlaceStore(JSON.parse(raw));
        } catch (eReadLocal) {
            return { v: 1, courses: {} };
        }
    }

    function writeLearnPlaceToLocalStorage() {
        try { localStorage.setItem(LEARN_PLACE_KEY, JSON.stringify(placeStore)); } catch (eWriteLocal) { }
    }

    function persistLearnPlaceNow() {
        placeStore = sanitizeLearnPlaceStore(placeStore);
        writeLearnPlaceToLocalStorage();
        __deps.storageLocalSet({ [LEARN_PLACE_KEY]: placeStore });
    }

    function schedulePersistLearnPlace() {
        writeLearnPlaceToLocalStorage();
        if (persistTimer) clearTimeout(persistTimer);
        persistTimer = setTimeout(function () {
            persistTimer = null;
            try { __deps.storageLocalSet({ [LEARN_PLACE_KEY]: sanitizeLearnPlaceStore(placeStore) }); } catch (ePersist) { }
        }, 400);
    }

    function loadLearnPlaceStore() {
        if (storeLoadStarted) return;
        storeLoadStarted = true;
        __deps.storageLocalGet({ [LEARN_PLACE_KEY]: placeStore }, function (result) {
            if (result && result[LEARN_PLACE_KEY]) {
                placeStore = sanitizeLearnPlaceStore(result[LEARN_PLACE_KEY]);
                writeLearnPlaceToLocalStorage();
            }
            if (visit && !visit.restored) attemptLearnPlaceRestorePass();
        });
    }

    function getCandidateDocs() {
        var out = [];
        var seen = (typeof WeakSet === 'function') ? new WeakSet() : null;
        function addDoc(doc) {
            if (!doc || !doc.querySelectorAll) return;
            if (seen) {
                if (seen.has(doc)) return;
                seen.add(doc);
            } else if (out.indexOf(doc) !== -1) return;
            out.push(doc);
        }
        addDoc(typeof document !== 'undefined' ? document : null);
        var queue = out.slice();
        var depth = 0;
        while (queue.length && depth < 2) {
            var next = [];
            queue.forEach(function (doc) {
                var frames = [];
                try { frames = Array.prototype.slice.call(doc.querySelectorAll('iframe')); } catch (eFrames) { frames = []; }
                frames.forEach(function (frame) {
                    var frameDoc = null;
                    try { frameDoc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document) || null; } catch (eFrameDoc) { frameDoc = null; }
                    if (!frameDoc) return;
                    try {
                        if (frameDoc.location && frameDoc.location.hostname && frameDoc.location.hostname !== location.hostname) return;
                    } catch (eFrameHost) { return; }
                    var before = out.length;
                    addDoc(frameDoc);
                    if (out.length > before) next.push(frameDoc);
                });
            });
            queue = next;
            depth++;
        }
        return out;
    }

    function getModernTocItems(doc) {
        if (!doc) return [];
        var hosts = [];
        try { hosts = __deps.deepQueryAll('d2l-lessons-toc', doc); } catch (eToc) { hosts = []; }
        for (var i = 0; i < (hosts || []).length; i++) {
            var host = hosts[i];
            if (!host || !host.shadowRoot) continue;
            var items = [];
            try { items = __deps.deepQueryAll('d2l-list-item-nav', host.shadowRoot); } catch (eTocItems) { items = []; }
            if (items && items.length) return items;
        }
        return [];
    }

    function getWorkingDoc() {
        var best = null;
        var bestScore = -1;
        getCandidateDocs().forEach(function (doc) {
            var score = 0;
            if (getModernTocItems(doc).length) score += 120;
            try {
                if (doc.querySelector && doc.querySelector('.navigation-tree .navigation-item[data-objectid]')) score += 110;
            } catch (eScoreTree) { }
            var href = '';
            try { href = String((doc.location && doc.location.href) || ''); } catch (eScoreHref) { href = ''; }
            if (/\/d2l\/ui\/apps\/smart-curriculum\//i.test(href)) score += 40;
            if (/\/d2l\/le\/(?:content|lessons)\//i.test(href)) score += 25;
            if (score > bestScore) { bestScore = score; best = doc; }
        });
        return bestScore > 0 ? best : null;
    }

    function readFoldersInDoc(doc) {
        var modernItems = getModernTocItems(doc);
        if (modernItems.length) {
            var modern = readModernFolders(modernItems);
            if (modern.length) return modern;
        }
        return readLegacyFolders(doc);
    }

    function detectLearnOrgUnitId() {
        var topHref = topLocationHref();
        var topId = parseLearnOrgUnitId(topHref);
        if (topId) return topId;
        // The Content tree can sit in a same-origin frame whose address is
        // the smart-curriculum app; only then is the slower scan worth it.
        if (!/\/d2l\/le\/(?:content|lessons)\/|smart-curriculum/i.test(topHref)) return '';
        var hrefs = [topHref];
        var working = getWorkingDoc();
        try { if (working && working.location && working.location.href) hrefs.push(String(working.location.href)); } catch (eDetectHref) { }
        for (var i = 0; i < hrefs.length; i++) {
            var id = parseLearnOrgUnitId(hrefs[i]);
            if (id) return id;
        }
        if (working) {
            var folders = readFoldersInDoc(working);
            for (var j = 0; j < folders.length; j++) {
                var href = attrOf(folders[j].el, 'action-href') || attrOf(folders[j].el, 'href') || '';
                var fromItem = parseLearnOrgUnitId(href);
                if (fromItem) return fromItem;
            }
        }
        return '';
    }

    function expandModernFolder(folder) {
        var item = folder.el;
        var toggle = folder.toggle || findModernToggleButton(item);
        if (toggle && typeof toggle.click === 'function') {
            toggle.click();
            return true;
        }
        if (toggle && typeof toggle.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
            toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
        }
        if (item && 'expanded' in item) {
            try {
                item.expanded = true;
                return item.expanded === true;
            } catch (eSetExpanded) { return false; }
        }
        return false;
    }

    function expandLegacyFolder(folder) {
        var box = folder.box;
        if (!box) return false;
        var target = null;
        try { target = box.querySelector ? box.querySelector('.module-triangle') : null; } catch (eTriangle) { target = null; }
        target = target || box;
        if (typeof target.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
            var view = null;
            try { view = (box.ownerDocument && box.ownerDocument.defaultView) || (typeof window !== 'undefined' ? window : null); } catch (eView) { view = null; }
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: view }));
            return true;
        }
        if (typeof target.click === 'function') {
            target.click();
            return true;
        }
        return false;
    }

    function expandLearnFolder(folder) {
        if (!folder) return false;
        return folder.kind === 'legacy' ? expandLegacyFolder(folder) : expandModernFolder(folder);
    }

    function resetLearnVisit(orgUnitId) {
        var saved = getLearnCoursePlace(placeStore, orgUnitId);
        visit = {
            orgUnitId: orgUnitId,
            savedOpen: saved && saved.open ? saved.open.slice() : [],
            savedScroll: saved && saved.scroll ? Object.assign({}, saved.scroll) : {},
            restoreStarted: false,
            restored: false,
            captureEnabled: false,
            failedOpen: {}
        };
    }

    function finishLearnPlaceRestore(doc) {
        if (!visit || visit.restored) return;
        applyLearnScrollPositions(visit.savedScroll, doc, typeof window !== 'undefined' ? window : null);
        visit.restored = true;
        visit.captureEnabled = true;
    }

    function learnFolderSignature(folders) {
        return (folders || []).map(function (folder) { return folder.id; }).join(',');
    }

    function attemptLearnPlaceRestorePass() {
        if (placeStopped || !visit) return true;
        if (!isLearnPlaceEnabled()) return true;
        var doc = getWorkingDoc();
        if (!doc) return false;
        var folders = readFoldersInDoc(doc);
        if (!folders.length) return false;
        visit.lastFolderSignature = learnFolderSignature(folders);
        if (!visit.restoreStarted) {
            visit.restoreStarted = true;
            visit.pendingOpen = {};
            visit.savedOpen.forEach(function (id) { visit.pendingOpen[String(id)] = true; });
        }
        var clickedAny = false;
        folders.forEach(function (folder) {
            if (folder.expanded === true) {
                delete visit.pendingOpen[folder.id];
                delete visit.failedOpen[folder.id];
                return;
            }
            if (folder.expanded !== false || !visit.pendingOpen[folder.id]) return;
            if (expandLearnFolder(folder)) {
                clickedAny = true;
            } else {
                visit.failedOpen[folder.id] = true;
            }
        });
        if (clickedAny) {
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(function () {
                retryTimer = null;
                if (attemptLearnPlaceRestorePass() === true && placementWatch && typeof placementWatch.stop === 'function') {
                    placementWatch.stop();
                    placementWatch = null;
                }
            }, 300);
            return false;
        }
        var wasRestored = visit.restored;
        finishLearnPlaceRestore(doc);
        if (!wasRestored) scheduleLearnPlaceCapture(60);
        return true;
    }

    function armLearnPlacePlacement() {
        if (placementWatch && typeof placementWatch.active === 'function' && placementWatch.active()) return;
        placementWatch = schedulePlacement({
            capMs: 30000,
            run: function () { return attemptLearnPlaceRestorePass(); }
        });
    }

    function captureLearnPlaceNow(skipFlagCheck) {
        if (placeStopped || !visit || !visit.captureEnabled || !currentOrgUnitId) return;
        if (!skipFlagCheck && !isLearnPlaceEnabled()) return;
        var doc = getWorkingDoc();
        if (!doc) return;
        var folders = readFoldersInDoc(doc);
        if (!folders.length) return;
        var presentIds = [];
        var openIds = [];
        folders.forEach(function (folder) {
            presentIds.push(folder.id);
            if (folder.expanded === true) {
                openIds.push(folder.id);
                delete visit.failedOpen[folder.id];
            }
        });
        // A saved folder we could not expand stays saved, like a folder the
        // page does not show: do not count it as present and closed.
        var effectivePresent = presentIds.filter(function (id) { return !visit.failedOpen[id]; });
        var retainedSaved = visit.savedOpen.filter(function (id) { return !!visit.failedOpen[id]; });
        var mergedOpen = mergeLearnOpenIds(visit.savedOpen, effectivePresent, openIds);
        retainedSaved.forEach(function (id) {
            if (mergedOpen.indexOf(id) === -1 && mergedOpen.length < MAX_PLACE_OPEN_IDS) mergedOpen.push(id);
        });
        var scroll = readLearnScrollPositions(doc, typeof window !== 'undefined' ? window : null);
        var entry = { open: mergedOpen, scroll: scroll, t: Date.now() };
        var existing = getLearnCoursePlace(placeStore, currentOrgUnitId);
        var sameOpen = existing && JSON.stringify(existing.open || []) === JSON.stringify(mergedOpen);
        var sameScroll = existing && JSON.stringify(sanitizeLearnPlaceScroll(existing.scroll)) === JSON.stringify(sanitizeLearnPlaceScroll(scroll));
        visit.savedOpen = mergedOpen.slice();
        visit.savedScroll = Object.assign({}, scroll);
        if (sameOpen && sameScroll) return;
        placeStore = withLearnCoursePlace(placeStore, currentOrgUnitId, entry, entry.t);
        schedulePersistLearnPlace();
    }

    function scheduleLearnPlaceCapture(delayMs) {
        if (captureTimer) clearTimeout(captureTimer);
        captureTimer = setTimeout(function () {
            captureTimer = null;
            captureLearnPlaceNow();
        }, typeof delayMs === 'number' ? delayMs : 250);
    }

    function onLearnPlaceDocEvent() {
        if (!visit || !visit.captureEnabled) return;
        scheduleLearnPlaceCapture(350);
    }

    function onLearnPlaceScroll() {
        if (!visit || !visit.captureEnabled) return;
        scheduleLearnPlaceCapture(250);
    }

    function attachLearnPlaceDocListeners(doc) {
        if (!doc || typeof doc.addEventListener !== 'function') return;
        if (attachedDocs) {
            if (attachedDocs.has(doc)) return;
            attachedDocs.add(doc);
        }
        try { doc.addEventListener('click', onLearnPlaceDocEvent, true); } catch (eAddClick) { return; }
        try { doc.addEventListener('scroll', onLearnPlaceScroll, true); } catch (eAddScroll) { }
        docListenerRecords.push({ doc: doc });
    }

    function detachLearnPlaceDocListeners() {
        docListenerRecords.forEach(function (record) {
            try { record.doc.removeEventListener('click', onLearnPlaceDocEvent, true); } catch (eRemoveClick) { }
            try { record.doc.removeEventListener('scroll', onLearnPlaceScroll, true); } catch (eRemoveScroll) { }
        });
        docListenerRecords = [];
        attachedDocs = (typeof WeakSet === 'function') ? new WeakSet() : null;
    }

    function stopLearnPlace() {
        if (visit && visit.captureEnabled) captureLearnPlaceNow(true);
        placeStopped = true;
        if (visit) visit.captureEnabled = false;
        if (placementWatch && typeof placementWatch.stop === 'function') placementWatch.stop();
        placementWatch = null;
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        if (captureTimer) { clearTimeout(captureTimer); captureTimer = null; }
        if (persistTimer) {
            clearTimeout(persistTimer);
            persistTimer = null;
            persistLearnPlaceNow();
        }
        detachLearnPlaceDocListeners();
    }

    function runLearnPlaceChecks() {
        if (!isTopWindow()) return;
        if (typeof location === 'undefined' || !location || location.hostname !== 'learn.inside.dtu.dk') return;
        if (!isLearnPlaceEnabled()) {
            stopLearnPlace();
            return;
        }
        placeStopped = false;
        loadLearnPlaceStore();
        var orgUnitId = detectLearnOrgUnitId();
        if (!orgUnitId) {
            if (currentOrgUnitId && visit && visit.captureEnabled) captureLearnPlaceNow();
            return;
        }
        if (orgUnitId !== currentOrgUnitId) {
            if (currentOrgUnitId && visit && visit.captureEnabled) captureLearnPlaceNow();
            currentOrgUnitId = orgUnitId;
            resetLearnVisit(orgUnitId);
        }
        if (!visit) resetLearnVisit(orgUnitId);
        getCandidateDocs().forEach(attachLearnPlaceDocListeners);
        if (!visit.restored) {
            armLearnPlacePlacement();
            return;
        }
        // A saved folder can appear after the first settle (a slow tree, or a
        // parent D2L opened late). Retry only when the folder set changed, so
        // mutation passes on a settled page stay cheap. Scroll is not applied
        // again: finishLearnPlaceRestore runs once per visit.
        if (visit.pendingOpen && Object.keys(visit.pendingOpen).length) {
            var doc = getWorkingDoc();
            if (doc) {
                var folders = readFoldersInDoc(doc);
                var signature = learnFolderSignature(folders);
                if (folders.length && signature !== visit.lastFolderSignature) {
                    visit.lastFolderSignature = signature;
                    armLearnPlacePlacement();
                }
            }
        }
    }

    function startLearnPlace() {
        if (!isTopWindow()) return;
        if (typeof location === 'undefined' || !location || location.hostname !== 'learn.inside.dtu.dk') return;
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('popstate', function () { runLearnPlaceChecks(); });
            window.addEventListener('pagehide', function () {
                captureLearnPlaceNow();
                if (persistTimer) {
                    clearTimeout(persistTimer);
                    persistTimer = null;
                    persistLearnPlaceNow();
                }
            });
        }
        if (typeof document !== 'undefined' && document && document.readyState === 'loading'
            && typeof document.addEventListener === 'function') {
            document.addEventListener('DOMContentLoaded', function () { runLearnPlaceChecks(); }, { once: true });
        } else {
            runLearnPlaceChecks();
        }
    }

    globalThis.DTUAfterDarkLearnPlace = {
        runLearnPlaceChecks: runLearnPlaceChecks,
        stopLearnPlace: stopLearnPlace,
        captureLearnPlaceNow: captureLearnPlaceNow
    };

    if (typeof document !== 'undefined' && document && typeof location !== 'undefined' && location
        && location.hostname === 'learn.inside.dtu.dk') {
        startLearnPlace();
    }
})();
