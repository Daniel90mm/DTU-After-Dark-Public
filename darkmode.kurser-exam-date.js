// Exam date on kurser.dtu.dk course pages: an "Exam date" row under DTU's
// "Date of examination" row, one line per period the page's catalogue year
// places the course in. Dates come from DTU's exam table through the same
// rules as the Study Planner exam schedule (exam schedule core). When the
// Study Planner has saved a plan snapshot, a course that shares a teaching
// slot with a planned or basket course says so under DTU's Schedule row, and
// one whose exam is on the same day as, or one day from, a planned or basket
// exam says so under its exam line.
(function () {
    'use strict';
    var markExt = globalThis.DTUAfterDarkDom.markExt;

    var EXAM_TABLE_URL = 'https://student.dtu.dk/en/exam/exam-dates';
    var EXAM_LABEL_RE = /^(date of examination|eksamensplacering)$/i;
    var SCHEDULE_LABEL_RE = /^(schedule|skemaplacering)$/i;
    var ROW_ATTR = 'data-dtu-kurser-exam-date';
    var SCHEDULE_LINE_ATTR = 'data-dtu-kurser-plan-schedule';
    var PLAN_STORAGE_KEY = 'dtuAfterDarkPlanV1';

    function getDeps() {
        try { return globalThis.DTUAfterDarkExamScheduleDeps || null; } catch (e0) { return null; }
    }

    function dep(name) {
        var deps = getDeps();
        return deps && typeof deps[name] === 'function' ? deps[name] : null;
    }

    function el(tag, text) {
        var node = markExt(document.createElement(tag));
        if (text != null) node.textContent = text;
        return node;
    }

    function examTableHtml() {
        return new Promise(function (resolve) {
            var send = dep('sendRuntimeMessage');
            if (!send) { resolve(null); return; }
            try { send({ type: 'dtu-exam-table' }, function (res) { resolve(res && res.ok ? res.html : null); }); } catch (e0) { resolve(null); }
        });
    }

    // The plan snapshot the Study Planner page saved (darkmode.studyplan-exam-schedule.js).
    // Null when there is none or it cannot be read: then no fit lines show.
    function readPlanSnapshot() {
        var core = globalThis.DTUAfterDarkExamScheduleCore;
        return new Promise(function (resolve) {
            var get = dep('storageLocalGet');
            if (!get || !core) { resolve(null); return; }
            var defaults = {};
            defaults[PLAN_STORAGE_KEY] = null;
            try {
                get(defaults, function (result) {
                    resolve(core.normalizePlanSnapshot(result && result[PLAN_STORAGE_KEY]));
                });
            } catch (e0) { resolve(null); }
        });
    }

    // A compared course's page through the same cached background service the
    // planner panel uses (24 h cache); null when it could not be read.
    function courseFields(code, volume) {
        return new Promise(function (resolve) {
            var send = dep('sendRuntimeMessage');
            if (!send) { resolve(null); return; }
            try {
                send({ type: 'dtu-course-page', code: code, volume: volume }, function (res) {
                    var core = globalThis.DTUAfterDarkExamScheduleCore;
                    resolve(res && res.ok && core ? core.parseCourseExamFields(res.html) : null);
                });
            } catch (e0) { resolve(null); }
        });
    }

    // The plan courses worth comparing with this page: planned courses in a period this
    // page shows an exam for (or a schedule slot for), and basket courses in the next
    // period of each season they can be taken in that this page shows. The viewed
    // course itself is never a candidate.
    function planCandidates(code, fields, exams, plan, today) {
        var core = globalThis.DTUAfterDarkExamScheduleCore;
        var labels = {};
        (exams || []).forEach(function (e) { labels[e.label] = true; });
        // A slot is shared only in the term this page's catalogue year places the course in.
        var year = fields ? +String(fields.volume || '').slice(0, 4) : NaN;
        var slotLabels = {};
        if (year) (fields ? core.courseScheduleSlots(fields) : []).forEach(function (slot) {
            slotLabels[slot[0] === 'E' ? 'Autumn ' + year : 'Spring ' + (year + 1)] = true;
        });
        var out = [];
        (plan.planned || []).forEach(function (entry) {
            if (entry.code === code) return;
            var label = core.planPeriodLabel(entry);
            if (!labels[label] && !slotLabels[label]) return;
            out.push({
                code: entry.code, kind: 'planned', label: label,
                period: { season: entry.season, year: entry.year, month: entry.month },
                volume: core.academicYearOf(entry)
            });
        });
        (plan.basket || []).forEach(function (entry) {
            if (entry.code === code) return;
            core.basketPeriods(entry.seasons, [], today).forEach(function (period) {
                var label = core.planPeriodLabel(period);
                var summerShown = period.season === 'S' && (exams || []).some(function (e) { return /^(June|July|August) /.test(e.label); });
                if (!labels[label] && !slotLabels[label] && !summerShown) return;
                out.push({
                    code: entry.code, kind: 'basket', label: label, period: period,
                    scheduleSlots: entry.scheduleSlots, volume: core.academicYearOf(period)
                });
            });
        });
        return out;
    }

    // The fit lines for this page, or null when there is no plan to compare with.
    // Each candidate's page is read (cached) and its exam resolved from the same
    // exam table the dates on this page come from, so a moved exam compares at
    // its new day.
    function planFit(code, fields, exams, plan, sections, today) {
        if (!plan || (!plan.planned.length && !plan.basket.length)) return Promise.resolve(null);
        var core = globalThis.DTUAfterDarkExamScheduleCore;
        var candidates = planCandidates(code, fields, exams, plan, today);
        if (!candidates.length) return Promise.resolve(null);
        return Promise.all(candidates.map(function (c) {
            return courseFields(c.code, c.volume).then(function (read) {
                c.fields = read;
                return c;
            });
        })).then(function (read) {
            return core.planFitLines({ code: code, fields: fields, exams: exams }, read, sections, today);
        });
    }

    function afterParse(value) {
        if (document.readyState !== 'loading') return value;
        return new Promise(function (resolve) {
            document.addEventListener('DOMContentLoaded', function () { resolve(value); }, { once: true });
        });
    }

    // Today in Denmark: DTU's exam dates are Danish dates.
    function todayIso() {
        return globalThis.DTUAfterDarkDom.copenhagenDateIso();
    }

    function formatDate(iso) {
        var p = iso.split('-');
        var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
        try { return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch (e0) { return iso; }
    }

    function findLabelRow(labelRe) {
        var labels = document.querySelectorAll('td > label');
        for (var i = 0; i < labels.length; i++) {
            if (labelRe.test(String(labels[i].textContent || '').replace(/\s+/g, ' ').trim())) return labels[i].parentElement.parentElement;
        }
        return null;
    }

    function findExamRow() {
        return findLabelRow(EXAM_LABEL_RE);
    }

    function findScheduleRow() {
        return findLabelRow(SCHEDULE_LABEL_RE);
    }

    function removeKurserExamDate() {
        Array.prototype.forEach.call(document.querySelectorAll('[' + ROW_ATTR + ']'), function (n) { n.remove(); });
        Array.prototype.forEach.call(document.querySelectorAll('[' + SCHEDULE_LINE_ATTR + ']'), function (n) { n.remove(); });
    }

    // The schedule fit lines sit in DTU's own Schedule value cell, under their text.
    function appendScheduleFit(fit) {
        if (!fit || !fit.schedule.length || document.querySelector('[' + SCHEDULE_LINE_ATTR + ']')) return;
        var row = findScheduleRow();
        if (!row) {
            globalThis.DTUAfterDarkWarnMissingAnchor && globalThis.DTUAfterDarkWarnMissingAnchor('Fits your plan', 'Schedule row', function () {
                return !findScheduleRow();
            });
            return;
        }
        var cell = row.children && row.children[1];
        if (!cell) return;
        fit.schedule.forEach(function (text) {
            var div = el('div', text);
            div.setAttribute(SCHEDULE_LINE_ATTR, '');
            div.style.fontWeight = '700';
            cell.appendChild(div);
        });
    }

    function line(text, muted) {
        var div = el('div', text);
        if (muted) div.style.color = 'var(--dtu-cw-muted)';
        return div;
    }

    function capitalise(text) {
        return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    }

    // The visible line holds the date and the period only; where the date comes from,
    // the oral-exam note and DTU's grading deadline sit behind an info button. A slot the
    // "Date of examination" row above already shows (examText) is not named again.
    function fillValue(cell, exams, failed, examText, fit) {
        var layout = globalThis.DTUAfterDarkCourseWidgetsLayout;
        var canTip = !!(layout && typeof layout.makeInfoTip === 'function' && typeof layout.ensureStyles === 'function');
        if (canTip) layout.ensureStyles();
        if (failed) {
            cell.appendChild(line('DTU\'s exam table could not be read'));
        } else if (!exams.length) {
            cell.appendChild(line('No exam period of this catalogue year is in DTU\'s exam table'));
        } else {
            var core = globalThis.DTUAfterDarkExamScheduleCore;
            exams.forEach(function (exam) {
                var r = exam.result;
                var div = line(null);
                div.style.display = 'flex';
                div.style.alignItems = 'center';
                div.style.flexWrap = 'wrap';
                div.style.columnGap = '0.4em';
                var details = [];
                if (r.date) {
                    var date = div.appendChild(el('span', formatDate(r.date)));
                    date.style.fontWeight = '700';
                    div.appendChild(el('span', exam.label)).style.color = 'var(--dtu-cw-muted)';
                    var evidenceSlots = /^[EF]\d/.test(r.evidence || '') ? core.slotCodes(r.evidence) : [];
                    var slotShown = evidenceSlots.length > 0 && core.slotCodes(examText || '').some(function (c) { return evidenceSlots.indexOf(c) >= 0; });
                    if (!slotShown) details.push(capitalise(core.outcomeText(r)).replace(/\.?$/, '.'));
                    else if (core.severalDaysNote(r)) details.push(core.severalDaysNote(r));
                    var grading = core.gradingText(r.grading, todayIso(), formatDate, r.range || r.pageDays ? r.date : null);
                    if (grading) details.push(grading + '.');
                } else if (r.status === 'unconfirmed' && canTip) {
                    div.appendChild(el('span', exam.label + ': not confirmed'));
                    details.push(core.outcomeText(r).replace(/\.?$/, '.'));
                } else {
                    div.appendChild(el('span', exam.label + ': ' + core.outcomeText(r)));
                }
                if (details.length && canTip) {
                    var tip = layout.makeInfoTip(details.join(' '), 'Where this exam date comes from');
                    tip.style.margin = '-4px 0';
                    div.appendChild(tip);
                } else if (details.length) {
                    div.appendChild(el('span', details.join(' '))).style.color = 'var(--dtu-cw-muted)';
                }
                cell.appendChild(div);
                var fitEntry = ((fit && fit.exams) || []).filter(function (e) { return e.label === exam.label; })[0];
                if (fitEntry) fitEntry.lines.forEach(function (text) {
                    var fitLine = line(text);
                    fitLine.style.fontWeight = '700';
                    cell.appendChild(fitLine);
                });
            });
        }
        var foot = line('', true);
        foot.style.fontSize = '12px';
        foot.appendChild(document.createTextNode('Always double-check exam dates with '));
        var link = el('a', 'DTU\'s exam dates');
        link.href = EXAM_TABLE_URL;
        link.target = '_blank';
        link.rel = 'noopener';
        link.style.textDecoration = 'underline'; // a link inside a sentence must not rely on colour alone
        foot.appendChild(link);
        cell.appendChild(foot);
    }

    function insertKurserExamDate() {
        var isTop = dep('isTopWindow');
        var isCoursePage = dep('isKurserCoursePage');
        var isEnabled = dep('isFeatureFlagEnabled');
        var getCode = dep('getKurserCourseCode');
        var deps = getDeps();
        var core = globalThis.DTUAfterDarkExamScheduleCore;
        if (!deps || !core || !isTop || !isTop() || !isCoursePage || !isCoursePage() || !getCode) return;
        if (!isEnabled || !isEnabled(deps.featureStudyplanExamScheduleKey)) {
            removeKurserExamDate();
            return;
        }
        var code = getCode();
        if (!code || document.querySelector('[' + ROW_ATTR + ']')) return;
        var anchor = findExamRow();
        if (!anchor || !anchor.parentNode) {
            globalThis.DTUAfterDarkWarnMissingAnchor && globalThis.DTUAfterDarkWarnMissingAnchor('Exam date', 'Date of examination row', function () {
                return !document.querySelector('[' + ROW_ATTR + ']') && !findExamRow();
            });
            return;
        }
        var row = el('tr');
        row.setAttribute(ROW_ATTR, '');
        var layout = globalThis.DTUAfterDarkCourseWidgetsLayout;
        if (layout && typeof layout.applyTheme === 'function') layout.applyTheme(row);
        var labelCell = row.appendChild(el('td'));
        labelCell.appendChild(el('label', 'Exam date'));
        var valueCell = row.appendChild(el('td'));
        var waiting = valueCell.appendChild(line('Reading DTU\'s exam table', true));
        anchor.parentNode.insertBefore(row, anchor.nextSibling);
        // The page itself holds the exam fields; only DTU's table is fetched (12 h cache)
        // for them. The plan snapshot is read from extension storage, and the plan courses
        // in the periods this page shows are read through the same cached course-page
        // service the planner panel uses.
        // Read the fields once the page is parsed: on a cached visit the row is drawn while the
        // page still loads, before the Date of examination value cell exists (22111, 2026-11-19).
        examTableHtml().then(afterParse).then(function (html) {
            if (!row.isConnected) return;
            var fields = core.parseCourseExamFields(document.body.innerHTML);
            var sections = null;
            try { sections = html ? core.parseExamTable(html).sections : null; } catch (e1) { }
            var exams = sections ? core.coursePageExams(code, fields, sections, todayIso()) : [];
            // A plan that cannot be read must not fail the exam row: the fit lines are
            // simply absent and the dates still show.
            return readPlanSnapshot().then(function (plan) {
                return planFit(code, fields, exams, plan, sections, todayIso());
            }).then(function (fit) {
                if (!row.isConnected) return;
                waiting.remove();
                appendScheduleFit(fit);
                fillValue(valueCell, exams, !sections, fields && fields.examText, fit);
            }, function (err) {
                if (!row.isConnected) return;
                waiting.remove();
                fillValue(valueCell, exams, !sections, fields && fields.examText, null);
                console.warn('[DTU After Dark] Fits your plan lines failed', err);
            });
        }).catch(function (err) {
            // A page shape the reader does not expect must not leave the row on "Reading".
            if (!row.isConnected) return;
            waiting.remove();
            valueCell.textContent = '';
            fillValue(valueCell, [], true);
            console.warn('[DTU After Dark] Exam date row failed', err);
        });
    }

    try {
        globalThis.DTUAfterDarkKurserExamDate = {
            insertKurserExamDate: insertKurserExamDate,
            removeKurserExamDate: removeKurserExamDate
        };
    } catch (eExamDate) { }
})();
