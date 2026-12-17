// The version in the Settings dialog header and what is new in it (Daniel, 2026-12-17).
// Hover or press the version to see the notes. A dot marks a version the student has not opened yet.
// RELEASES: add an entry for every new version, in plain words a student understands, at most 4 lines,
// newest first. scripts/release.mjs refuses to release a version that has no entry here.
(function () {
    'use strict';

    // [kind, text]: kind is 'new' (a feature), 'better' (a change to one) or 'fixed'.
    var NOTES = {
        '9.3.8': [
            ['better', 'Course numbers like KU002 and MA100 are links to their course page too.'],
            ['fixed', 'Course pages no longer show a book bar for lab manuals, notes or compendia.'],
            ['better', 'Grade charts load faster: past exam results now come with the extension.'],
            ['fixed', 'When a DTU site asks you to verify you are human, Grades and Evaluation say so.']
        ],
        '9.3.7': [
            ['new', 'Planned grades: type a course number or name, pick it, and the name and ECTS fill in.'],
            ['new', 'Hover the version here to see what changed in each update.']
        ],
        '9.3.6': [
            ['fixed', 'Pressing Enter in a GPA field no longer publishes your grades.'],
            ['better', 'Links keep DTU\'s own colours, and course numbers are links in light mode too.'],
            ['fixed', 'The CampusNet Toolbox menu is readable in light mode.'],
            ['better', 'Download new also finds files a teacher replaced.']
        ]
    };
    var KIND_LABEL = { 'new': 'New', better: 'Improved', fixed: 'Fixed' };
    var SEEN_KEY = 'dtuAfterDarkWhatsNewSeen'; // the last version whose notes were opened
    var openPanel = null;

    function compareVersions(a, b) {
        var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
        for (var i = 0; i < Math.max(x.length, y.length); i++) {
            var d = (x[i] || 0) - (y[i] || 0);
            if (d) return d;
        }
        return 0;
    }

    // The notes for this version, else the newest older entry (a build between releases).
    function notesFor(version) {
        var keys = Object.keys(NOTES).filter(function (k) { return compareVersions(k, version) <= 0; })
            .sort(compareVersions);
        var key = keys[keys.length - 1];
        return key ? { version: key, items: NOTES[key] } : null;
    }

    function installedVersion() {
        try {
            var rt = (globalThis.browser && globalThis.browser.runtime) || (globalThis.chrome && globalThis.chrome.runtime);
            return (rt && rt.getManifest && rt.getManifest().version) || '';
        } catch (e) { return ''; }
    }

    function ensureStyles() {
        if (document.getElementById('dtu-am-ver-styles')) return;
        var s = document.createElement('style');
        s.id = 'dtu-am-ver-styles';
        s.textContent = ''
            + '.dtu-am-root{position:relative}'
            + '.dtu-am-sidebar-hd{display:flex;align-items:baseline;justify-content:space-between;gap:6px}'
            // The version sits on the name's line, in the accent: text, not a pill, underlined on hover like a link.
            + '.dtu-am-ver{display:inline-flex;align-items:center;gap:5px;margin:0;padding:2px 0;border:0 !important;'
            + 'background:transparent !important;font:inherit;font-size:11.5px;font-weight:600;line-height:1;'
            + 'font-variant-numeric:tabular-nums;cursor:pointer;color:var(--dtu-am-active-text) !important;'
            + 'text-decoration:underline dotted;text-underline-offset:3px;text-decoration-thickness:1px}'
            + '.dtu-am-root .dtu-am-sidebar-hd button.dtu-am-ver:hover,.dtu-am-root .dtu-am-sidebar-hd button.dtu-am-ver[aria-expanded="true"]{text-decoration-style:solid;background:transparent !important;box-shadow:none !important}'
            + '.dtu-am-ver:focus-visible{outline:2px solid var(--dtu-am-active-text);outline-offset:3px;border-radius:3px}'
            + '.dtu-am-ver:disabled{cursor:default;text-decoration:none;color:var(--dtu-am-muted) !important}'
            + '.dtu-am-ver-dot{width:6px;height:6px;border-radius:50%;background:var(--dtu-am-active-text) !important}'
            + '.dtu-am-ver-panel{position:absolute;z-index:5;width:320px;margin:0 !important;padding:14px 16px !important;'
            + 'border:1px solid var(--dtu-am-border) !important;border-radius:10px;'
            + 'background:var(--dtu-am-content-bg) !important;color:var(--dtu-am-text) !important;'
            + 'box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:left}'
            + '.dtu-am-ver-panel[hidden]{display:none !important}'
            + '.dtu-am-ver-title{margin:0 0 10px !important;padding:0 !important;line-height:1.3;font-size:13px;font-weight:700;color:var(--dtu-am-text) !important}'
            + '.dtu-am-ver-group{margin:0 0 10px !important;padding:0 !important}'
            + '.dtu-am-ver-group:last-child{margin-bottom:0 !important}'
            + '.dtu-am-ver-head{margin:0 0 4px !important;padding:0 !important;font-size:11px;font-weight:700;line-height:1.3;color:var(--dtu-am-muted) !important}'
            + '.dtu-am-ver-list{margin:0 !important;padding:0 0 0 16px !important;list-style:disc}'
            + '.dtu-am-ver-item{margin:0 0 3px !important;padding:0 !important;font-size:12.5px;line-height:1.45;color:var(--dtu-am-text) !important}'
            + '.dtu-am-ver-item::marker{color:var(--dtu-am-active-text)}';
        document.head.appendChild(s);
    }

    // Closes an open notes panel; true when there was one (the dialog's Escape then stays open).
    function closeOpen() {
        if (!openPanel) return false;
        openPanel.close();
        return true;
    }

    // The version button plus its notes panel, for the dialog header. null when the version is unknown.
    function buildVersionChip(markExt) {
        var version = installedVersion();
        if (!version) return null;
        ensureStyles();
        var notes = notesFor(version);
        var wrap = markExt(document.createElement('div'));
        var btn = markExt(document.createElement('button'));
        btn.type = 'button';
        btn.className = 'dtu-am-ver';
        btn.textContent = 'v' + version;
        wrap.appendChild(btn);
        if (!notes) {
            btn.disabled = true;
            btn.style.setProperty('cursor', 'default', 'important');
            return wrap;
        }
        var seen = '';
        try { seen = localStorage.getItem(SEEN_KEY) || ''; } catch (e) { seen = version; }
        var dot = null;
        if (compareVersions(seen || '0', notes.version) < 0) {
            dot = markExt(document.createElement('span'));
            dot.className = 'dtu-am-ver-dot';
            btn.appendChild(dot);
        }
        btn.setAttribute('aria-label', 'Version ' + version + ', what is new');
        var panel = markExt(document.createElement('div'));
        panel.className = 'dtu-am-ver-panel';
        panel.id = 'dtu-am-ver-panel';
        panel.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', panel.id);
        var title = markExt(document.createElement('p'));
        title.className = 'dtu-am-ver-title';
        title.textContent = 'What\'s new in ' + notes.version;
        panel.appendChild(title);
        // One short group per kind, in this order; no group when a version has none of that kind.
        ['new', 'better', 'fixed'].forEach(function (kind) {
            var items = notes.items.filter(function (item) { return item[0] === kind; });
            if (!items.length) return;
            var group = markExt(document.createElement('div'));
            group.className = 'dtu-am-ver-group';
            var head = markExt(document.createElement('p'));
            head.className = 'dtu-am-ver-head';
            head.textContent = KIND_LABEL[kind];
            group.appendChild(head);
            var list = markExt(document.createElement('ul'));
            list.className = 'dtu-am-ver-list';
            items.forEach(function (item) {
                var li = markExt(document.createElement('li'));
                li.className = 'dtu-am-ver-item';
                li.textContent = item[1];
                list.appendChild(li);
            });
            group.appendChild(list);
            panel.appendChild(group);
        });

        var pinned = false;
        var hideTimer = 0;
        var showTimer = 0;
        var api = {
            open: function () {
                clearTimeout(hideTimer);
                // On the dialog, not in the narrow sidebar, which would cut it off; just under the version.
                var root = btn.closest('.dtu-am-root');
                if (root && panel.parentNode !== root) root.appendChild(panel);
                if (root) {
                    var r = root.getBoundingClientRect(), b = btn.getBoundingClientRect();
                    panel.style.setProperty('left', Math.round(b.left - r.left) + 'px', 'important');
                    panel.style.setProperty('top', Math.round(b.bottom - r.top + 6) + 'px', 'important');
                }
                panel.hidden = false;
                btn.setAttribute('aria-expanded', 'true');
                openPanel = api;
                try { localStorage.setItem(SEEN_KEY, notes.version); } catch (e) { }
                if (dot) { dot.remove(); dot = null; }
            },
            close: function () {
                clearTimeout(showTimer);
                pinned = false;
                panel.hidden = true;
                btn.setAttribute('aria-expanded', 'false');
                if (openPanel === api) openPanel = null;
            }
        };
        // Hover opens after a short pause (a pass over it does not flash the panel); a press pins it open.
        btn.addEventListener('mouseenter', function () { clearTimeout(hideTimer); showTimer = setTimeout(api.open, 120); });
        [btn, panel].forEach(function (el) {
            el.addEventListener('mouseleave', function () {
                clearTimeout(showTimer);
                if (!pinned) hideTimer = setTimeout(api.close, 200);
            });
        });
        panel.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
        btn.addEventListener('click', function () {
            if (pinned) { api.close(); return; }
            pinned = true;
            api.open();
        });
        return wrap;
    }

    globalThis.DTUAfterDarkWhatsNew = { NOTES: NOTES, notesFor: notesFor, compareVersions: compareVersions, buildVersionChip: buildVersionChip, closeOpen: closeOpen };
})();
