(function () {
    'use strict';
    var markExt = globalThis.DTUAfterDarkDom.markExt;
    var isTopWindow = globalThis.DTUAfterDarkDom.isTopWindow;
    var normalizeWhitespace = globalThis.DTUAfterDarkDom.normalizeWhitespace;
    var schedulePlacement = globalThis.DTUAfterDarkDom.schedulePlacement;
    if (typeof schedulePlacement !== 'function') {
        throw new Error('darkmode.learn-nav.js requires DTUAfterDarkDom.schedulePlacement');
    }

    function getDeps() {
        try { return globalThis.DTUAfterDarkLearnNavDeps || null; } catch (e0) { return null; }
    }


    function isFeatureFlagEnabled(key) {
        var deps = getDeps();
        return !!(deps && typeof deps.isFeatureFlagEnabled === 'function' && deps.isFeatureFlagEnabled(key));
    }



    function deepQueryAll(selector, root) {
        var deps = getDeps();
        if (deps && typeof deps.deepQueryAll === 'function') {
            return deps.deepQueryAll(selector, root);
        }
        if (!selector) return [];
        try {
            return Array.prototype.slice.call((root || document).querySelectorAll(selector));
        } catch (e0) {
            return [];
        }
    }

    function queryFirstDeep(selector, root) {
        var hits = deepQueryAll(selector, root);
        return hits && hits.length ? hits[0] : null;
    }

    // The extension's own DTU Learn nav items, in the order they must appear
    // after the anchor item. Each module used to assert its own rule -- Settings
    // wanted to sit right after Atomic Search, Library wanted to sit right after
    // Settings -- so on a page where the anchor appears late, every feature pass
    // moved one of them and the two visibly traded places until the passes
    // stopped. Ranking them here makes the resting order the only stable one.
    const AFTER_DARK_NAV_ORDER = ['dtu-settings-nav-item', 'dtu-library-nav-item', 'dtu-bus-nav-item'];

    function afterDarkNavRank(el) {
        if (!el || !el.classList) return -1;
        for (var i = 0; i < AFTER_DARK_NAV_ORDER.length; i++) {
            if (el.classList.contains(AFTER_DARK_NAV_ORDER[i])) return i;
        }
        return -1;
    }

    // Returns the node navItem should be inserted before to sit directly after
    // anchorItem, behind any of our items that outrank it.
    function afterDarkNavInsertRef(mainWrapper, anchorItem, navItem) {
        var rank = afterDarkNavRank(navItem);
        var ref = anchorItem ? anchorItem.nextSibling : (mainWrapper ? mainWrapper.firstChild : null);
        while (ref) {
            if (ref === navItem) {
                ref = ref.nextSibling;
                continue;
            }
            var otherRank = afterDarkNavRank(ref);
            if (otherRank >= 0 && otherRank < rank) {
                ref = ref.nextSibling;
                continue;
            }
            break;
        }
        return ref;
    }

    function placeAfterDarkNavItemAt(mainWrapper, anchorItem, navItem) {
        if (!mainWrapper || !navItem) return;
        var ref = afterDarkNavInsertRef(mainWrapper, anchorItem, navItem);
        // Re-inserting a node that is already in place still counts as a mutation,
        // which would wake the observer and schedule the next pass. Leave it alone.
        if (navItem.parentNode === mainWrapper && navItem.nextSibling === ref) return;
        try { mainWrapper.insertBefore(navItem, ref); } catch (ePlace) { }
    }

    // Same ordering, for the no-anchor case: our items form a block ending just
    // before beforeItem (D2L's overflow "more" entry), or at the end of the nav.
    // The old fallback inserted straight before that item every pass, so whichever
    // of our two ran last ended up in front -- the visible swapping on course and
    // lessons pages, where no Atomic Search anchor exists.
    function placeAfterDarkNavItemBefore(mainWrapper, beforeItem, navItem) {
        if (!mainWrapper || !navItem) return;
        var rank = afterDarkNavRank(navItem);
        var ref = (beforeItem && beforeItem.parentNode === mainWrapper) ? beforeItem : null;
        var probe = ref ? ref.previousSibling : mainWrapper.lastChild;
        while (probe) {
            if (probe === navItem) {
                probe = probe.previousSibling;
                continue;
            }
            if (afterDarkNavRank(probe) > rank) {
                ref = probe;
                probe = probe.previousSibling;
                continue;
            }
            break;
        }
        if (navItem.parentNode === mainWrapper && navItem.nextSibling === ref) return;
        try { mainWrapper.insertBefore(navItem, ref); } catch (ePlaceBefore) { }
    }

    function findLearnMainNavWrappers() {
        var wrappers = [];
        var seen = new WeakSet();

        function addWrapper(wrapper) {
            if (!wrapper || seen.has(wrapper)) return;
            seen.add(wrapper);
            wrappers.push(wrapper);
        }

        try {
            deepQueryAll('d2l-labs-navigation-main-footer', document).forEach(function (footer) {
                if (!footer) return;
                try {
                    if (footer.shadowRoot) {
                        footer.shadowRoot.querySelectorAll('.d2l-navigation-s-main-wrapper').forEach(addWrapper);
                    }
                } catch (e0) { }
            });
        } catch (e1) { }

        try {
            deepQueryAll('.d2l-navigation-s-main-wrapper', document).forEach(addWrapper);
        } catch (e2) { }

        wrappers.sort(function (a, b) {
            function score(wrapper) {
                var text = normalizeWhitespace(wrapper ? wrapper.textContent : '').toLowerCase();
                var value = 0;
                if (text.indexOf('atomic search') >= 0) value += 4;
                if (text.indexOf('student resources') >= 0) value += 2;
                if (text.indexOf('more') >= 0) value += 1;
                return value;
            }
            return score(b) - score(a);
        });
        return wrappers;
    }

    function getMainNavWrapper() {
        var wrappers = findLearnMainNavWrappers();
        return wrappers.length ? wrappers[0] : null;
    }

    function showSettingsModal() {
        var deps = getDeps();
        if (deps && typeof deps.showSettingsModal === 'function') deps.showSettingsModal();
    }

    function hideSettingsModal() {
        var deps = getDeps();
        if (deps && typeof deps.hideSettingsModal === 'function') deps.hideSettingsModal();
    }

    function getLearnNavLinksFeatureKey() {
        var deps = getDeps();
        return deps && deps.featureLearnNavResourceLinksKey;
    }

    function getLibraryUiApi() {
        try { return globalThis.DTUAfterDarkLibraryUi || null; } catch (e0) { return null; }
    }

    function isLibraryEnabled() {
        var deps = getDeps();
        if (!deps || typeof deps.isLibraryEnabled !== 'function') return true;
        return !!deps.isLibraryEnabled();
    }

    function createStableNavChevron() {
        var chevron = document.createElement('span');
        chevron.className = 'dtu-afterdark-nav-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.style.cssText = [
            'display:inline-block',
            'width:7px',
            'height:7px',
            'box-sizing:border-box',
            'border-right:2px solid currentColor',
            'border-bottom:2px solid currentColor',
            'transform:rotate(45deg) translateY(-2px)',
            'transform-origin:center',
            'margin-left:2px',
            'opacity:.88',
            'flex:0 0 auto',
            'pointer-events:none'
        ].join(';') + ';';
        markExt(chevron);
        return chevron;
    }

    function insertDTULearnNavResourceLinks() {
        if (!isTopWindow()) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (!isFeatureFlagEnabled(getLearnNavLinksFeatureKey())) return;

        function textOf(el) {
            return normalizeWhitespace(el ? el.textContent : '');
        }

        function getNavDropdownTargets(titleRegex) {
            var targets = [];
            var dropdowns = deepQueryAll('.d2l-navigation-s-item d2l-dropdown', document);
            for (var i = 0; i < dropdowns.length; i++) {
                var dd = dropdowns[i];
                var titleEl = dd.querySelector('.d2l-navigation-s-group-text');
                var title = textOf(titleEl) || textOf(dd.querySelector('button'));
                if (!title || !titleRegex.test(title)) continue;

                var menu = dd.querySelector('d2l-dropdown-menu d2l-menu') || dd.querySelector('d2l-menu');
                targets.push({ dropdown: dd, menu: menu });

                if (!menu) {
                    var opener = dd.querySelector('button.d2l-dropdown-opener, button[aria-haspopup="true"]');
                    if (opener && opener.getAttribute('data-dtu-afterdark-menu-hook') !== '1') {
                        opener.setAttribute('data-dtu-afterdark-menu-hook', '1');
                        opener.addEventListener('click', function () {
                            setTimeout(function () { try { insertDTULearnNavResourceLinks(); } catch (e) { } }, 50);
                        });
                    }
                }
            }
            return targets;
        }

        function ensureExternalMenuItem(menu, spec) {
            if (!menu) return false;
            if (menu.querySelector('[data-dtu-afterdark-nav-link="' + spec.id + '"]')) return false;

            var item = document.createElement('d2l-menu-item');
            item.setAttribute('text', spec.text);
            item.setAttribute('role', 'menuitem');
            item.setAttribute('tabindex', '-1');
            item.setAttribute('aria-label', spec.text);
            item.setAttribute('data-dtu-afterdark-nav-link', spec.id);
            markExt(item);

            // d2l-menu-item fires d2l-menu-item-select once for click, Enter and Space.
            item.addEventListener('d2l-menu-item-select', function () {
                try { window.open(spec.url, '_blank', 'noopener,noreferrer'); } catch (e) { }
            });

            // spec.first: the item leads the menu (Course description in My Course), and D2L's first/last
            // markers move with it.
            if (spec.first && menu.firstElementChild) {
                var oldFirst = menu.firstElementChild;
                menu.insertBefore(item, oldFirst);
                try { oldFirst.removeAttribute('first'); item.setAttribute('first', 'true'); } catch (eFirst) { }
                return true;
            }

            var insertBefore = menu.querySelector('d2l-menu-item[last], d2l-menu-item-link[last]') || null;
            if (insertBefore && insertBefore.parentNode === menu) {
                menu.insertBefore(item, insertBefore);
            } else {
                menu.appendChild(item);
            }
            return true;
        }

        function reorderStudentResourcesMenu(menu) {
            if (!menu) return;

            var label = '';
            try { label = String(menu.getAttribute('label') || '').trim(); } catch (e) { }
            if (label && !/^Student Resources$/i.test(label)) return;

            var items = Array.prototype.slice.call(menu.querySelectorAll('d2l-menu-item, d2l-menu-item-link'));
            if (!items.length) return;

            function norm(s) {
                return normalizeWhitespace(String(s || '')).toLowerCase();
            }

            function itemText(it) {
                return norm(it.getAttribute && it.getAttribute('text')) || norm(it.textContent);
            }

            var preferred = [
                'campusnet',
                'final grades',
                'panopto',
                'student email',
                'course evaluation'
            ];

            var chosen = [];
            var used = new Set();

            for (var p = 0; p < preferred.length; p++) {
                var want = preferred[p];
                for (var i = 0; i < items.length; i++) {
                    var it = items[i];
                    if (!it || used.has(it)) continue;
                    if (itemText(it) === want) {
                        chosen.push(it);
                        used.add(it);
                        break;
                    }
                }
            }

            var rest = [];
            for (var j = 0; j < items.length; j++) {
                var it2 = items[j];
                if (!it2 || used.has(it2)) continue;
                rest.push(it2);
            }

            if (!chosen.length) return;

            // This runs on every observer tick. Rebuilding an already-ordered menu
            // removed and re-added every item about 45 times per 10 idle seconds.
            var rebuiltOrder = chosen.concat(rest);
            var alreadyOrdered = rebuiltOrder.length === items.length && rebuiltOrder.every(function (it6, idx) { return items[idx] === it6; });
            if (alreadyOrdered) return;

            if (!menu._dtuAfterDarkNativeOrder) {
                menu._dtuAfterDarkNativeOrder = items.filter(function (it7) {
                    return !(it7.hasAttribute && it7.hasAttribute('data-dtu-afterdark-nav-link'));
                });
            }

            var seps = Array.prototype.slice.call(menu.querySelectorAll('d2l-menu-item-separator'));
            seps.forEach(function (s) { try { s.remove(); } catch (e) { } });
            items.forEach(function (it3) { try { it3.remove(); } catch (e) { } });

            var rebuilt = chosen.concat(rest);
            rebuilt.forEach(function (it4) { try { menu.appendChild(it4); } catch (e) { } });
            seps.forEach(function (s2) { try { menu.appendChild(s2); } catch (e) { } });

            try {
                rebuilt.forEach(function (it5) { it5.removeAttribute('first'); it5.removeAttribute('last'); });
                if (rebuilt[0]) rebuilt[0].setAttribute('first', 'true');
                if (rebuilt[rebuilt.length - 1]) rebuilt[rebuilt.length - 1].setAttribute('last', 'true');
            } catch (e2) { }
        }

        var panopto = { id: 'panopto', text: 'Panopto', url: 'https://panopto.dtu.dk/Panopto/Pages/Home.aspx' };
        var campusnet = { id: 'campusnet', text: 'CampusNet', url: 'https://campusnet.dtu.dk/cnnet/' };

        // "Course description" leads the My Course menu on a course page (Daniel, 2026-12-05): kurser.dtu.dk/course/<code>,
        // the code read from the bar title. Rooms without a DTU course code get no item.
        var introHost = globalThis.DTUAfterDarkParticipantIntelHost;
        var barTitle = queryFirstDeep('.d2l-navigation-s-title', document);
        var courseCode = introHost && barTitle ? introHost.findIntelCourseCode(barTitle.textContent) : '';
        if (courseCode) {
            getNavDropdownTargets(/^My Course$/i).forEach(function (t) {
                ensureExternalMenuItem(t.menu, { id: 'course-description', text: 'Course description', url: 'https://kurser.dtu.dk/course/' + encodeURIComponent(courseCode), first: true });
            });
        }

        getNavDropdownTargets(/^Student Resources$/i).forEach(function (t) {
            ensureExternalMenuItem(t.menu, panopto);
            ensureExternalMenuItem(t.menu, campusnet);
            reorderStudentResourcesMenu(t.menu);
        });
    }

    function removeDTULearnNavResourceLinks() {
        if (!isTopWindow()) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        var added = deepQueryAll('[data-dtu-afterdark-nav-link]', document);
        if (!added.length) return;
        var menus = [];
        added.forEach(function (el) {
            var menu = el.parentNode;
            if (menu && menus.indexOf(menu) === -1) menus.push(menu);
            try { el.remove(); } catch (e) { }
        });
        // Put D2L's own items back in the order they had before we reordered them.
        menus.forEach(function (menu) {
            var native = menu && menu._dtuAfterDarkNativeOrder;
            if (!native || !native.length) return;
            try {
                native.forEach(function (it) { if (it.parentNode === menu) menu.appendChild(it); });
                native.forEach(function (it) { it.removeAttribute('first'); it.removeAttribute('last'); });
                var present = native.filter(function (it) { return it.parentNode === menu; });
                if (present[0]) present[0].setAttribute('first', 'true');
                if (present.length) present[present.length - 1].setAttribute('last', 'true');
            } catch (eRestore) { }
            menu._dtuAfterDarkNativeOrder = null;
        });
    }

    function isNavItemHidden(item) {
        if (!item) return true;
        try {
            if (item.getAttribute('data-hidden') === '1') return true;
            if (item.classList && item.classList.contains('d2l-hidden')) return true;
            if (item.style && item.style.display === 'none') return true;
        } catch (e0) { }
        return false;
    }

    // Runs on every feature pass. Even no-op writes (classList.remove of an
    // absent class, an identical setProperty) queue mutations and wake the
    // page observer again, so only write what differs.
    function setNavStyleIfChanged(el, prop, value) {
        if (el.style.getPropertyValue(prop) !== value || el.style.getPropertyPriority(prop) !== 'important') {
            el.style.setProperty(prop, value, 'important');
        }
    }

    // D2L folds nav items that do not fit into its More menu by setting
    // data-hidden="1" (zoom, narrow window). Ours fold too, and their More
    // entries (syncFoldedMenuEntry) open them, so the bar never runs past the
    // window edge. Any other hiding (d2l-hidden, a bare data-hidden) is undone.
    function applyAfterDarkNavItemVisibility(navItem) {
        if (!navItem || !navItem.style) return;
        var folded = false;
        try { folded = navItem.getAttribute('data-hidden') === '1'; } catch (eF) { folded = false; }
        if (folded) {
            if (navItem.style.getPropertyValue('display')) navItem.style.removeProperty('display');
            return;
        }
        try { if (navItem.hasAttribute('data-hidden')) navItem.removeAttribute('data-hidden'); } catch (e0) { }
        try {
            if (navItem.classList && navItem.classList.contains('d2l-hidden')) navItem.classList.remove('d2l-hidden');
        } catch (e1) { }
        setNavStyleIfChanged(navItem, 'display', 'block');
        setNavStyleIfChanged(navItem, 'visibility', 'visible');
        setNavStyleIfChanged(navItem, 'opacity', '1');
        setNavStyleIfChanged(navItem, 'flex', '0 0 auto');
        setNavStyleIfChanged(navItem, 'white-space', 'nowrap');

        try {
            navItem.querySelectorAll('a, button, span').forEach(function (el) {
                if (!el || !el.style) return;
                setNavStyleIfChanged(el, 'visibility', 'visible');
                setNavStyleIfChanged(el, 'opacity', '1');
                if (el.matches && el.matches('a, button')) {
                    setNavStyleIfChanged(el, 'white-space', 'nowrap');
                }
            });
        } catch (e2) { }
    }

    function openSettingsModalFromNav(openerBtn, event) {
        try { if (event) event.preventDefault(); } catch (e0) { }
        try { if (event) event.stopPropagation(); } catch (e1) { }
        try { if (event && typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation(); } catch (e2) { }

        var existing = null;
        try { existing = document.querySelector('.dtu-settings-modal-overlay'); } catch (e3) { existing = null; }
        if (existing) {
            try { hideSettingsModal(); } catch (e4) { }
            try { if (openerBtn) openerBtn.setAttribute('aria-expanded', 'false'); } catch (e5) { }
            return false;
        }

        var didOpen = false;
        function tryOpen() {
            if (didOpen) return;
            try {
                var ui = globalThis.DTUAfterDarkSettingsUi || null;
                if (ui && typeof ui.showSettingsModal === 'function') {
                    ui.showSettingsModal();
                    didOpen = true;
                } else {
                    showSettingsModal();
                }
            } catch (e6) {
                try { console.warn('[DTU After Dark] Settings modal open failed', e6); } catch (e7) { }
            }

            try {
                if (document.querySelector('.dtu-settings-modal-overlay')) {
                    didOpen = true;
                    if (openerBtn) openerBtn.setAttribute('aria-expanded', 'true');
                }
            } catch (e8) { }
        }

        tryOpen();
        [60, 180, 420].forEach(function (delay) {
            setTimeout(tryOpen, delay);
        });
        return false;
    }

    function openLibraryPanelFromNav(openerBtn, event) {
        try { if (event) event.preventDefault(); } catch (e0) { }
        try { if (event) event.stopPropagation(); } catch (e1) { }
        try { if (event && typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation(); } catch (e2) { }

        var didToggle = false;
        function tryToggle() {
            if (didToggle) return;
            try {
                var ui = getLibraryUiApi();
                if (!ui || typeof ui.showLibraryPanel !== 'function') return;

                if (document.querySelector('.dtu-library-panel')) {
                    if (typeof ui.hideLibraryPanel === 'function') ui.hideLibraryPanel();
                    if (openerBtn) openerBtn.setAttribute('aria-expanded', 'false');
                } else {
                    ui.showLibraryPanel(openerBtn);
                    if (!document.querySelector('.dtu-library-panel')) return;
                    if (openerBtn) openerBtn.setAttribute('aria-expanded', 'true');
                }
                didToggle = true;
            } catch (e3) {
                try { console.warn('[DTU After Dark] Library panel open failed', e3); } catch (e4) { }
            }
        }

        tryToggle();
        [60, 180, 420].forEach(function (delay) {
            setTimeout(tryToggle, delay);
        });
        return false;
    }

    // D2L's nav dropdown code must never see a press on our openers.
    function blockD2LDropdown(event) {
        try { event.stopPropagation(); } catch (e0) { }
        try { if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation(); } catch (e1) { }
    }

    // The one builder for the extension's own nav items (Library, Settings): a
    // D2L-styled opener that click, Enter and Space all send through open().
    function configureAfterDarkNavItem(navItem, itemClass, label, openerKey, open, newLabelKey) {
        if (!navItem) return;
        // Already wired: rebuilding would replace the opener on every feature
        // pass and drop keyboard focus from it (e.g. after closing the panel).
        navItem._dtuFoldEntry = { label: label, openerKey: openerKey, open: open };
        var wiredOpener = navItem[openerKey];
        if (wiredOpener && wiredOpener.isConnected && navItem.contains(wiredOpener)) {
            applyAfterDarkNavItemVisibility(navItem);
            return;
        }
        navItem.className = 'd2l-navigation-s-item ' + itemClass;
        navItem.setAttribute('role', 'listitem');
        markExt(navItem);

        while (navItem.firstChild) {
            try { navItem.removeChild(navItem.firstChild); } catch (e0) { break; }
        }

        var dropdown = document.createElement('d2l-dropdown');
        markExt(dropdown);

        var openerBtn = document.createElement('button');
        openerBtn.className = 'd2l-navigation-s-group d2l-dropdown-opener';
        openerBtn.setAttribute('aria-expanded', 'false');
        openerBtn.setAttribute('aria-haspopup', 'true');
        markExt(openerBtn);

        var wrapper = document.createElement('span');
        wrapper.className = 'd2l-navigation-s-group-wrapper';
        var textSpan = document.createElement('span');
        textSpan.className = 'd2l-navigation-s-group-text';
        textSpan.textContent = label;
        var chevron = createStableNavChevron();

        wrapper.appendChild(textSpan);
        wrapper.appendChild(chevron);
        var isNew = newLabelKey ? globalThis.DTUAfterDarkDom.newLabel(newLabelKey) : null;
        if (isNew) wrapper.appendChild(isNew);
        openerBtn.appendChild(wrapper);
        dropdown.appendChild(openerBtn);
        navItem.appendChild(dropdown);
        navItem[openerKey] = openerBtn;

        openerBtn.addEventListener('pointerdown', blockD2LDropdown, true);
        openerBtn.addEventListener('mousedown', blockD2LDropdown, true);
        openerBtn.addEventListener('click', function (event) {
            return open(openerBtn, event);
        }, true);
        openerBtn.addEventListener('keydown', function (event) {
            if (!event) return;
            if (event.key === 'Enter' || event.key === ' ') {
                return open(openerBtn, event);
            }
        }, true);

        applyAfterDarkNavItemVisibility(navItem);
    }

    function configureAfterDarkLibraryNavItem(navItem) {
        configureAfterDarkNavItem(navItem, 'dtu-library-nav-item', 'Library', '_dtuLibraryOpener', openLibraryPanelFromNav);
    }

    function insertLibraryNavItem() {
        if (!isTopWindow()) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;

        if (!isLibraryEnabled()) {
            deepQueryAll('.dtu-library-nav-item', document).forEach(function (item) {
                try { item.remove(); } catch (e0) { }
            });
            return;
        }

        var mainWrapper = getMainNavWrapper();
        if (!mainWrapper) return;

        var existing = null;
        try { existing = mainWrapper.querySelector('.dtu-library-nav-item'); } catch (e1) { existing = null; }
        if (!existing) {
            try { existing = queryFirstDeep('.dtu-library-nav-item', document); } catch (e2) { existing = null; }
        }

        if (existing) {
            configureAfterDarkLibraryNavItem(existing);
            placeLibraryNavItem(mainWrapper, existing);
            return;
        }

        var navItem = document.createElement('div');
        navItem.className = 'd2l-navigation-s-item dtu-library-nav-item';
        navItem.setAttribute('role', 'listitem');
        markExt(navItem);

        configureAfterDarkLibraryNavItem(navItem);
        placeLibraryNavItem(mainWrapper, navItem);
    }

    function configureAfterDarkSettingsNavItem(navItem) {
        // The key is the one the old first-visit bubble used, so anyone who saw that sees no label.
        configureAfterDarkNavItem(navItem, 'dtu-settings-nav-item', 'Settings', '_dtuSettingsOpener', openSettingsModalFromNav, 'dtuDarkModeOnboardingHintSeenV2');
    }

    function insertSettingsNavItem() {
        if (!isTopWindow()) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;

        var mainWrapper = getMainNavWrapper();
        if (!mainWrapper) return;

        var existing = null;
        try { existing = mainWrapper.querySelector('.dtu-settings-nav-item'); } catch (e0) { existing = null; }
        if (!existing) {
            try { existing = queryFirstDeep('.dtu-settings-nav-item', document); } catch (e1) { existing = null; }
        }
        if (existing) {
            configureAfterDarkSettingsNavItem(existing);
            placeAfterDarkNavItem(mainWrapper, existing);
            return;
        }

        var navItem = document.createElement('div');
        navItem.className = 'd2l-navigation-s-item dtu-settings-nav-item';
        navItem.setAttribute('role', 'listitem');
        markExt(navItem);

        configureAfterDarkSettingsNavItem(navItem);
        placeAfterDarkNavItem(mainWrapper, navItem);
    }

    function getAtomicSearchNavItem(mainWrapper) {
        if (!mainWrapper || !mainWrapper.querySelectorAll) return null;
        var items = [];
        try {
            items = Array.from(mainWrapper.children || []).filter(function (child) {
                return child && child.classList && child.classList.contains('d2l-navigation-s-item');
            });
        } catch (e0) { items = []; }
        if (!items.length) {
            try { items = Array.from(mainWrapper.querySelectorAll('.d2l-navigation-s-item')); } catch (e1) { items = []; }
        }
        for (var i = 0; i < items.length; i++) {
            var item = items[i];
            var text = normalizeWhitespace(item ? item.textContent : '').toLowerCase();
            if (text === 'atomic search') return item;
            try {
                if (item.querySelector('a[href*="framedName=Atomic+Search"], a[href*="Atomic+Search"]')) return item;
            } catch (e1) { }
        }
        return null;
    }

    function getHelpNavItem(mainWrapper) {
        if (!mainWrapper || !mainWrapper.querySelectorAll) return null;
        var items = [];
        try {
            items = Array.from(mainWrapper.children || []).filter(function (child) {
                return child && child.classList && child.classList.contains('d2l-navigation-s-item');
            });
        } catch (e0) { items = []; }
        if (!items.length) {
            try { items = Array.from(mainWrapper.querySelectorAll('.d2l-navigation-s-item')); } catch (e1) { items = []; }
        }
        for (var i = 0; i < items.length; i++) {
            var item = items[i];
            if (isNavItemHidden(item)) continue;
            var text = normalizeWhitespace(item ? item.textContent : '').toLowerCase();
            if (text === 'help') return item;
        }
        return null;
    }

    function placeLibraryNavItem(mainWrapper, navItem) {
        if (!mainWrapper || !navItem) return;
        applyAfterDarkNavItemVisibility(navItem);

        // This used to anchor on "the Settings item", found by text, which on a
        // course page matches D2L's own Settings entry rather than ours. That
        // pointed the Library item at a different slot than the Settings item
        // claimed, and the two swapped places on every feature pass. Both now go
        // through the same anchor and ordering.
        placeAfterDarkNavItem(mainWrapper, navItem);
    }

    // D2L's More menu holds one hidden d2l-menu-item per nav item and shows the
    // ones whose nav item it folded. Ours get the same: an entry that is shown
    // while the nav item is folded and opens what the nav item opens.
    function syncFoldedMenuEntry(mainWrapper, navItem) {
        var info = navItem && navItem._dtuFoldEntry;
        if (!info) return;
        var menu = null;
        try { menu = mainWrapper.querySelector('.d2l-navigation-s-more d2l-dropdown-menu > d2l-menu'); } catch (e0) { menu = null; }
        if (!menu) return;
        var cls = foldEntryClass(info.openerKey);
        var entry = null;
        try { entry = menu.querySelector(':scope > d2l-menu-item.' + cls); } catch (e1) { entry = null; }
        if (!entry) {
            entry = document.createElement('d2l-menu-item');
            entry.className = cls;
            entry.setAttribute('text', info.label);
            markExt(entry);
            entry.addEventListener('d2l-menu-item-select', function (event) {
                var item = entry._dtuNavItem;
                var entryInfo = item && item._dtuFoldEntry;
                if (!entryInfo) return;
                entryInfo.open(item[entryInfo.openerKey] || null, event);
            });
            menu.appendChild(entry);
        }
        entry._dtuNavItem = navItem;
        var showWhenFolded = function () {
            var folded = navItem.getAttribute('data-hidden') === '1';
            if (entry.classList.contains('d2l-hidden') === folded) entry.classList.toggle('d2l-hidden', !folded);
            // Our inline display:block from when it fitted would keep a folded item in the bar.
            applyAfterDarkNavItemVisibility(navItem);
        };
        showWhenFolded();
        // D2L folds and unfolds the item on every resize, after our passes.
        if (navItem._dtuFoldObserver) navItem._dtuFoldObserver.disconnect();
        navItem._dtuFoldObserver = new MutationObserver(showWhenFolded);
        navItem._dtuFoldObserver.observe(navItem, { attributes: true, attributeFilter: ['data-hidden'] });
    }

    function foldEntryClass(openerKey) {
        return 'dtu-fold-entry-' + openerKey.replace(/[^a-z]/gi, '').toLowerCase();
    }

    // Removes one of our nav items together with its More entry.
    function removeAfterDarkNavItem(navItem) {
        if (!navItem) return;
        if (navItem._dtuFoldObserver) navItem._dtuFoldObserver.disconnect();
        var info = navItem._dtuFoldEntry;
        if (info) {
            document.querySelectorAll('.d2l-navigation-s-more d2l-menu-item.' + foldEntryClass(info.openerKey)).forEach(function (entry) {
                entry.remove();
            });
        }
        navItem.remove();
    }

    // D2L lays out its bar as if More were hidden when it folded none of its own items, but the
    // Atomic Search entry keeps More shown (darkmode.deadlines.js), so More can run past the
    // window. Fold our own items, last first, until it fits; their More entries follow data-hidden.
    // D2L unfolds only what it folded itself, so items folded here (data-dtu-folded) are unfolded
    // here, first first, while More still fits (cc3e6045: Bus times stayed in More after a resize).
    function foldAfterDarkNavItemsToFit(more) {
        var bar = more && more.parentElement;
        if (!bar) return;
        var ours = bar.querySelectorAll(':scope > .dtu-settings-nav-item, :scope > .dtu-library-nav-item, :scope > .dtu-bus-nav-item');
        var limit = document.documentElement.clientWidth;
        var fits = function () { return more.getBoundingClientRect().right <= limit + 1; };
        for (var u = 0; u < ours.length && fits(); u++) {
            if (!ours[u].hasAttribute('data-dtu-folded')) continue;
            if (ours[u].getAttribute('data-hidden') === '1') {
                ours[u].removeAttribute('data-hidden');
                if (!fits()) { ours[u].setAttribute('data-hidden', '1'); break; }
            }
            ours[u].removeAttribute('data-dtu-folded');
        }
        for (var i = ours.length - 1; i >= 0 && !fits(); i--) {
            if (ours[i].getAttribute('data-hidden') !== '1') {
                ours[i].setAttribute('data-hidden', '1');
                ours[i].setAttribute('data-dtu-folded', '1');
            }
        }
    }

    // D2L measures its bar before our items exist. Ask it to measure again once
    // an item of ours joins the bar, so it folds what no longer fits.
    function requestNavRemeasure(navItem) {
        if (!navItem || navItem._dtuRemeasured) return;
        navItem._dtuRemeasured = true;
        setTimeout(function () {
            try { window.dispatchEvent(new Event('resize')); } catch (e0) { }
        }, 0);
    }

    function placeAfterDarkNavItem(mainWrapper, navItem) {
        if (!mainWrapper || !navItem) return;
        applyAfterDarkNavItemVisibility(navItem);
        syncFoldedMenuEntry(mainWrapper, navItem);
        requestNavRemeasure(navItem);

        var atomicItem = getAtomicSearchNavItem(mainWrapper);
        var helpItem = getHelpNavItem(mainWrapper);
        var anchor = null;
        if (atomicItem && atomicItem.parentNode === mainWrapper && !isNavItemHidden(atomicItem)) {
            anchor = atomicItem;
        } else if (helpItem && helpItem.parentNode === mainWrapper) {
            anchor = helpItem;
        } else if (atomicItem && atomicItem.parentNode === mainWrapper) {
            anchor = atomicItem;
        }

        if (anchor) {
            // Shared placement keeps our items in one fixed order behind the
            // anchor, so this item and the Library item cannot displace each other.
            placeAfterDarkNavItemAt(mainWrapper, anchor, navItem);
            return;
        }

        var moreItem = mainWrapper.querySelector('.d2l-navigation-s-more') || queryFirstDeep('.d2l-navigation-s-more', mainWrapper);
        placeAfterDarkNavItemBefore(mainWrapper, moreItem, navItem);
    }

    var _learnNavBootstrapWatch = null;
    function runLearnNavBootstrapPass() {
        if (!isTopWindow()) return false;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return false;

        try { insertSettingsNavItem(); } catch (e1) { }
        try { insertLibraryNavItem(); } catch (e2) { }
        try { insertDTULearnNavResourceLinks(); } catch (e3) { }

        var mainWrapper = getMainNavWrapper();
        var hasSettings = !!(mainWrapper && mainWrapper.querySelector && mainWrapper.querySelector('.dtu-settings-nav-item'));
        var hasLibrary = !isLibraryEnabled() || !!(mainWrapper && mainWrapper.querySelector && mainWrapper.querySelector('.dtu-library-nav-item'));
        var hasStudentResources = !!mainWrapper;
        return hasSettings && hasLibrary && hasStudentResources;
    }

    function scheduleLearnNavBootstrap() {
        if (!isTopWindow()) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (_learnNavBootstrapWatch && _learnNavBootstrapWatch.active()) {
            _learnNavBootstrapWatch.trigger();
            return;
        }
        _learnNavBootstrapWatch = schedulePlacement({
            capMs: 30000,
            run: function () {
                return runLearnNavBootstrapPass();
            }
        });
    }

    try {
        globalThis.DTUAfterDarkLearnNavUi = {
            insertDTULearnNavResourceLinks: insertDTULearnNavResourceLinks,
            removeDTULearnNavResourceLinks: removeDTULearnNavResourceLinks,
            insertSettingsNavItem: insertSettingsNavItem,
            insertLibraryNavItem: insertLibraryNavItem,
            afterDarkNavRank: afterDarkNavRank,
            afterDarkNavInsertRef: afterDarkNavInsertRef,
            placeAfterDarkNavItemAt: placeAfterDarkNavItemAt,
            placeAfterDarkNavItemBefore: placeAfterDarkNavItemBefore,
            configureAfterDarkNavItem: configureAfterDarkNavItem,
            placeAfterDarkNavItem: placeAfterDarkNavItem,
            removeAfterDarkNavItem: removeAfterDarkNavItem,
            foldAfterDarkNavItemsToFit: foldAfterDarkNavItemsToFit
        };
    } catch (eExpose) { }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', scheduleLearnNavBootstrap, { once: true });
    } else {
        scheduleLearnNavBootstrap();
    }
    window.addEventListener('load', scheduleLearnNavBootstrap);
    window.addEventListener('pageshow', function () {
        setTimeout(function () { try { runLearnNavBootstrapPass(); } catch (e0) { } }, 60);
    });
    window.addEventListener('focus', function () {
        setTimeout(function () { try { runLearnNavBootstrapPass(); } catch (e0) { } }, 80);
    });
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        setTimeout(function () { try { runLearnNavBootstrapPass(); } catch (e0) { } }, 100);
    });
})();
