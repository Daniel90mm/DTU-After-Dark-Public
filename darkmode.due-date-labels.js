// Due date labels in D2L lists (idea pool fix 3, Daniel 2026-12-06): assignment, quiz and
// content lists show bare dates on DTU Learn, so a due date gets the deadlines widget wording
// ("Due in 2 days") appended next to it. DTU's own text is kept as it is; the label is only added.
// Assignment rows carry their date in .d2l-dates-text ("Due on 26 February, 2026 17:00", the
// format noted in changes.md on 2026-03-03), the quiz list is a table, and the content tree
// carries .due-date-container dates. Wording and the within-7-days emphasis come from
// DTUAfterDarkDeadlinesTimeline.formatDeadlinePeriodStatus in darkmode.deadlines.timeline.js:
// one copy of the formatter. Days are Copenhagen calendar days, like the deadlines widget.
(function () {
    'use strict';
    var dom = globalThis.DTUAfterDarkDom;
    if (!dom || typeof dom.markExt !== 'function' || typeof dom.deepQueryAll !== 'function'
        || typeof dom.copenhagenParts !== 'function' || typeof dom.isTopWindow !== 'function') {
        throw new Error('darkmode.due-date-labels.js requires darkmode.dom.js loaded first');
    }
    var featureFlags = globalThis.DTUAfterDarkFeatureFlags;
    if (!featureFlags || typeof featureFlags.FEATURE_DUE_DATE_LABELS_KEY !== 'string'
        || typeof featureFlags.isFeatureFlagEnabled !== 'function') {
        throw new Error('darkmode.due-date-labels.js requires darkmode.feature-flags.js loaded first');
    }
    var timeline = globalThis.DTUAfterDarkDeadlinesTimeline;
    if (!timeline || typeof timeline.formatDeadlinePeriodStatus !== 'function') {
        throw new Error('darkmode.due-date-labels.js requires darkmode.deadlines.timeline.js loaded first');
    }
    var markExt = dom.markExt;
    var deepQueryAll = dom.deepQueryAll;

    var DUE_LABEL_ATTR = 'data-dtu-due-label';
    var DUE_ISO_ATTR = 'data-dtu-due-iso';
    var DAY_MS = 86400000;

    var MONTHS = {
        january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
        may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
        september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11,
        december: 12, dec: 12
    };

    function pad2(n) {
        return (n < 10 ? '0' : '') + n;
    }

    function isoFromParts(year, month, day) {
        return year + '-' + pad2(month) + '-' + pad2(day);
    }

    // Date.UTC overflows 31 February into March, so a round trip back to the same
    // day, month and year is what makes a parsed date a real calendar date.
    function validIso(year, month, day) {
        if (!(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return null;
        var ts = Date.UTC(year, month - 1, day);
        var back = new Date(ts);
        if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null;
        return isoFromParts(year, month, day);
    }

    function parseIsoDay(iso) {
        var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
        if (!match) return null;
        var year = parseInt(match[1], 10);
        var month = parseInt(match[2], 10);
        var day = parseInt(match[3], 10);
        return validIso(year, month, day) ? Date.UTC(year, month - 1, day) : null;
    }

    function todayCopenhagenIso() {
        var parts = dom.copenhagenParts(Date.now());
        if (!parts || typeof parts.year !== 'number' || typeof parts.month !== 'number' || typeof parts.day !== 'number') {
            throw new Error('darkmode.due-date-labels.js needs DTUAfterDarkDom.copenhagenParts to return a date');
        }
        var iso = validIso(parts.year, parts.month, parts.day);
        if (!iso) throw new Error('darkmode.due-date-labels.js got an invalid Copenhagen date from copenhagenParts');
        return iso;
    }

    function normaliseText(text) {
        return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    }

    function monthNumber(word) {
        return MONTHS[String(word || '').toLowerCase()] || null;
    }

    // Every real calendar date in text, in order. With-year forms come first so a
    // no-year reading of the same words ("26 February" in "26 February, 2026") never
    // wins over the date D2L actually printed. A no-year date reads as this year.
    function dateCandidates(text, todayIso) {
        var clean = normaliseText(text);
        var todayYear = null;
        if (todayIso != null) {
            if (parseIsoDay(todayIso) == null) {
                throw new Error('dateCandidates needs today as YYYY-MM-DD, got: ' + todayIso);
            }
            todayYear = parseInt(String(todayIso).slice(0, 4), 10);
        }
        var found = [];

        function overlaps(index, end) {
            return found.some(function (c) { return index < c.end && end > c.index; });
        }
        function add(iso, index, end) {
            if (!iso || overlaps(index, end)) return;
            found.push({ iso: iso, index: index, end: end });
        }
        function collect(regex, build) {
            var match;
            while ((match = regex.exec(clean)) !== null) {
                var built = build(match);
                if (built) add(built.iso, match.index, match.index + match[0].length);
            }
        }

        collect(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})\b/g, function (m) {
            var month = monthNumber(m[2]);
            return month ? { iso: validIso(parseInt(m[3], 10), month, parseInt(m[1], 10)) } : null;
        });
        collect(/\b([A-Za-z]+)\.?,?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g, function (m) {
            var month = monthNumber(m[1]);
            return month ? { iso: validIso(parseInt(m[3], 10), month, parseInt(m[2], 10)) } : null;
        });
        collect(/\b(\d{4})-(\d{2})-(\d{2})\b/g, function (m) {
            return { iso: validIso(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)) };
        });
        collect(/\b(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})\b/g, function (m) {
            return { iso: validIso(parseInt(m[3], 10), parseInt(m[2], 10), parseInt(m[1], 10)) };
        });
        if (todayYear != null) {
            collect(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?(?![A-Za-z0-9])/g, function (m) {
                var month = monthNumber(m[2]);
                return month ? { iso: validIso(todayYear, month, parseInt(m[1], 10)) } : null;
            });
            collect(/\b([A-Za-z]+)\.?,?\s+(\d{1,2})(?:st|nd|rd|th)?(?![0-9A-Za-z])/g, function (m) {
                var month = monthNumber(m[1]);
                return month ? { iso: validIso(todayYear, month, parseInt(m[2], 10)) } : null;
            });
        }
        found.sort(function (a, b) { return a.index - b.index || b.end - a.end; });
        return found;
    }

    // mode: "first" and "last" take the first or last date in the text; "labelled"
    // takes the first date after the word Due; "labelledOrSingle" falls back to the
    // only date in the text when there is no Due wording, and to nothing when there
    // are several (two unlabelled dates are a start and something else, not a due date).
    function findDueDate(text, todayIso, mode) {
        var candidates = dateCandidates(text, todayIso);
        if (!candidates.length) return null;
        if (mode === 'first') return candidates[0];
        if (mode === 'last') return candidates[candidates.length - 1];
        var dueMatch = /\bdue\b/i.exec(normaliseText(text));
        if (dueMatch) {
            var after = candidates.filter(function (c) { return c.index >= dueMatch.index; });
            return after.length ? after[0] : null;
        }
        if (mode === 'labelled') return null;
        if (mode === 'labelledOrSingle') return candidates.length === 1 ? candidates[0] : null;
        if (mode === 'labelledOrFirst') return candidates[0];
        throw new Error('findDueDate needs a known mode (first, last, labelled, labelledOrSingle, labelledOrFirst), got: ' + mode);
    }

    // The deadlines widget wording for one due date: "Due today" / "Due tomorrow" /
    // "Due in 2 days", urgent within 7 days. A date already past gets no label: the
    // widget formatter would call it "today", which is not true of a past date.
    function formatDueLabelText(dueIso, todayIso) {
        var dueTs = parseIsoDay(dueIso);
        var todayTs = parseIsoDay(todayIso);
        if (dueTs == null) throw new Error('formatDueLabelText needs the due date as YYYY-MM-DD, got: ' + dueIso);
        if (todayTs == null) throw new Error('formatDueLabelText needs today as YYYY-MM-DD, got: ' + todayIso);
        var days = Math.round((dueTs - todayTs) / DAY_MS);
        if (days < 0) return null;
        var status = timeline.formatDeadlinePeriodStatus({ startTs: dueTs, endTs: null }, todayTs);
        if (!status || !status.text) {
            throw new Error('DTUAfterDarkDeadlinesTimeline.formatDeadlinePeriodStatus returned no text for a due date label');
        }
        return { text: status.text, urgent: !!status.urgent, days: days };
    }

    function quizColumnKind(headerText) {
        var text = normaliseText(headerText).toLowerCase();
        if (/\bdue\b/.test(text)) return 'due';
        if (/end date|closes|closing|deadline/.test(text)) return 'end';
        if (/availab/.test(text)) return 'availability';
        return null;
    }

    function currentPathname() {
        return (typeof location !== 'undefined' && location.pathname) || '';
    }

    function isQuizListPath(pathname) {
        return String(pathname || '').indexOf('/d2l/lms/quizzing/user/quizzes_list.d2l') !== -1;
    }

    function isContentPath(pathname) {
        return /^\/d2l\/le\//i.test(String(pathname || ''));
    }

    // Text under an element without our own labels in it, so a label we appended
    // ("Due in 2 days") is never read back as part of DTU's date.
    function textWithoutOwnLabels(el) {
        if (!el || !el.childNodes) return String((el && el.textContent) || '');
        var parts = [];
        function walk(node) {
            if (!node) return;
            if (node.nodeType === 3) {
                parts.push(String(node.textContent || ''));
                return;
            }
            if (node.nodeType !== 1) return;
            if (node !== el && node.getAttribute && node.getAttribute('data-dtu-ext') === '1') return;
            var children = node.childNodes || [];
            for (var i = 0; i < children.length; i++) walk(children[i]);
        }
        walk(el);
        return parts.join(' ');
    }

    // A parentElement walk stops at a shadow root, so also climb through each
    // enclosing shadow host: our own UI must never be annotated, wherever it sits.
    function isInsideOwnUi(el) {
        var node = el;
        while (node) {
            if (node.getAttribute && node.getAttribute('data-dtu-ext') === '1') return true;
            var parent = node.parentElement || null;
            if (!parent && typeof node.getRootNode === 'function') {
                var rootNode = node.getRootNode();
                if (rootNode && rootNode.host) parent = rootNode.host;
            }
            node = parent;
        }
        return false;
    }

    function existingDueLabel(el) {
        var children = (el && el.childNodes) || [];
        for (var i = 0; i < children.length; i++) {
            var child = children[i];
            if (child.nodeType === 1 && child.getAttribute && child.getAttribute(DUE_LABEL_ATTR) === '1') return child;
        }
        return null;
    }

    function styleDueLabel(span, urgent) {
        if (!span.style || typeof span.style.setProperty !== 'function') {
            throw new Error('DTUAfterDarkDueDateLabels needs element styles to draw a due date label');
        }
        [
            ['margin-left', '6px'],
            ['white-space', 'nowrap'],
            ['font-size', 'inherit'],
            ['font-weight', urgent ? '700' : 'inherit'],
            // The accent made readable on the page background (accent-theme.js picks a shade
            // with enough contrast), Daniel 9 Dec: accent colour, but never hard to read.
            ['color', 'var(--dtu-ad-accent-text, var(--dtu-ad-accent))']
        ].forEach(function (pair) {
            span.style.setProperty(pair[0], pair[1], 'important');
        });
    }

    function syncDueLabel(el, dueIso, todayIso) {
        var existing = existingDueLabel(el);
        if (!dueIso) {
            if (existing && typeof existing.remove === 'function') existing.remove();
            return false;
        }
        var formatted = formatDueLabelText(dueIso, todayIso);
        if (!formatted) {
            if (existing && typeof existing.remove === 'function') existing.remove();
            return false;
        }
        if (existing) {
            if (existing.getAttribute(DUE_ISO_ATTR) !== dueIso) existing.setAttribute(DUE_ISO_ATTR, dueIso);
            if (existing.textContent !== formatted.text) existing.textContent = formatted.text;
            styleDueLabel(existing, formatted.urgent);
            return true;
        }
        var span = markExt(document.createElement('span'));
        span.setAttribute(DUE_LABEL_ATTR, '1');
        span.setAttribute(DUE_ISO_ATTR, dueIso);
        span.textContent = formatted.text;
        styleDueLabel(span, formatted.urgent);
        el.appendChild(span);
        return true;
    }

    function annotateAssignments(root, todayIso) {
        var count = 0;
        deepQueryAll('.d2l-dates-text', root).forEach(function (el) {
            if (isInsideOwnUi(el)) return;
            var candidate = findDueDate(textWithoutOwnLabels(el), todayIso, 'labelledOrSingle');
            if (syncDueLabel(el, candidate ? candidate.iso : null, todayIso)) count++;
        });
        return count;
    }

    function annotateContent(root, todayIso) {
        if (!isContentPath(currentPathname())) return 0;
        var count = 0;
        deepQueryAll('.due-date-container', root).forEach(function (el) {
            if (isInsideOwnUi(el)) return;
            var candidate = findDueDate(textWithoutOwnLabels(el), todayIso, 'first');
            if (syncDueLabel(el, candidate ? candidate.iso : null, todayIso)) count++;
        });
        return count;
    }

    function rowCells(row, selector) {
        if (!row || typeof row.querySelectorAll !== 'function') {
            throw new Error('DTUAfterDarkDueDateLabels needs queryable quiz table rows');
        }
        return Array.prototype.slice.call(row.querySelectorAll(selector) || []);
    }

    function annotateQuizzes(root, todayIso) {
        if (!isQuizListPath(currentPathname())) return 0;
        var count = 0;
        var synced = [];
        function syncOnce(el, dueIso) {
            if (!el || synced.indexOf(el) !== -1) return;
            synced.push(el);
            if (syncDueLabel(el, dueIso, todayIso)) count++;
        }
        deepQueryAll('table', root).forEach(function (table) {
            if (isInsideOwnUi(table)) return;
            var rows = rowCells(table, 'tr');
            var headerRow = null;
            var headerKinds = null;
            rows.forEach(function (row) {
                if (headerKinds) return;
                var heads = rowCells(row, 'th');
                if (!heads.length) return;
                headerRow = row;
                headerKinds = heads.map(function (th) { return quizColumnKind(textWithoutOwnLabels(th)); });
            });
            var hasDueColumn = !!(headerKinds && headerKinds.some(function (kind) { return !!kind; }));
            if (hasDueColumn) {
                rows.forEach(function (row) {
                    if (row === headerRow || rowCells(row, 'th').length) return;
                    var cells = rowCells(row, 'td');
                    cells.forEach(function (cell, index) {
                        var kind = headerKinds[index];
                        if (!kind || isInsideOwnUi(cell)) return;
                        var text = textWithoutOwnLabels(cell);
                        var candidate = null;
                        if (kind === 'due') {
                            candidate = findDueDate(text, todayIso, 'labelledOrFirst');
                        } else if (kind === 'end') {
                            candidate = findDueDate(text, todayIso, 'last');
                        } else if (kind === 'availability') {
                            // An availability window ends on its last date. A single
                            // date is only a closing date when the cell says so.
                            var candidates = dateCandidates(text, todayIso);
                            if (candidates.length > 1) candidate = candidates[candidates.length - 1];
                            else if (candidates.length === 1 && /\b(until|up to|before)\b/i.test(text)) candidate = candidates[0];
                        }
                        syncOnce(cell, candidate ? candidate.iso : null);
                    });
                });
            } else {
                rowCells(table, 'td').forEach(function (cell) {
                    if (isInsideOwnUi(cell)) return;
                    var candidate = findDueDate(textWithoutOwnLabels(cell), todayIso, 'labelledOrSingle');
                    syncOnce(cell, candidate ? candidate.iso : null);
                });
            }
        });
        return count;
    }

    function isEnabled() {
        return !!featureFlags.isFeatureFlagEnabled(featureFlags.FEATURE_DUE_DATE_LABELS_KEY);
    }

    function removeDueDateLabels(root) {
        if (!root) throw new Error('DTUAfterDarkDueDateLabels.removeDueDateLabels needs a root element');
        deepQueryAll('[' + DUE_LABEL_ATTR + ']', root).forEach(function (el) {
            if (el && typeof el.remove === 'function') el.remove();
        });
    }

    function annotateDueDateLabels(root, todayIso) {
        if (!root) throw new Error('DTUAfterDarkDueDateLabels.annotateDueDateLabels needs a root element');
        var today = todayIso || todayCopenhagenIso();
        if (parseIsoDay(today) == null) {
            throw new Error('DTUAfterDarkDueDateLabels.annotateDueDateLabels needs today as YYYY-MM-DD, got: ' + today);
        }
        if (!isEnabled()) {
            removeDueDateLabels(root);
            return 0;
        }
        return annotateAssignments(root, today)
            + annotateContent(root, today)
            + annotateQuizzes(root, today);
    }

    function refreshDueDateLabels(root) {
        var target = root || document.documentElement;
        if (!target) throw new Error('DTUAfterDarkDueDateLabels.refreshDueDateLabels needs a document element');
        return annotateDueDateLabels(target, todayCopenhagenIso());
    }

    var passScheduled = false;
    function schedulePass() {
        if (passScheduled) return;
        passScheduled = true;
        var run = function () {
            passScheduled = false;
            refreshDueDateLabels();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
        else Promise.resolve().then(run);
    }

    function scheduleMidnightRefresh() {
        var parts = dom.copenhagenParts(Date.now());
        var msOfDay = (((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000) + (Date.now() % 1000);
        var msUntilMidnight = DAY_MS - msOfDay + 1000;
        if (msUntilMidnight < 1000) msUntilMidnight = 1000;
        setTimeout(function () {
            refreshDueDateLabels();
            scheduleMidnightRefresh();
        }, msUntilMidnight);
    }

    // Switching the Settings toggle off writes the flag to storage; this listener
    // (and the flag check on every pass) is what takes the labels off again.
    function subscribeFlagChanges() {
        var key = featureFlags.FEATURE_DUE_DATE_LABELS_KEY;
        var onChanged = function (changes, areaName) {
            if (areaName && areaName !== 'local') return;
            if (!changes || !Object.prototype.hasOwnProperty.call(changes, key)) return;
            refreshDueDateLabels();
        };
        var subscribed = false;
        try {
            if (typeof browser !== 'undefined' && browser.storage && browser.storage.onChanged
                && typeof browser.storage.onChanged.addListener === 'function') {
                browser.storage.onChanged.addListener(onChanged);
                subscribed = true;
            }
        } catch (eBrowser) { }
        if (!subscribed) {
            try {
                if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged
                    && typeof chrome.storage.onChanged.addListener === 'function') {
                    chrome.storage.onChanged.addListener(onChanged);
                    subscribed = true;
                }
            } catch (eChrome) { }
        }
        if (!subscribed) {
            throw new Error('darkmode.due-date-labels.js needs browser or chrome storage.onChanged to follow its Settings toggle');
        }
    }

    function start() {
        if (!dom.isTopWindow()) return;
        if (typeof location === 'undefined' || location.hostname !== 'learn.inside.dtu.dk') return;
        refreshDueDateLabels();
        new MutationObserver(schedulePass).observe(document.documentElement, { childList: true, subtree: true });
        document.addEventListener('dtu-after-dark-shadow-attached', schedulePass, true);
        subscribeFlagChanges();
        scheduleMidnightRefresh();
    }

    globalThis.DTUAfterDarkDueDateLabels = {
        annotateDueDateLabels: annotateDueDateLabels,
        removeDueDateLabels: removeDueDateLabels,
        refreshDueDateLabels: refreshDueDateLabels,
        formatDueLabelText: formatDueLabelText,
        findDueDateIso: function (text, todayIso, mode) {
            var candidate = findDueDate(text, todayIso, mode);
            return candidate ? candidate.iso : null;
        },
        dateCandidates: dateCandidates,
        quizColumnKind: quizColumnKind
    };

    start();
})();
