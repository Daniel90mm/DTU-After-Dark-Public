// Course suggestions for the planned-grade fields on CampusNet's grades page (Daniel, 2026-12-17).
// Type a course number or part of a course name, pick with the arrow keys and Enter or with the
// mouse, and the row gets the number, the name and the ECTS from the bundled catalogue
// (course-map-data.json: current kurser.dtu.dk courses; `e` is the ECTS). Older courses are left out:
// a planned grade is for a course still taught, and old versions would repeat names.
(function () {
    'use strict';
    var MAX_SUGGESTIONS = 8;
    var cataloguePromise = null;
    var listCount = 0;

    // [{code, name, ects, lower}] for every current course, sorted by number.
    function toCourseList(data) {
        if (!data || !data.courses || typeof data.courses !== 'object') {
            throw new Error('course-map-data.json has no courses object');
        }
        return Object.keys(data.courses).sort().map(function (code) {
            var c = data.courses[code];
            if (!c || c.y || typeof c.n !== 'string' || !c.n.trim()) return null;
            var name = c.n.trim();
            return { code: code, name: name, ects: typeof c.e === 'number' && c.e > 0 ? c.e : null, lower: name.toLowerCase() };
        }).filter(Boolean);
    }

    // A failed load is logged once; the fields then work as plain text fields.
    function loadCatalogue() {
        if (cataloguePromise) return cataloguePromise;
        var ext = globalThis.browser || globalThis.chrome;
        cataloguePromise = fetch(ext.runtime.getURL('course-map-data.json'))
            .then(function (res) {
                if (!res || !res.ok) throw new Error('http ' + (res ? res.status : 'no response'));
                return res.json();
            })
            .then(toCourseList)
            .catch(function (err) {
                console.error('DTU After Dark: no course suggestions in planned grades: course-map-data.json could not be loaded ('
                    + (err && err.message ? err.message : 'unknown error') + ').');
                return [];
            });
        return cataloguePromise;
    }

    // field 'code': numbers that start with the text. field 'name': names holding every typed
    // word; names that start with the text first, then names with a word starting with each word.
    function matchCourses(courses, text, field) {
        var q = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!q) return [];
        if (field === 'code') {
            var prefix = q.toUpperCase();
            return courses.filter(function (c) { return c.code.indexOf(prefix) === 0; }).slice(0, MAX_SUGGESTIONS);
        }
        var words = q.split(' ');
        var scored = [];
        courses.forEach(function (c) {
            if (!words.every(function (w) { return c.lower.indexOf(w) >= 0; })) return;
            var rank = c.lower.indexOf(q) === 0 ? 0
                : words.every(function (w) { return (' ' + c.lower).indexOf(' ' + w) >= 0; }) ? 1 : 2;
            scored.push({ c: c, rank: rank });
        });
        scored.sort(function (a, b) {
            return a.rank - b.rank || a.c.name.length - b.c.name.length || (a.c.code < b.c.code ? -1 : 1);
        });
        return scored.slice(0, MAX_SUGGESTIONS).map(function (s) { return s.c; });
    }

    function setStyles(el, pairs) {
        pairs.forEach(function (p) { el.style.setProperty(p[0], p[1], 'important'); });
    }

    function formatEcts(ects) {
        return ects == null ? '' : String(ects) + ' ECTS';
    }

    // opts: {field: 'code'|'name', isDark(): bool, onPick(course)}.
    function attach(input, opts) {
        var listId = 'dtu-course-suggest-' + (++listCount);
        var list = null;
        var shown = [];
        var active = -1;
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', listId);
        input.setAttribute('autocomplete', 'off');

        function close() {
            shown = [];
            active = -1;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            if (list) { list.remove(); list = null; }
        }

        function setActive(i) {
            active = i;
            if (!list) return;
            var dark = opts.isDark();
            Array.prototype.forEach.call(list.children, function (row, k) {
                var on = k === active;
                row.setAttribute('aria-selected', on ? 'true' : 'false');
                var tint = on ? 'rgba(var(--dtu-ad-accent-rgb, 153, 0, 0), ' + (dark ? '0.28' : '0.12') + ')' : 'transparent';
                setStyles(row, [['background', tint], ['background-color', tint]]);
                if (on) {
                    input.setAttribute('aria-activedescendant', row.id);
                    if (row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
                }
            });
            if (active < 0) input.removeAttribute('aria-activedescendant');
        }

        function pick(course) {
            close();
            opts.onPick(course);
        }

        function open(courses) {
            close();
            if (!courses.length) return;
            shown = courses;
            var dark = opts.isDark();
            var text = dark ? '#e0e0e0' : '#1a1a1a';
            var muted = dark ? '#a8a8a8' : '#555555';
            list = document.createElement('div');
            list.id = listId;
            list.className = 'dtu-course-suggest';
            list.setAttribute('role', 'listbox');
            list.setAttribute('aria-label', 'Courses');
            list.setAttribute('data-dtu-ext', '1');
            var rect = input.getBoundingClientRect();
            setStyles(list, [
                ['position', 'absolute'], ['z-index', '2147483000'],
                ['left', Math.round(rect.left + window.scrollX) + 'px'], ['top', Math.round(rect.bottom + window.scrollY + 2) + 'px'],
                ['min-width', Math.max(rect.width, 360) + 'px'], ['max-width', '560px'], ['max-height', '320px'], ['overflow-y', 'auto'],
                ['margin', '0'], ['padding', '4px 0'], ['box-sizing', 'border-box'],
                ['background', dark ? '#2d2d2d' : '#ffffff'], ['background-color', dark ? '#2d2d2d' : '#ffffff'],
                ['border', '1px solid ' + (dark ? '#505050' : '#b8b8b8')], ['border-radius', '4px'],
                ['box-shadow', '0 6px 18px rgba(0, 0, 0, ' + (dark ? '0.5' : '0.18') + ')'],
                ['color', text], ['font-family', 'inherit'], ['font-size', '13px'], ['line-height', '1.35'], ['text-align', 'left']
            ]);
            courses.forEach(function (c, i) {
                var row = document.createElement('div');
                row.id = listId + '-' + i;
                row.setAttribute('role', 'option');
                row.setAttribute('aria-selected', 'false');
                row.setAttribute('data-dtu-ext', '1');
                setStyles(row, [['display', 'flex'], ['gap', '10px'], ['align-items', 'baseline'], ['padding', '5px 10px'],
                    ['cursor', 'pointer'], ['color', text], ['background', 'transparent']]);
                var code = document.createElement('span');
                code.textContent = c.code;
                setStyles(code, [['font-weight', '600'], ['font-variant-numeric', 'tabular-nums'], ['flex', 'none'], ['color', text]]);
                var name = document.createElement('span');
                name.textContent = c.name;
                setStyles(name, [['flex', '1 1 auto'], ['min-width', '0'], ['color', text]]);
                var ects = document.createElement('span');
                ects.textContent = formatEcts(c.ects);
                setStyles(ects, [['flex', 'none'], ['white-space', 'nowrap'], ['color', muted]]);
                row.appendChild(code);
                row.appendChild(name);
                row.appendChild(ects);
                // mousedown, not click: the field keeps focus, so blur does not close the list first.
                row.addEventListener('mousedown', function (e) { e.preventDefault(); pick(c); });
                row.addEventListener('mousemove', function () { if (active !== i) setActive(i); });
                list.appendChild(row);
            });
            document.body.appendChild(list);
            input.setAttribute('aria-expanded', 'true');
        }

        function refresh() {
            var value = input.value;
            loadCatalogue().then(function (courses) {
                if (input.value !== value || document.activeElement !== input) return;
                open(matchCourses(courses, value, opts.field));
            });
        }

        input.addEventListener('input', refresh);
        input.addEventListener('blur', close);
        input.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!shown.length) { refresh(); return; }
                var step = e.key === 'ArrowDown' ? 1 : -1;
                setActive((active + step + shown.length) % shown.length);
            } else if (e.key === 'Enter') {
                // styleGpaField already stops Enter from submitting CampusNet's form.
                if (shown.length) pick(shown[active >= 0 ? active : 0]);
            } else if (e.key === 'Escape') {
                if (shown.length) { e.preventDefault(); e.stopPropagation(); close(); }
            } else if (e.key === 'Tab') {
                close();
            }
        });
    }

    globalThis.DTUAfterDarkCourseSuggest = { attach: attach, matchCourses: matchCourses, toCourseList: toCourseList };
})();
