import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readSource, loadDom, loadModuleInternals, extractFunctions } from './_harness.mjs';

function loadCore() {
    const sandbox = {};
    sandbox.globalThis = sandbox;
    loadDom(sandbox);
    vm.runInNewContext(readSource('darkmode.ics.js'), sandbox);
    vm.runInNewContext(readSource('darkmode.studyplan-exam-schedule-core.js'), sandbox);
    return sandbox.DTUAfterDarkExamScheduleCore;
}

const core = loadCore();
const plain = (v) => JSON.parse(JSON.stringify(v));
const examHtml = readSource('tests/fixtures/exam-dates-2026-11-07.html');
const pages = JSON.parse(readSource('tests/fixtures/kurser-exam-fields.json'));
const sections = core.parseExamTable(examHtml).sections;
const section = (kind, year) => sections.find((s) => s.kind === kind && s.year === year);

test('exam table sections and rows', () => {
    const winter = section('winter', 2026);
    assert.ok(winter, 'winter 2026 section');
    assert.deepEqual(plain(winter.rows.find((r) => r.date === '2026-12-10')), { date: '2026-12-10', text: 'E2-B', grading: '2027-01-18' });
    assert.equal(winter.rows.find((r) => r.date === '2026-12-06').text, '01001, 01003, 01025, 01034, 01035, 01037');
    const summer = section('summer', 2027);
    assert.deepEqual(plain(summer.rows[0]), { date: '2027-05-13', text: 'F1-A and E1-A', grading: '2027-06-10' });
    assert.ok(section('august', 2026));
    assert.throws(() => core.parseExamTable('<p>nothing</p>'), /exam_table_unreadable/);
});

test('course exam fields in English and Danish', () => {
    const en = core.parseCourseExamFields(pages['02110']);
    assert.equal(en.examText, 'E2B');
    assert.equal(en.name, 'Algorithms and Data Structures 2');
    assert.match(en.durationText, /Written exam/);
    assert.match(core.parseCourseExamFields(pages['02002']).examText, /Special day/);
    const da = core.parseCourseExamFields(pages['02110-da']);
    assert.equal(da.examText, 'E2B');
    assert.match(da.durationText, /Skriftlig/);
});

test('login stub has no fields', () => {
    assert.equal(core.parseCourseExamFields(pages.stub), null);
});

test('planner period headers', () => {
    assert.deepEqual(plain(core.parsePlannerPeriod('13 weeks spring 2027')), { key: '2027-spring', season: 'F', year: 2027 });
    assert.equal(core.parsePlannerPeriod('13 weeks autumn 2026').key, '2026-autumn');
    assert.equal(core.parsePlannerPeriod('13 uger efterår 2026').key, '2026-autumn');
    assert.equal(core.parsePlannerPeriod('13 uger forår 2027').season, 'F');
    assert.deepEqual(plain(core.parsePlannerPeriod('January 2027')), { key: '2027-january', season: 'J', year: 2027 });
    assert.deepEqual(plain(core.parsePlannerPeriod('June/July/August 2027')), { key: '2027-summer', season: 'S', year: 2027 });
    assert.equal(core.parsePlannerPeriod('Juni/Juli/August 2027').key, '2027-summer');
    assert.equal(core.parsePlannerPeriod('Januar 2028').key, '2028-january');
    assert.equal(core.parsePlannerPeriod('Year of study 2026'), null);
});

test('a planner period finds its own exam section', () => {
    assert.match(core.findExamSection(sections, core.parsePlannerPeriod('13 weeks autumn 2026')).title, /^Winter exam December 2026 \S January 2027$/);
    assert.equal(core.findExamSection(sections, core.parsePlannerPeriod('13 weeks spring 2027')).kind, 'summer');
    assert.equal(core.findExamSection(sections, core.parsePlannerPeriod('13 weeks spring 2031')), null);
});

const autumn = core.parsePlannerPeriod('13 weeks autumn 2026');
const spring = core.parsePlannerPeriod('13 weeks spring 2027');
const winterSection = core.findExamSection(sections, autumn);
const summerSection = core.findExamSection(sections, spring);
const fields = (code) => core.parseCourseExamFields(pages[code]);
const written = (examText, name = 'Some course') => ({ examText, assessmentText: 'Written examination', durationText: 'Written exam: 4 hours', name, volume: '2026-2027' });
const resolve = (code, f, section, period) => plain(core.resolveCourseExam(code, f, section, period));

test('a slot code on the course page finds its row', () => {
    const r = resolve('02110', fields('02110'), winterSection, autumn);
    assert.equal(r.status, 'suggested');
    assert.equal(r.date, '2026-12-10');
    assert.equal(r.evidence, 'E2-B');
    assert.equal(r.format, 'written');
    assert.equal(r.range, false);
});

test('a written exam gets the several-days note only when its course page says so (62117, 62276)', () => {
    const plainWritten = resolve('02110', written('E2B'), winterSection, autumn);
    assert.equal(plainWritten.pageDays, undefined);
    assert.equal(core.outcomeText(plainWritten), "slot E2-B in DTU's exam table");
    for (const text of ['E2B, Several days of exam can be occur', 'E2B, If the number of students on the course is so large that the exam cannot be completed on the stipulated examination day, the examination dates will include one or two days before or after']) {
        const r = resolve('02110', written(text), winterSection, autumn);
        assert.equal(r.date, '2026-12-10');
        assert.equal(r.range, false);
        assert.equal(r.pageDays, true);
        assert.equal(core.outcomeText(r), "slot E2-B in DTU's exam table. The course page says the exam may be held on more than one day.");
    }
    const oral = resolve('34034', fields('34034'), winterSection, autumn);
    assert.equal(core.severalDaysNote(oral), 'Oral exams may run over several days.');
    assert.equal(oral.pageDays, undefined);
});

test('a course named in the table uses that row', () => {
    const r = resolve('02002', fields('02002'), winterSection, autumn);
    assert.equal(r.date, '2026-12-21');
    assert.equal(r.evidence, 'named: 02002');
    const physics = resolve('10060', fields('10060'), winterSection, autumn);
    assert.equal(physics.date, '2026-12-22');
    assert.equal(physics.evidence, 'named: 10060');
});

test('several slot codes are narrowed by season', () => {
    const r = resolve('34034', fields('34034'), winterSection, autumn);
    assert.equal(r.date, '2026-12-07');
    assert.equal(r.evidence, 'E1-A');
});

test('spring uses F codes and ignores the E re-exam codes in summer rows', () => {
    const r = resolve('02105', fields('02105'), summerSection, spring);
    assert.equal(r.status, 'suggested');
    assert.equal(r.date, '2027-05-20');
    assert.equal(r.evidence, 'F2-B');
    const autumnCourse = resolve('02110', fields('02110'), summerSection, spring);
    assert.equal(autumnCourse.status, 'unconfirmed');
    assert.equal(autumnCourse.date, null);
});

test('re-exam mentions never count as the course being named', () => {
    assert.equal(resolve('01002', written('Special day'), summerSection, spring).date, '2027-05-14');
    const reExamOnly = resolve('01001', fields('01001'), summerSection, spring);
    assert.equal(reExamOnly.status, 'unconfirmed');
    const danish = { rows: [{ date: '2027-06-24', text: '02402 (reeksamen)' }] };
    assert.equal(resolve('02402', written('Special day'), danish, spring).status, 'unconfirmed');
    const english = { rows: [{ date: '2027-05-22', text: '01002 (re-exam)' }] };
    assert.equal(resolve('01002', written('Special day'), english, spring).status, 'unconfirmed');
});

test('a course listed on two dates is not confirmed', () => {
    const twice = { rows: [{ date: '2027-05-20', text: '02323, 02402' }, { date: '2027-05-26', text: '02323' }] };
    const r = resolve('02323', written('F4A'), twice, spring);
    assert.equal(r.status, 'unconfirmed');
    assert.equal(r.reason, 'listed on two dates');
    assert.equal(r.date, null);
});

test('a re-exam note after a list of courses loses to the row that names the course plainly', () => {
    // DTU's table: "02323, 02402 (reeksamen)" on 24 June is the re-exam of both.
    const r = resolve('02323', written('F4A'), summerSection, spring);
    assert.equal(r.status, 'suggested');
    assert.equal(r.date, '2027-05-26');
});

test('an impossible calendar date is not a date', () => {
    const doc = '<h2>Summer 2027</h2><table><tr><td>Date</td><td>Date of exam</td><td>Grading deadline</td></tr><tr><td>29/2 2027</td><td>34034</td><td></td></tr><tr><td>29/2 2028</td><td>34035</td><td></td></tr></table>';
    const rows = plain(core.parseExamTable(doc).sections[0].rows);
    assert.deepEqual(rows.map((row) => row.date), ['2028-02-29']);
});

test('missing page or unpublished period is not confirmed', () => {
    assert.deepEqual(resolve('02110', null, winterSection, autumn), { status: 'unconfirmed', format: null, date: null, range: false, evidence: null, reason: 'course page for 2026/2027 could not be read' });
    const r = resolve('02110', fields('02110'), null, core.parsePlannerPeriod('13 weeks autumn 2031'));
    assert.equal(r.status, 'unconfirmed');
    assert.equal(r.reason, 'DTU has not published exam dates for this period yet');
});

test('formats: oral is a range, assignments only and teacher-agreed have no date', () => {
    const oral = resolve('34034', fields('34034'), winterSection, autumn);
    assert.equal(oral.format, 'oral');
    assert.equal(oral.range, true);
    const reports = resolve('99999', { examText: '', assessmentText: 'Evaluation of exercises/reports', durationText: '', name: 'Project course', volume: '2026-2027' }, winterSection, autumn);
    assert.equal(reports.status, 'no-exam');
    assert.equal(reports.date, null);
    for (const name of ['Special course in Algorithms', 'Bachelor project', 'Master thesis', 'Specialkursus', 'Bachelorprojekt', 'Kandidatspeciale']) {
        const r = resolve('99998', { examText: '', assessmentText: 'Oral examination', durationText: '', name }, winterSection, autumn);
        assert.equal(r.status, 'teacher', name);
        assert.equal(r.date, null, name);
    }
    const unread = resolve('02110', { examText: 'E2B', assessmentText: 'See course website', durationText: '', name: 'X', volume: '2026-2027' }, winterSection, autumn);
    assert.equal(unread.status, 'suggested');
    assert.equal(unread.format, 'unknown');
});

test('student entries: yours, changed when DTU moved, dropped when the course left', () => {
    const resolved = {
        '02110': plain(core.resolveCourseExam('02110', fields('02110'), winterSection, autumn)),
        '02002': plain(core.resolveCourseExam('02002', fields('02002'), winterSection, autumn)),
        '34034': plain(core.resolveCourseExam('34034', fields('34034'), winterSection, autumn))
    };
    const stored = {
        '02110': { format: 'hand-in', date: '2026-12-12', endDate: null, basis: { date: '2026-12-10', evidence: 'E2-B' } },
        '02002': { format: 'written', date: '2026-12-20', endDate: null, basis: { date: '2026-12-20', evidence: 'named: 02002' } },
        '01005': { format: 'written', date: '2026-12-15', endDate: null, basis: null }
    };
    const rows = plain(core.mergeStudentEntries(resolved, stored));
    const row = (code) => rows.find((r) => r.code === code);
    assert.equal(row('02110').status, 'yours');
    assert.equal(row('02110').format, 'hand-in');
    assert.equal(row('02110').date, '2026-12-12');
    assert.equal(row('02002').status, 'changed');
    assert.equal(row('02002').dtuDate, '2026-12-21');
    assert.equal(row('02002').date, '2026-12-20');
    assert.equal(row('34034').status, 'suggested');
    assert.equal(row('01005'), undefined);
    assert.ok(stored['01005'], 'storage is left alone');
    assert.deepEqual(rows.map((r) => r.code), ['34034', '02110', '02002']);
});

test('a course page states its catalogue year', () => {
    assert.equal(fields('34034').volume, '2026-2027');
    assert.equal(fields('34034-no-year').volume, null);
    assert.equal(core.academicYearOf(autumn), '2026-2027');
    assert.equal(core.academicYearOf(spring), '2026-2027');
    assert.equal(core.academicYearOf(core.parsePlannerPeriod('13 weeks autumn 2027')), '2027-2028');
});

test('a slot code is only trusted from the course page of the period\'s own year', () => {
    const autumn27 = core.parsePlannerPeriod('13 weeks autumn 2027');
    const winter27 = core.findExamSection(sections, autumn27);
    assert.ok(winter27, 'DTU has published winter 2027');
    const r = resolve('34034', fields('34034'), winter27, autumn27);
    assert.equal(r.status, 'unconfirmed');
    assert.equal(r.date, null);
    assert.equal(r.reason, 'the course page describes 2026/2027, not 2027/2028');
    const noYear = resolve('34034', fields('34034-no-year'), winterSection, autumn);
    assert.equal(noYear.status, 'unconfirmed');
    assert.equal(noYear.reason, 'the course page does not say which year it describes');
    assert.equal(resolve('34034', fields('34034'), winterSection, autumn).status, 'suggested');
});

test('a saved entry stays yours when today\'s check could not be made', () => {
    const stored = { '02110': { format: 'written', date: '2026-12-10', endDate: null, basis: { date: '2026-12-10', evidence: 'E2-B' } } };
    const unreadable = { '02110': plain(core.resolveCourseExam('02110', null, winterSection, autumn)) };
    assert.equal(plain(core.mergeStudentEntries(unreadable, stored))[0].status, 'yours');
    const teacher = { '02110': { status: 'teacher', format: null, date: null, range: false, evidence: null, reason: null } };
    assert.equal(plain(core.mergeStudentEntries(teacher, stored))[0].status, 'changed');
});

test('gaps between consecutive exams', () => {
    const at = (code, date, status = 'suggested') => ({ code, status, date });
    assert.deepEqual(plain(core.computeExamGaps([at('a', '2026-12-10'), at('b', '2026-12-11')])), [{ fromCode: 'a', toCode: 'b', days: 1, mark: 'one-day' }]);
    assert.deepEqual(plain(core.computeExamGaps([at('a', '2026-12-10'), at('b', '2026-12-10', 'yours')])), [{ fromCode: 'a', toCode: 'b', days: 0, mark: 'same-day' }]);
    assert.deepEqual(plain(core.computeExamGaps([at('b', '2026-12-14'), { code: 'c', status: 'teacher', date: null }, at('a', '2026-12-10')])), [{ fromCode: 'a', toCode: 'b', days: 4, mark: null }]);
});

test('a gap counts from the last day of a dated range', () => {
    const at = (code, date, endDate = null) => ({ code, status: 'yours', date, endDate });
    assert.deepEqual(plain(core.computeExamGaps([at('a', '2026-12-07', '2026-12-09'), at('b', '2026-12-10')])), [{ fromCode: 'a', toCode: 'b', days: 1, mark: 'one-day' }]);
    // b starts inside a's range: same day, and c is measured from a's end, not b's start.
    assert.deepEqual(plain(core.computeExamGaps([at('a', '2026-12-07', '2026-12-11'), at('b', '2026-12-08'), at('c', '2026-12-14')])), [
        { fromCode: 'a', toCode: 'b', days: 0, mark: 'same-day' },
        { fromCode: 'a', toCode: 'c', days: 3, mark: null }
    ]);
});

function loadUi(send) {
    const sandbox = { Promise, setTimeout, clearTimeout };
    sandbox.globalThis = sandbox;
    sandbox.DTUAfterDarkExamScheduleCore = core;
    sandbox.DTUAfterDarkExamScheduleDeps = { sendRuntimeMessage: send };
    loadDom(sandbox);
    vm.runInNewContext(readSource('darkmode.studyplan-exam-schedule.styles.js'), sandbox);
    vm.runInNewContext(readSource('darkmode.studyplan-exam-schedule.editor.js'), sandbox);
    vm.runInNewContext(readSource('darkmode.studyplan-exam-schedule.js'), sandbox);
    return sandbox.DTUAfterDarkExamSchedule;
}

test('the dialog fails loudly when the styles module is missing', () => {
    assert.throws(() => loadModuleInternals('darkmode.studyplan-exam-schedule.js', ['openPanel'], {
        DTUAfterDarkExamScheduleEditor: { renderEditor: function () {} }
    }), /requires darkmode\.studyplan-exam-schedule\.styles\.js loaded first/);
});

test('the dialog fails loudly when the editor module is missing', () => {
    assert.throws(() => loadModuleInternals('darkmode.studyplan-exam-schedule.js', ['openPanel'], {
        DTUAfterDarkExamScheduleStyles: { CSS: '', applyTheme: function () {} }
    }), /requires darkmode\.studyplan-exam-schedule\.editor\.js loaded first/);
});

test('opening the panel asks for the exam table again, button checks reuse it', async () => {
    let calls = 0;
    const ui = loadUi((msg, reply) => { calls++; reply({ ok: true, html: examHtml, fetchedAt: calls }); });
    await ui.loadExamTable(false);
    await ui.loadExamTable(false);
    assert.equal(calls, 1);
    const fresh = await ui.loadExamTable(true);
    assert.equal(calls, 2);
    assert.equal(fresh.fetchedAt, 2);
    assert.equal((await ui.loadExamTable(false)).fetchedAt, 2);
});

test('the panel carries the disclaimer word for word', () => {
    const ui = readSource('darkmode.studyplan-exam-schedule.js');
    assert.ok(ui.includes("These exam dates are read from DTU's exam table on "));
    assert.ok(ui.includes("They are not your official schedule: DTU can move an exam "));
    assert.ok(ui.includes("Do not rely on this list alone. "));
    assert.ok(ui.includes("Check every date on DTU's exam page and with your teacher. DTU After Dark is not made by DTU. "));
    assert.ok(ui.includes("'https://student.dtu.dk/en/exam/exam-dates'"));
    assert.ok(ui.includes("'dtuAfterDarkExamScheduleV1'"));
});

test('the schedule covers the current and next 13-week periods and the 3-week periods up to them', () => {
    const periods = ['13 weeks autumn 2026', '13 weeks spring 2027', '13 weeks autumn 2027', '13 weeks spring 2028', 'January 2027',
        'June/July/August 2027', 'January 2028', 'June/July/August 2028']
        .map((h) => core.parsePlannerPeriod(h));
    const keys = (today) => plain(core.selectSchedulePeriods(periods, sections, today));
    assert.deepEqual(keys('2026-11-07'), ['2026-autumn', '2027-january', '2027-spring', '2027-summer']);
    assert.deepEqual(keys('2027-02-01'), ['2027-spring', '2027-summer', '2027-autumn', '2028-january']);
    assert.deepEqual(keys('2027-08-25'), ['2027-autumn', '2028-january', '2028-spring', '2028-summer']);
    assert.deepEqual(keys('2026-11-07').filter((k) => /autumn|spring/.test(k)).length, 2);
    assert.deepEqual(plain(core.selectSchedulePeriods(periods, [], '2026-11-07')), []);
});

test('3-week periods find their exam section', () => {
    const jan = core.parsePlannerPeriod('January 2027');
    const sum = core.parsePlannerPeriod('June/July/August 2027');
    assert.match(core.findExamSection(sections, jan).title, /^Winter exam December 2026/);
    assert.equal(core.findExamSection(sections, sum, 6).kind, 'summer');
    assert.equal(core.findExamSection(sections, sum, 8).kind, 'august');
    assert.equal(core.findExamSection(sections, sum, 7), null);
    assert.equal(core.findExamSection(sections, sum), null);
    assert.equal(core.threeWeekMonth(' Juni '), 6);
    assert.equal(core.threeWeekMonth('E1A'), null);
});

test('3-week courses get the last day of their 3 weeks from DTU\'s table', () => {
    const jan = core.parsePlannerPeriod('January 2027');
    const sum = core.parsePlannerPeriod('June/July/August 2027');
    const f = (examText, assessmentText, extra) => Object.assign({ examText, assessmentText, durationText: '', name: 'Some course', volume: '2026-2027' }, extra || {});
    const lastDay = f('The last day of the 3-weeks teaching', 'Oral examination and experiments');
    const r = (code, fields, period, month) => plain(core.resolveThreeWeekExam(code, fields, sections, period, month));
    assert.equal(r('10851', lastDay, jan, 1).date, '2027-01-22');
    assert.equal(r('10851', lastDay, jan, 1).status, 'suggested');
    assert.equal(r('38404', f('The last day of the 3-weeks teaching', 'Written examination'), sum, 8).date, '2027-08-20');
    const june = r('34539', f('The last day of the 3-weeks teaching', 'Written examination'), sum, 6);
    assert.equal(june.date, '2027-06-24', 'the June row also lists re-exams of 02323 and 02402; the 3-week line is its own');
    assert.equal(r('34539', f('Decide with teacher', 'Oral examination'), sum, 6).status, 'teacher');
    assert.equal(r('34539', f('Decide with teacher', 'Evaluation of experiments and reports'), sum, 6).status, 'no-exam');
    assert.match(r('30000', lastDay, sum, 7).reason, /no exam day for July/);
    assert.match(r('30000', lastDay, sum, null).reason, /which 3-week period/);
    assert.equal(r('01037', f('Special day: see the timetable', 'Written examination'), sum, 8).date, '2027-08-20', 'named in the August row');
    assert.match(r('10851', f('The last day of the 3-weeks teaching', 'Oral', { volume: '2025-2026' }), jan, 1).reason, /describes 2025\/2026/);
    assert.match(r('10851', f('January', 'Oral examination'), jan, 1).reason, /does not give the exam day/);
    assert.equal(r('10851', null, jan, 1).status, 'unconfirmed');
});

test('the calendar export writes one all-day event per dated exam', () => {
    const ics = core.buildExamCalendar([
        { uid: '34034-2026-autumn@dtu-after-dark', date: '2026-12-07', summary: 'Exam 34034 Lasers, photonics; oral', description: 'Line one\nline two' },
        { uid: '34051-2027-spring@dtu-after-dark', date: '2027-05-13', endDate: '2027-05-14', summary: 'Exam 34051', description: '' },
        { uid: 'x@dtu-after-dark', date: '2026-12-31', summary: 'New year', description: '' },
        { uid: 'none@dtu-after-dark', date: null, summary: 'No date', description: '' }
    ], '20261110T120000Z');
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20261207\r\nDTEND;VALUE=DATE:20261208\r\n'));
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20270513\r\nDTEND;VALUE=DATE:20270515\r\n'));
    assert.ok(ics.includes('DTEND;VALUE=DATE:20270101\r\n'));
    assert.ok(ics.includes('SUMMARY:Exam 34034 Lasers\\, photonics\\; oral\r\n'));
    assert.ok(ics.includes('DESCRIPTION:Line one\\nline two\r\n'));
    assert.ok(!ics.includes('No date'));
});

test('calendar text escapes semicolons and commas, the UID too', () => {
    const ics = core.buildExamCalendar([{ uid: 'custom:A;B,2026-autumn@dtu-after-dark', date: '2026-12-07', summary: 'Exam 34034; oral', description: 'One; two' }], '20261110T120000Z');
    assert.ok(ics.includes('SUMMARY:Exam 34034\\; oral\r\n'), ics);
    assert.ok(ics.includes('DESCRIPTION:One\\; two\r\n'), ics);
    assert.ok(ics.includes('UID:custom:A\\;B\\,2026-autumn@dtu-after-dark\r\n'), ics);
});

test('calendar lines fold at 75 octets, counting Danish letters as two', () => {
    const ics = core.buildExamCalendar([{ uid: 'u', date: '2026-12-07', summary: 'Æ'.repeat(60), description: '' }], '20261110T120000Z');
    for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
    assert.equal(ics.split('\r\n').filter((l) => l.startsWith('SUMMARY') || l.startsWith(' ')).join('').replace(/^SUMMARY:/, '').replace(/ /g, ''), 'Æ'.repeat(60));
});

test('a saved entry equal to DTU\'s date shows as DTU\'s date', () => {
    const resolved = { '34034': plain(core.resolveCourseExam('34034', fields('34034'), winterSection, autumn)) };
    const r = resolved['34034'];
    const same = { '34034': { format: r.format, date: r.date, endDate: null, basis: { date: r.date, evidence: r.evidence } } };
    assert.equal(plain(core.mergeStudentEntries(resolved, same))[0].status, 'suggested');
    const ranged = { '34034': { format: r.format, date: r.date, endDate: '2026-12-09', basis: { date: r.date, evidence: r.evidence } } };
    assert.equal(plain(core.mergeStudentEntries(resolved, ranged))[0].status, 'yours');
});

test('basket courses are placed in the next period of each season that has not started', () => {
    const shown = ['13 weeks autumn 2026', 'January 2027', '13 weeks spring 2027', 'June/July/August 2027'].map((h) => core.parsePlannerPeriod(h));
    const keys = (seasons, today) => plain(core.basketPeriods(seasons, shown, today)).map((p) => p.key);
    assert.deepEqual(keys(['F', 'E'], '2026-11-10'), ['2027-spring', '2027-autumn']);
    assert.deepEqual(keys(['J'], '2026-11-10'), ['2027-january']);
    assert.deepEqual(keys(['S', 'S'], '2026-11-10'), ['2027-summer']);
    assert.deepEqual(keys(['E'], '2026-05-01'), ['2026-autumn']);
    assert.deepEqual(keys(['X'], '2026-11-10'), []);
    assert.equal(core.periodLabel({ season: 'E', year: 2027 }), '13 weeks autumn 2027');
    assert.equal(core.periodLabel({ season: 'S', year: 2027 }), 'June/July/August 2027');
});

test('nearby exams: same day, one day apart, ranges count every day', () => {
    const planned = [
        { code: 'A', date: '2026-12-07' },
        { code: 'B', date: '2026-12-08' },
        { code: 'C', date: '2026-12-10', endDate: '2026-12-12' },
        { code: 'D', date: '2026-12-20' },
        { code: 'E', date: null }
    ];
    assert.deepEqual(plain(core.nearbyExams({ code: 'X', date: '2026-12-08' }, planned)), [{ code: 'B', days: 0 }, { code: 'A', days: 1 }]);
    assert.deepEqual(plain(core.nearbyExams({ code: 'X', date: '2026-12-13' }, planned)), [{ code: 'C', days: 1 }]);
    assert.deepEqual(plain(core.nearbyExams({ code: 'X', date: '2026-12-11' }, planned)), [{ code: 'C', days: 0 }]);
    assert.deepEqual(plain(core.nearbyExams({ code: 'B', date: '2026-12-08' }, planned)), [{ code: 'A', days: 1 }]);
    assert.deepEqual(plain(core.nearbyExams({ code: 'X', date: null }, planned)), []);
});

test('plan snapshot: planned periods and basket slots, made-up courses and bad entries out', () => {
    const snapshot = core.buildPlanSnapshot([
        { code: '02451', name: 'Intro ML', period: { season: 'E', year: 2026 }, month: null },
        { code: 'custom:Thesis', name: 'Thesis', period: { season: 'F', year: 2027 }, month: null },
        { code: '34539', name: 'June course', season: 'S', year: 2027, month: 6 },
        { code: '99999', name: 'Bad season', season: 'X', year: 2027, month: null },
        { code: '02451', name: 'Intro ML again', season: 'E', year: 2026, month: null }
    ], [
        { code: '02110', name: 'ADS 2', seasons: ['E', 'F', 'E'], slot: 'E3A, F4A' },
        { code: 'bad', name: 'Bad code', seasons: ['E'], slot: 'E1A' }
    ]);
    assert.deepEqual(plain(snapshot), {
        planned: [
            { code: '02451', name: 'Intro ML', season: 'E', year: 2026, month: null },
            { code: '34539', name: 'June course', season: 'S', year: 2027, month: 6 }
        ],
        basket: [{ code: '02110', name: 'ADS 2', seasons: ['E', 'F'], scheduleSlots: ['E3A', 'F4A'] }]
    });
    assert.throws(() => core.buildPlanSnapshot(null, []), /needs planned and basket arrays/);
    assert.deepEqual(plain(core.normalizePlanSnapshot(null)), { planned: [], basket: [] });
    assert.deepEqual(plain(core.normalizePlanSnapshot({ planned: [{ code: '02451', season: 'E', year: '2026' }, { code: 'x' }], basket: 'no' })),
        { planned: [{ code: '02451', name: '', season: 'E', year: 2026, month: null }], basket: [] }, 'corrupt stored entries are skipped, not thrown');
});

test('schedule slots come from the placement lines only', () => {
    const slots = (scheduleText) => plain(core.courseScheduleSlots({ scheduleText, examText: 'E9Z', volume: '2026-2027' }));
    assert.deepEqual(slots('Autumn E2B (Thurs 8-12)'), ['E2B']);
    assert.deepEqual(slots('Autumn E3A (Tues 8-12); Spring F4A (Tues 13-17)'), ['E3A', 'F4A']);
    assert.deepEqual(slots('Autumn E2B (Thurs 8-12); In the August version (course 01037) E1A is covered'), ['E2B'],
        'a slot in a later prose line places nothing, as in coursePageExams');
    assert.deepEqual(slots('June'), []);
    assert.throws(() => core.courseScheduleSlots(null), /needs the course page fields/);
});

test('fits your plan: same slot, and exams on the same day or one day either way', () => {
    const page = (scheduleText, examText) => core.parseCourseExamFields(
        '<h2>2026/2027</h2><table>'
        + '<tr><td><label>Schedule</label></td><td>' + scheduleText + '</td></tr>'
        + '<tr><td><label>Date of examination</label></td><td>' + examText + '</td></tr>'
        + '<tr><td><label>Type of assessment</label></td><td>Written examination</td></tr>'
        + '<tr><td><label>Exam duration</label></td><td>Written exam: 4 hours</td></tr></table>');
    // The viewed course is 02110 itself: Autumn E2B, exam Thu 10 Dec 2026.
    const viewed = { code: '02110', fields: fields('02110'), exams: core.coursePageExams('02110', fields('02110'), sections, '2026-11-11') };
    assert.equal(viewed.exams[0].result.date, '2026-12-10');
    const planned = (code, scheduleText, examText, season = 'E', year = 2026) =>
        ({ code, kind: 'planned', fields: page(scheduleText, examText), period: { season, year } });
    // 02451 in the plan at E2B: same teaching slot and same exam day.
    let fit = core.planFitLines(viewed, [planned('02451', 'Autumn E2B (Thurs 8-12)', 'E2B')], sections, '2026-11-11');
    assert.deepEqual(plain(fit), {
        schedule: ['Same slot as 02451 in your plan.'],
        exams: [{ label: 'Autumn 2026', lines: ['Same day as your 02451 exam.'] }]
    });
    // E3A examines Fri 11 Dec, one day after the viewed exam; E2A on Wed 9 Dec, one day before.
    fit = core.planFitLines(viewed, [
        planned('02451', 'Autumn E3A', 'E3A'),
        planned('99998', 'Autumn E2A', 'E2A'),
        planned('34034', 'Autumn E1A', 'E1A')
    ], sections, '2026-11-11');
    assert.deepEqual(plain(fit.exams), [{
        label: 'Autumn 2026',
        lines: ['Exam 1 day before your 02451 exam.', 'Exam 1 day after your 99998 exam.']
    }], 'E1A on 7 Dec is three days away and gets no line; order is the nearby order');
    assert.deepEqual(plain(fit.schedule), [], 'no shared slot, no schedule line');
    // Basket wording, and the viewed course is never compared with itself.
    fit = core.planFitLines(viewed, [
        planned('02110', 'Autumn E2B', 'E2B'),
        { code: '02451', kind: 'basket', fields: page('Autumn E2B', 'E3A'), period: { season: 'E', year: 2026 } }
    ], sections, '2026-11-11');
    assert.deepEqual(plain(fit.schedule), ['Same slot as 02451 in your basket.']);
    assert.deepEqual(plain(fit.exams), [{ label: 'Autumn 2026', lines: ['Exam 1 day before 02451 in your basket.'] }]);
    // A candidate whose page could not be read: a basket entry still compares by its saved
    // slot text for the schedule line, a planned entry compares by nothing.
    fit = core.planFitLines(viewed, [
        { code: '02451', kind: 'basket', fields: null, scheduleSlots: ['E2B'], period: { season: 'E', year: 2026 } },
        { code: '02002', kind: 'planned', fields: null, scheduleSlots: ['E2B'], period: { season: 'E', year: 2026 } }
    ], sections, '2026-11-11');
    assert.deepEqual(plain(fit), { schedule: ['Same slot as 02451 in your basket.'], exams: [] });
    // The same slot in another year's term is no clash: taken in autumn 2024, or planned
    // for autumn 2027 while the page is the 2026/2027 catalogue.
    fit = core.planFitLines(viewed, [
        planned('02451', 'Autumn E2B', 'E1A', 'E', 2024),
        planned('02452', 'Autumn E2B', 'E1A', 'E', 2027),
        planned('02453', 'Spring F2B', 'F2B', 'F', 2027)
    ], sections, '2026-11-11');
    assert.deepEqual(plain(fit.schedule), [], 'other years and other terms share no slot');
    assert.throws(() => core.planFitLines(null, [], sections, '2026-11-11'), /course being viewed/);
    assert.throws(() => core.planFitLines(viewed, null, sections, '2026-11-11'), /candidate array/);
});

test('fits your plan: a candidate counts only in its planned period', () => {
    const twoTerm = Object.assign({}, fields('02110'), {
        scheduleText: 'Autumn E2A (Mon 8-12); Spring F2A (Mon 8-12)', examText: 'E2A, F2A'
    });
    const viewed = { code: '02110', fields: fields('02110'), exams: core.coursePageExams('02110', fields('02110'), sections, '2026-11-11') };
    // 99999 is planned for spring 2027 (exam 19 May 2027). Its autumn exam on 9 Dec is one day
    // before the viewed 10 Dec exam, but that is not the period it is planned for.
    const spring = { code: '99999', kind: 'planned', fields: twoTerm, period: { season: 'F', year: 2027 } };
    let fit = core.planFitLines(viewed, [spring], sections, '2026-11-11');
    assert.deepEqual(plain(fit.exams), [], 'the autumn exam of a spring-planned course is not compared');
    const autumn = { code: '99999', kind: 'planned', fields: twoTerm, period: { season: 'E', year: 2026 } };
    fit = core.planFitLines(viewed, [autumn], sections, '2026-11-11');
    assert.deepEqual(plain(fit.exams), [{ label: 'Autumn 2026', lines: ['Exam 1 day after your 99999 exam.'] }]);
    assert.equal(core.planPeriodLabel({ season: 'S', year: 2027, month: 6 }), 'June 2027');
    assert.equal(core.planPeriodLabel({ season: 'S', year: 2027, month: null }), null);
    assert.equal(core.planPeriodLabel({ season: 'J', year: 2027 }), 'January 2027');
});

test('fits your plan: a basket course weighed for summer counts at its own month', () => {
    const juneFields = {
        scheduleText: 'June', examText: 'The last day of the 3-weeks teaching',
        assessmentText: 'Written examination', durationText: '', name: 'June course', volume: '2026-2027'
    };
    const viewedExams = core.coursePageExams('34539', juneFields, sections, '2026-11-11');
    assert.deepEqual(plain(viewedExams.map((e) => [e.label, e.result.date])), [['June 2027', '2027-06-24']]);
    const viewed = { code: '34539', fields: juneFields, exams: viewedExams };
    const fit = core.planFitLines(viewed, [
        { code: '99997', kind: 'basket', fields: juneFields, period: { season: 'S', year: 2027 } }
    ], sections, '2026-11-11');
    assert.deepEqual(plain(fit.exams), [{ label: 'June 2027', lines: ['Same day as 99997 in your basket.'] }]);
    assert.deepEqual(plain(fit.schedule), [], 'a 3-week course has no schedule slot to share');
});

test('a basket summer course takes the month its course page places it in', async () => {
    const juneFields = {
        scheduleText: 'June', examText: 'The last day of the 3-weeks teaching',
        assessmentText: 'Written examination', durationText: '', name: 'June course', volume: '2026-2027'
    };
    const period = { key: '2027-summer', season: 'S', year: 2027 };

    // The planner has no month for a summer basket course; the course page does.
    const resolved = plain(core.resolveThreeWeekExam('34539', juneFields, sections, period, null));
    assert.equal(resolved.status, 'suggested');
    assert.equal(resolved.date, '2027-06-24');
    assert.equal(resolved.grading, '2027-07-22');

    const { api } = extractFunctions('darkmode.studyplan-exam-schedule.js', ['loadBasket'], {
        prelude: 'var _state = null;',
        globals: {
            getCore: () => core,
            basketCourses: () => [{ code: '34539', name: 'June course', seasons: ['S'] }],
            todayIso: () => '2026-11-11',
            loadCourseFields: () => Promise.resolve(juneFields),
            refreshRows() { }
        }
    });
    const state = {
        groups: [{ key: '2027-summer', label: 'June/July/August 2027', period }],
        basket: null
    };
    await api.loadBasket(state, { sections });
    assert.equal(state.basket[0].exams[0].key, '2027-summer');
    assert.equal(state.basket[0].exams[0].row.status, 'suggested');
    assert.equal(state.basket[0].exams[0].row.date, '2027-06-24');
    assert.equal(state.basket[0].exams[0].row.grading, '2027-07-22');
});

test('periods after the covered ones are listed for the student\'s own dates', () => {
    const periods = ['13 weeks autumn 2026', 'January 2027', '13 weeks spring 2027', 'June/July/August 2027', '13 weeks autumn 2027',
        'January 2028', '13 weeks spring 2028', '13 weeks autumn 2028']
        .map((h) => core.parsePlannerPeriod(h));
    const covered = plain(core.selectSchedulePeriods(periods, sections, '2026-11-07'));
    assert.deepEqual(plain(core.laterPlannerPeriods(periods, covered, '2026-11-07')),
        ['2027-autumn', '2028-january', '2028-spring', '2028-autumn']);
    // Nothing covered: only periods that have not started.
    assert.deepEqual(plain(core.laterPlannerPeriods(periods, [], '2027-03-01')),
        ['2027-summer', '2027-autumn', '2028-january', '2028-spring', '2028-autumn']);
});

test('a course assessed on reports with a day in the exam period reads as coursework, not an unread format', () => {
    const fields = {
        examText: 'August', name: 'Innovation in Engineering', volume: '2026-2027', durationText: '',
        assessmentText: 'Evaluation of exercises/reports The team presentation on the final day(exam day) is mandatory.'
    };
    const table = { rows: [{ text: '38404', date: '2027-08-20' }] };
    const out = core.resolveCourseExam('38404', fields, table, { key: '2027-spring', season: 'F', year: 2027 });
    assert.deepEqual(plain(out), { status: 'suggested', format: 'hand-in', date: '2027-08-20', range: false, evidence: 'named: 38404', reason: null });
    const oral = core.resolveCourseExam('38404', { ...fields, assessmentText: 'Oral examination and reports' }, table, { key: '2027-spring', season: 'F', year: 2027 });
    assert.equal(oral.format, 'oral');
});

test('a kurser course page gets one exam per period its catalogue year places it in', () => {
    const exams = (key, today = '2026-11-11') => plain(core.coursePageExams(key.slice(0, 5), core.parseCourseExamFields(pages[key]), sections, today))
        .map((e) => [e.label, e.result.status, e.result.date]);
    assert.deepEqual(exams('02110'), [['Autumn 2026', 'suggested', '2026-12-10']]);
    assert.deepEqual(exams('02110-da'), [['Autumn 2026', 'suggested', '2026-12-10']]);
    // 34034 is taught in autumn only ("Autumn E1A"); its "E1A, F1A" lists the spring re-exam, not a second exam.
    assert.deepEqual(exams('34034'), [['Autumn 2026', 'suggested', '2026-12-07']]);
    assert.deepEqual(exams('01001'), [['Autumn 2026', 'suggested', '2026-12-06']]);
    assert.deepEqual(exams('02105'), [['Spring 2027', 'suggested', '2027-05-20']]);
    // An exam section that is over is left out: the page shows next year's dates only once the catalogue moves on.
    assert.deepEqual(exams('02110', '2027-02-01'), []);
    // No page year (login stub, older layout): nothing to place.
    assert.deepEqual(plain(core.coursePageExams('34034', core.parseCourseExamFields(pages['34034-no-year']), sections, '2026-11-11')), []);
    assert.deepEqual(plain(core.coursePageExams('02110', null, sections, '2026-11-11')), []);
});

test('Danish schedule words and 3-week months place a course page', () => {
    const fields = (scheduleText, examText) => ({ examText, scheduleText, assessmentText: 'Skriftlig prøve', durationText: '', name: 'X', volume: '2026-2027' });
    const da = plain(core.coursePageExams('99999', fields('Efterår', 'Eksamen i E3A'), sections, '2026-11-11'));
    assert.deepEqual(da.map((e) => e.label), ['Autumn 2026']);
    const june = plain(core.coursePageExams('99999', fields('Juni', 'Sidste dag i 3-ugers perioden'), sections, '2026-11-11'));
    assert.deepEqual(june.map((e) => [e.label, e.result.status]), [['June 2027', 'suggested']]);
    const july = plain(core.coursePageExams('99999', fields('July', 'Last day of the 3-week period'), sections, '2026-11-11'));
    assert.deepEqual(july.map((e) => [e.label, e.result.status]), [['July 2027', 'unconfirmed']]);
    // Only the placement line counts: 01035's Schedule mentions its August twin course in prose.
    const prose = plain(core.coursePageExams('01035', fields('Autumn E2B (Thurs 8-12); In the August version (course 01037) the full curriculum is covered', 'Special day'), sections, '2026-11-11'));
    assert.deepEqual(prose.map((e) => e.label), ['Autumn 2026']);
});

test('a course page that places the course in no exam period says why, not that DTU\'s table is empty', () => {
    // 168 of 1716 catalogue pages (mostly PhD courses off DTU's normal schedule) say "Decide with teacher".
    const fields = (scheduleText, examText, name = 'X') => ({ examText, scheduleText, assessmentText: 'Report', durationText: '', name, volume: '2026-2027' });
    const row = (f) => plain(core.coursePageExams('99999', f, sections, '2026-11-11')).map((e) => [e.label, e.result.status, core.outcomeText(e.result)]);
    assert.deepEqual(row(fields('[The course is not following DTUs normal Schedule]', 'Decide with teacher')),
        [['2026/2027', 'teacher', 'Per the course page, agree the date with the teacher']]);
    assert.deepEqual(row(fields('', 'Provided by DTU Learn for Life')),
        [['2026/2027', 'unconfirmed', 'Not confirmed: the course page places it in no exam period']]);
    assert.deepEqual(row(fields('', 'Decide with teacher', 'Special course in physics')),
        [['2026/2027', 'teacher', 'Special course, project or thesis']]);
});

test('the archive replay findings: teacher, written format, every placement line, No exam, one exam per spanning course', () => {
    // Found by DeepSeek judging all 1521 Exam date rows of the 2026-11-19 catalogue, each checked by hand.
    const page = (o) => ({ name: 'X', volume: '2026-2027', durationText: '', assessmentText: 'Written examination', scheduleText: '', examText: '', ...o });
    const row = (f) => plain(core.coursePageExams('99999', page(f), sections, '2026-11-11')).map((e) => [e.label, e.result.status, e.result.reason || e.result.format]);
    // A. 02197: "Decide with teacher" and no slot for the season is teacher-agreed, not "no exam slot".
    assert.deepEqual(row({ scheduleText: 'Spring F4A (Tues 13-17)', examText: 'Decide with teacher', assessmentText: 'Oral examination' }),
        [['Spring 2027', 'teacher', 'the course page says to agree the exam date with the teacher']]);
    // B. 22100: the official type decides the format; "an oral group presentation" in the prose does not.
    assert.equal(core.resolveCourseExam('22100', page({ examText: 'E3A', durationText: 'Written exam: 2 hours',
        assessmentText: 'Written examination and exercises; The exam consists of 3 sub-tests: 2. An oral group presentation of the project.' }), null, null).format, 'written');
    assert.equal(core.resolveCourseExam('1', page({ assessmentText: 'Oral examination and reports; Written reports' }), null, null).format, 'oral');
    // C. 02402: every placement line counts, not only the first; prose lines still do not (01035).
    assert.deepEqual(row({ scheduleText: 'Autumn E3A (Tues 8-12); Spring F4A (Tues 13-17)', examText: 'E3A, F4A' }).map((e) => e[0]), ['Autumn 2026', 'Spring 2027']);
    // D. 12231: "No exam" is coursework.
    assert.deepEqual(row({ scheduleText: 'August', examText: 'No exam', assessmentText: 'Evaluation of exercises/reports; Hand in short reports' }), [['August 2027', 'no-exam', 'none']]);
    // 28316: "No exam" but the official type is "Oral examination and reports": the page contradicts itself.
    assert.deepEqual(row({ scheduleText: 'January', examText: 'No exam', assessmentText: 'Oral examination and reports; Each report has an author' }),
        [['January 2027', 'unconfirmed', 'the course page does not give the exam day']]);
    // E. 10033: a course taught over two periods with one exam slot gets no "no exam slot" line for the other.
    assert.deepEqual(row({ scheduleText: 'Autumn E2A (Mon 13-17) and Spring F2A (Mon 13-17)', examText: 'F2A' }).map((e) => e[0]), ['Spring 2027']);
    // F. 02335, 22111: an autumn course lists its re-exam slot ("E2B, F7, ... and F7 for the re-exam", "E4A, F4A, Oral
    // re-exam"). When Schedule names a semester, only Schedule places the course: no invented spring exam.
    assert.deepEqual(row({ scheduleText: 'Autumn E2B (Thurs 8-12)', examText: 'E2B, F7, Regular exam is planned for E2B (and F7 for the; re-exam)' }).map((e) => e[0]), ['Autumn 2026']);
    assert.deepEqual(row({ scheduleText: 'Autumn E4A (Tues 13-17)', examText: 'E4A, F4A, Oral re-exam.' }).map((e) => e[0]), ['Autumn 2026']);
    // G. 10406: taught in spring, but the page gives only the autumn slot. The row names the contradiction.
    const r10406 = row({ scheduleText: 'Spring F5A (Wed 8-12)', examText: 'E5A' });
    assert.deepEqual(r10406.map((e) => [e[0], e[1]]), [['Spring 2027', 'unconfirmed']]);
    assert.match(String(r10406[0][2]), /gives only exam slot E5-A, an autumn slot/);
    // Off the normal schedule, the exam slot still places it (no semester in Schedule).
    assert.deepEqual(row({ scheduleText: '[The course is not following DTUs normal Schedule]', examText: 'E3A' }).map((e) => e[0]), ['Autumn 2026']);
    // ... but keeps it when no period resolves.
    assert.deepEqual(row({ scheduleText: 'Autumn E2A and Spring F2A', examText: 'Special day' }).map((e) => e[0]), ['Autumn 2026', 'Spring 2027']);
});

test('outcome text is shared by the planner and the course page', () => {
    assert.equal(core.outcomeText({ status: 'suggested', evidence: 'E2-B', range: false }), 'slot E2-B in DTU\'s exam table');
    assert.equal(core.outcomeText({ status: 'suggested', evidence: 'named: 02002', range: true }), 'named in DTU\'s exam table. Oral exams may run over several days.');
    assert.equal(core.outcomeText({ status: 'unconfirmed', reason: 'listed on two dates' }), 'Not confirmed: listed on two dates');
    assert.equal(core.outcomeText({ status: 'no-exam' }), 'Assessed on coursework, per the course page');
});

test('a date from a row of DTU\'s exam table carries that row\'s grading deadline', () => {
    const r = resolve('02110', fields('02110'), winterSection, autumn);
    const row = winterSection.rows.find((x) => x.date === r.date);
    assert.ok(row.grading);
    assert.equal(r.grading, row.grading);
    const fmt = (iso) => iso;
    assert.equal(core.gradingText('2027-01-13', '2026-12-01', fmt), "DTU's grading deadline: 2027-01-13");
    assert.equal(core.gradingText('2027-01-13', '2027-01-13', fmt), "DTU's grading deadline: 2027-01-13");
    assert.equal(core.gradingText('2027-01-13', '2027-01-14', fmt), "DTU's grading deadline: 2027-01-13, 1 day ago");
    assert.equal(core.gradingText('2027-01-13', '2027-02-02', fmt), "DTU's grading deadline: 2027-01-13, 20 days ago");
    assert.equal(core.gradingText(undefined, '2027-02-02', fmt), '');
    assert.equal(plain(core.mergeStudentEntries({ '02110': r }, {}))[0].grading, row.grading);
    // A course assessed on coursework has no exam row, so no grading deadline.
    const coursework = plain(core.resolveCourseExam('02110', Object.assign({}, fields('02110'), { assessmentText: 'Reports', durationText: '' }), winterSection, autumn));
    assert.equal(coursework.status, 'no-exam');
    assert.equal(coursework.grading, undefined);
});

test('a grading deadline belongs to the exam day: DTU\'s fixed day, the first oral day named, or the day the student set', () => {
    const sections = [{ rows: [{ date: '2026-12-07', grading: '2027-01-13' }, { date: '2026-12-09', grading: '2027-01-15' }] }];
    assert.deepEqual(plain(core.gradingForRow({ status: 'suggested', format: 'written', date: '2026-12-07', range: false, grading: '2027-01-13' }, sections)), { grading: '2027-01-13', day: null });
    assert.deepEqual(plain(core.gradingForRow({ status: 'suggested', format: 'oral', date: '2026-12-07', range: true, grading: '2027-01-13' }, sections)), { grading: '2027-01-13', day: '2026-12-07' });
    assert.deepEqual(plain(core.gradingForRow({ status: 'yours', format: 'oral', date: '2026-12-09', endDate: null }, sections)), { grading: '2027-01-15', day: '2026-12-09' });
    assert.deepEqual(plain(core.gradingForRow({ status: 'yours', format: 'oral', date: '2026-12-07', endDate: '2026-12-09' }, sections)), { grading: '2027-01-15', day: '2026-12-09' });
    assert.equal(core.gradingForRow({ status: 'yours', format: 'oral', date: '2026-12-08' }, sections), null, 'a day DTU lists no deadline for gets none');
    assert.equal(core.gradingForRow({ status: 'suggested', format: 'hand-in', date: '2026-12-07', grading: '2027-01-13' }, sections), null);
    assert.equal(core.gradingText('2027-01-13', '2026-12-01', (d) => d, '2026-12-07'), "DTU's grading deadline for an exam on 2026-12-07: 2027-01-13");
});

test('the grading watch keeps held exams after the planner moves on, and the planner\'s rows win', () => {
    const stored = [
        { code: '02110', exam: '2026-12-10', grading: '2027-01-18' },
        { code: '01005', exam: '2027-05-20', grading: '2027-06-20' },
        { code: '10020', exam: '2026-01-10', grading: '2026-02-10' }
    ];
    const current = [{ code: '01005', exam: '2027-05-21', grading: '2027-06-21' }, { code: '02402', exam: '2027-05-25', grading: '2027-06-25' }];
    const merged = plain(core.mergeGradingWatch(stored, current, '2027-02-01'));
    assert.deepEqual(merged.map((e) => e.code + ' ' + e.exam), ['02110 2026-12-10', '01005 2027-05-21', '02402 2027-05-25'],
        'held 02110 kept, 01005 replaced by the planner, 10020 dropped 200+ days past its deadline');
});

test('a failed exam schedule button insert does not block the next try', async () => {
    let loads = 0, failPlace = true;
    const warnings = [];
    const { api } = extractFunctions('darkmode.studyplan-exam-schedule.js', ['insertStudyplanExamScheduleButtons'], {
        prelude: 'var _inserting = false;',
        globals: {
            clearOldExamClusterKeys() {},
            getDeps: () => ({ featureStudyplanExamScheduleKey: 'k' }),
            getCore: () => ({ selectSchedulePeriods: () => ['E26'] }),
            dep: (name) => ({ isTopWindow: () => true, isFeatureFlagEnabled: () => true })[name],
            removeStudyplanExamSchedule() {},
            savePlanSnapshot() {},
            plannerPeriodTables: () => [{ period: { key: 'E26' } }],
            loadExamTable: () => { loads++; return Promise.resolve({ sections: [] }); },
            scheduleButtonPlace: () => { if (failPlace) throw new Error('planner changed'); return null; },
            todayIso: () => '2026-11-22',
            document: { body: {}, querySelector: () => null },
            console: { warn: (...a) => warnings.push(a.join(' ')) }
        }
    });
    api.insertStudyplanExamScheduleButtons();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    assert.equal(warnings.length, 1);
    failPlace = false;
    api.insertStudyplanExamScheduleButtons();
    assert.equal(loads, 2);
});

test('the planner page saves its plan snapshot for kurser, only when it changes', () => {
    const writes = [];
    let basket = [{ code: '02110', name: 'ADS 2', seasons: ['E'], slot: 'E3A' }];
    const tables = [
        { table: { courses: [{ code: '02451', name: 'Intro ML', month: null }, { code: 'custom:Thesis', name: 'Thesis', month: null }] }, period: { season: 'E', year: 2026 } },
        { table: { courses: [{ code: '34539', name: 'June course', month: 6 }] }, period: { season: 'S', year: 2027 } }
    ];
    const { api } = extractFunctions('darkmode.studyplan-exam-schedule.js', ['savePlanSnapshot'], {
        prelude: "var _lastPlanText = null;\nvar PLAN_STORAGE_KEY = 'dtuAfterDarkPlanV1';",
        globals: {
            getCore: () => core,
            basketCourses: () => basket,
            plannedCourses: (table) => table.courses,
            isCustom: (code) => String(code).indexOf('custom:') === 0,
            dep: (name) => ({ storageLocalSet: (items) => writes.push(items) })[name]
        }
    });
    api.savePlanSnapshot(tables);
    assert.deepEqual(plain(writes), [{
        dtuAfterDarkPlanV1: {
            planned: [
                { code: '02451', name: 'Intro ML', season: 'E', year: 2026, month: null },
                { code: '34539', name: 'June course', season: 'S', year: 2027, month: 6 }
            ],
            basket: [{ code: '02110', name: 'ADS 2', seasons: ['E'], scheduleSlots: ['E3A'] }]
        }
    }], 'custom planner courses are left out');
    api.savePlanSnapshot(tables);
    assert.equal(writes.length, 1, 'an unchanged plan is not written again');
    basket = null;
    api.savePlanSnapshot(tables);
    assert.equal(writes.length, 1, 'a basket box that is not there yet does not erase the snapshot');
    basket = [{ code: '02110', name: 'ADS 2', seasons: ['F'], slot: 'F3A' }];
    api.savePlanSnapshot(tables);
    assert.equal(writes.length, 2, 'a changed basket is written');
});

// ===== Kurser exam date fit lines, on a fake page =====

class PlanFitElement {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.parentNode = null;
        this.attributes = {};
        this.style = {};
        this._text = '';
        this._root = false;
        this.innerHTML = '';
    }
    get parentElement() { return this.parentNode; }
    get textContent() {
        let text = this._text;
        this.children.forEach((c) => { if (c.textContent) text += (text ? ' ' : '') + c.textContent; });
        return text;
    }
    set textContent(value) {
        this._text = String(value == null ? '' : value);
        this.children.forEach((c) => { c.parentNode = null; });
        this.children = [];
    }
    get isConnected() {
        let node = this;
        while (node.parentNode) node = node.parentNode;
        return !!node._root;
    }
    get nextSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.children;
        return siblings[siblings.indexOf(this) + 1] || null;
    }
    appendChild(child) {
        if (child.parentNode) child.remove();
        child.parentNode = this;
        this.children.push(child);
        return child;
    }
    insertBefore(node, ref) {
        if (node.parentNode) node.remove();
        node.parentNode = this;
        const at = ref ? this.children.indexOf(ref) : -1;
        if (at < 0) this.children.push(node); else this.children.splice(at, 0, node);
        return node;
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; }
    remove() {
        if (!this.parentNode) return;
        const siblings = this.parentNode.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentNode = null;
    }
}

function planFitMatches(element, selector) {
    if (selector === 'td > label') return element.tagName === 'label' && element.parentNode && element.parentNode.tagName === 'td';
    const attr = /^\[(.+)\]$/.exec(selector);
    if (attr) return element.getAttribute(attr[1]) !== null;
    return element.tagName === selector;
}

class PlanFitDocument {
    constructor() {
        this.documentElement = new PlanFitElement('html');
        this.documentElement._root = true;
        this.head = new PlanFitElement('head');
        this.body = new PlanFitElement('body');
        this.readyState = 'complete';
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
    }
    createElement(tagName) { return new PlanFitElement(tagName); }
    createTextNode(text) { const node = new PlanFitElement('#text'); node._text = String(text); return node; }
    querySelectorAll(selector) {
        const found = [];
        const visit = (element) => {
            if (planFitMatches(element, selector)) found.push(element);
            element.children.forEach(visit);
        };
        visit(this.documentElement);
        return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function planFitCoursePage(schedule, exam) {
    return '<h2>2026/2027</h2><table>'
        + '<tr><td><label>Schedule</label></td><td>' + schedule + '</td></tr>'
        + '<tr><td><label>Date of examination</label></td><td>' + exam + '</td></tr>'
        + '<tr><td><label>Type of assessment</label></td><td>Written examination</td></tr>'
        + '<tr><td><label>Exam duration</label></td><td>Written exam: 4 hours</td></tr></table>';
}

function loadKurserPlanFit({ plan = null, candidates = {}, code = '02110', html = null } = {}) {
    const document = new PlanFitDocument();
    const table = document.createElement('table');
    const body = document.createElement('tbody');
    table.appendChild(body);
    document.body.appendChild(table);
    const rows = {};
    [['Schedule', 'Autumn E2B (Thurs 8-12)'], ['Date of examination', 'E2B']].forEach(([label, value]) => {
        const tr = document.createElement('tr');
        const labelCell = document.createElement('td');
        const lab = document.createElement('label');
        lab.textContent = label;
        labelCell.appendChild(lab);
        const valueCell = document.createElement('td');
        valueCell.textContent = value;
        tr.appendChild(labelCell);
        tr.appendChild(valueCell);
        body.appendChild(tr);
        rows[label] = tr;
    });
    document.body.innerHTML = html || pages[code];
    let enabled = true;
    const sent = [];
    const deps = {
        isTopWindow: () => true,
        isKurserCoursePage: () => true,
        isFeatureFlagEnabled: () => enabled,
        getKurserCourseCode: () => code,
        featureStudyplanExamScheduleKey: 'examSchedule',
        sendRuntimeMessage: (message, reply) => {
            sent.push(message);
            if (message.type === 'dtu-exam-table') reply({ ok: true, html: examHtml });
            else if (message.type === 'dtu-course-page') reply(candidates[message.code] ? { ok: true, html: candidates[message.code] } : { ok: false, error: 'fetch_failed' });
            else reply({ ok: false });
        },
        storageLocalGet: (defaults, reply) => reply(Object.assign({}, defaults, { dtuAfterDarkPlanV1: plan })),
        storageLocalSet: () => {}
    };
    const { api, context } = loadModuleInternals('darkmode.kurser-exam-date.js', ['insertKurserExamDate', 'removeKurserExamDate'], {
        document, Intl, DTUAfterDarkExamScheduleCore: core, DTUAfterDarkExamScheduleDeps: deps
    });
    context.DTUAfterDarkDom.copenhagenDateIso = () => '2026-11-11';
    return { api, document, rows, sent, setEnabled: (value) => { enabled = value; } };
}

async function flushPlanFit() {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

test('kurser page: same slot under Schedule, same exam day under Exam date', async () => {
    const env = loadKurserPlanFit({
        plan: { planned: [{ code: '02451', name: 'Intro ML', season: 'E', year: 2026, month: null }], basket: [] },
        candidates: { '02451': planFitCoursePage('Autumn E2B (Thurs 8-12)', 'E2B') }
    });
    env.api.insertKurserExamDate();
    await flushPlanFit();
    assert.match(env.rows.Schedule.children[1].textContent, /Same slot as 02451 in your plan\./);
    const examRow = env.document.querySelector('[data-dtu-kurser-exam-date]');
    assert.ok(examRow, 'exam date row inserted');
    assert.match(examRow.children[1].textContent, /10 Dec 2026/);
    assert.match(examRow.children[1].textContent, /Same day as your 02451 exam\./);
    assert.deepEqual(env.sent.filter((m) => m.type === 'dtu-course-page').map((m) => [m.code, m.volume]), [['02451', '2026-2027']]);
    env.setEnabled(false);
    env.api.insertKurserExamDate();
    assert.equal(env.document.querySelector('[data-dtu-kurser-exam-date]'), null, 'switching the feature off removes the exam row');
    assert.doesNotMatch(env.rows.Schedule.children[1].textContent, /Same slot as/, 'and the schedule fit line');
});

test('kurser page: a basket course in the next spring counts for a spring course', async () => {
    const env = loadKurserPlanFit({
        code: '02105',
        plan: { planned: [], basket: [{ code: '99998', name: 'Basket course', seasons: ['F'], scheduleSlots: ['F2B'] }] },
        candidates: { '99998': planFitCoursePage('Spring F2B (Thurs 8-12)', 'F2B') }
    });
    env.api.insertKurserExamDate();
    await flushPlanFit();
    assert.match(env.rows.Schedule.children[1].textContent, /Same slot as 99998 in your basket\./);
    const examRow = env.document.querySelector('[data-dtu-kurser-exam-date]');
    assert.match(examRow.children[1].textContent, /Same day as 99998 in your basket\./);
});

test('kurser page without a saved plan reads no course pages and shows no fit lines', async () => {
    const env = loadKurserPlanFit({ plan: null });
    env.api.insertKurserExamDate();
    await flushPlanFit();
    const examRow = env.document.querySelector('[data-dtu-kurser-exam-date]');
    assert.ok(examRow, 'exam date row still inserted');
    assert.match(examRow.children[1].textContent, /10 Dec 2026/);
    assert.doesNotMatch(env.rows.Schedule.children[1].textContent, /Same slot as/);
    assert.equal(env.sent.filter((m) => m.type === 'dtu-course-page').length, 0);
});
