import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('darkmode.campusnet-gpa.course-suggest.js', ROOT), 'utf8'), sandbox);
const api = sandbox.DTUAfterDarkCourseSuggest;
// Arrays from the vm realm compare by value only after a copy into this one.
const matchCourses = (...a) => Array.from(api.matchCourses(...a));
const toCourseList = (d) => Array.from(api.toCourseList(d));
const data = JSON.parse(fs.readFileSync(new URL('course-map-data.json', ROOT), 'utf8'));
const courses = toCourseList(data);

test('the catalogue gives ECTS for current courses and leaves out older ones', () => {
    assert.ok(courses.length > 1500);
    assert.ok(courses.every((c) => !data.courses[c.code].y));
    assert.equal(courses.find((c) => c.code === '01001').ects, 10); // Mathematics 1a, kurser.dtu.dk 2026/2027
    assert.ok(courses.filter((c) => c.ects != null).length / courses.length > 0.99);
});

test('a course number shows the courses whose number starts with it', () => {
    const hits = matchCourses(courses, '0211', 'code');
    assert.ok(hits.length > 0 && hits.length <= 8);
    assert.ok(hits.every((c) => c.code.startsWith('0211')));
    assert.deepEqual(hits.map((c) => c.code), [...hits.map((c) => c.code)].sort());
    assert.deepEqual(matchCourses(courses, '02110', 'code').map((c) => c.code), ['02110']);
    assert.deepEqual(matchCourses(courses, '  ', 'code'), []);
    // Numbers that start with letters are kurser courses too.
    assert.deepEqual(matchCourses(courses, 'ku00', 'code').map((c) => c.code), ['KU002', 'KU003', 'KU004', 'KU005', 'KU006']);
    assert.equal(matchCourses(courses, 'KU002', 'code')[0].ects, 10);
    assert.ok(matchCourses(courses, '41b', 'code').every((c) => c.code.startsWith('41B')));
});

test('a name finds courses holding every typed word, best start first', () => {
    const hits = matchCourses(courses, 'algorithms data', 'name');
    assert.ok(hits.some((c) => c.code === '02110'));
    assert.ok(hits.every((c) => c.lower.includes('algorithms') && c.lower.includes('data')));
    const intro = matchCourses(courses, 'introduction to artificial', 'name');
    assert.equal(intro[0].code, '02180');
    assert.deepEqual(matchCourses(courses, 'zzzqqq', 'name'), []);
});
