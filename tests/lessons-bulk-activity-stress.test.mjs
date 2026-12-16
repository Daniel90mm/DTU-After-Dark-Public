// Stress tests for course activity in the Lessons download: save-file integrity,
// per-item isolation, pagination, safe saved HTML, and read-only collection.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { extractFunctions, readSource } from './_harness.mjs';

const ORIGIN = 'https://learn.inside.dtu.dk';
const API = '/d2l/api/le/1.100/77';

function loadActivity(fetchImpl = async () => ({ ok: false, status: 404 }), options = {}) {
    const calls = [];
    const sanitize = (name, fallback) => (String(name || '').trim() || fallback).replace(/[<>:"/\\|?*]/g, '_');
    const sandbox = {
        location: { origin: ORIGIN },
        URL, TextEncoder, Promise,
        setTimeout: options.setTimeout || setTimeout,
        clearTimeout,
        Set, Object, Array, String, Number, Date, Math, JSON, encodeURIComponent, decodeURIComponent,
        DTUAfterDarkLessonsBulkState: { runAbort: null },
        DTUAfterDarkLessonsBulkFetch: {
            lessonsBulkFetch: async (url, opts) => {
                const path = String(url).replace(ORIGIN, '');
                calls.push({ path, opts: { ...(opts || {}) } });
                return fetchImpl(path, opts);
            }
        },
        DTUAfterDarkLessonsBulkZip: {
            sanitizeZipEntryName: sanitize,
            isTooLargeForZipEntry: () => false,
            getLessonsBulkZipBaseTitle: () => 'Example course'
        }
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(readSource('darkmode.lessons-bulk.activity.js'), sandbox);
    return { api: sandbox.DTUAfterDarkLessonsBulkActivity, calls };
}

function json(body, status = 200) {
    return {
        ok: status < 400,
        status,
        headers: { get: () => null },
        json: async () => body,
        text: async () => JSON.stringify(body)
    };
}

function page(html, status = 200, headers = {}) {
    return {
        ok: status < 400,
        status,
        headers: { get: (name) => headers[String(name).toLowerCase()] || null },
        text: async () => html
    };
}

function bytesResponse(body, { status = 200, contentType = 'application/octet-stream' } = {}) {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    return {
        ok: status < 400,
        status,
        headers: {
            get(name) {
                const key = String(name).toLowerCase();
                if (key === 'content-length') return String(bytes.length);
                if (key === 'content-type') return contentType;
                return null;
            }
        },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        text: async () => new TextDecoder().decode(bytes)
    };
}

function baseRoutes(more) {
    return {
        '/d2l/api/versions/': json([{ ProductCode: 'le', LatestVersion: '1.100' }, { ProductCode: 'lp', LatestVersion: '1.64' }]),
        '/d2l/api/lp/1.64/users/whoami': json({ Identifier: '555' }),
        ...more
    };
}

// Invariant 4: a failed attachment must cost only that attachment, never replace it
// with D2L's 200 text/html sign-in page. The right behavior is to mark it failed and
// keep the other attachment and the saved page.
test('a sign-in HTML page replaces an attachment file', async () => {
    const routes = baseRoutes({
        [API + '/news/']: json([{
            Id: 1, Title: 'Week 1', StartDate: '2026-09-01T10:00:00Z',
            Attachments: [{ FileId: 11, FileName: 'report.pdf' }, { FileId: 12, FileName: 'ok.pdf' }]
        }]),
        [API + '/news/1/attachments/11']: bytesResponse('<html><body>Please sign in to continue</body></html>', {
            contentType: 'text/html; charset=utf-8'
        }),
        [API + '/news/1/attachments/12']: bytesResponse('%PDF-1.4 ok', { contentType: 'application/pdf' })
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['announcements'], () => {});
    assert.equal(out.entries.find((e) => e.path.endsWith('/report.pdf')), undefined, 'sign-in HTML was saved under report.pdf');
    assert.ok(out.failed.includes('report.pdf'), 'the failed attachment was not reported');
    assert.ok(out.entries.find((e) => e.path.endsWith('/ok.pdf')), 'the other attachment was lost');
    assert.ok(out.entries.find((e) => e.path === 'Announcements/Announcements.html'), 'the saved page was lost');
});

// Invariant 4: one request timing out must cost only that file. The right behavior
// is to mark that attachment failed and still save the announcement page and the
// other attachment.
test('a timeout on one attachment discards the whole activity kind', async () => {
    let timerCalls = 0;
    const routes = baseRoutes({
        [API + '/news/']: json([{
            Id: 1, Title: 'Week 1', StartDate: '2026-09-01T10:00:00Z',
            Attachments: [{ FileId: 11, FileName: 'hang.pdf' }, { FileId: 12, FileName: 'ok.pdf' }]
        }]),
        [API + '/news/1/attachments/12']: bytesResponse('OK')
    });
    const { api } = loadActivity(async (url) => {
        if (url === API + '/news/1/attachments/11') return new Promise(() => {});
        return routes[url] || json(null, 404);
    }, {
        setTimeout(fn) {
            timerCalls++;
            // 1 versions, 2 whoami, 3 news list, 4 the hanging attachment.
            if (timerCalls === 4) queueMicrotask(fn);
            return 0;
        }
    });
    const out = await api.collectCourseActivity('77', ['announcements'], () => {});
    assert.ok(out.entries.some((e) => e.path === 'Announcements/Attachments/ok.pdf'), 'later attachment was discarded');
    assert.ok(out.entries.some((e) => e.path === 'Announcements/Announcements.html'), 'announcement page was discarded');
    assert.ok(out.failed.includes('hang.pdf'), 'the timed-out attachment was not reported');
});

// Invariant 4: a failure on a later quiz list page must cost only that page, not
// the quizzes already read from earlier pages.
test('a failed later quiz page discards quizzes from the first page', async () => {
    const routes = baseRoutes({
        [API + '/quizzes/']: json({
            Objects: [{ QuizId: 5, Name: 'Week 1' }],
            Next: API + '/quizzes/?bookmark=2'
        }),
        [API + '/quizzes/?bookmark=2']: json(null, 500),
        ['/d2l/lms/quizzing/user/quiz_submissions.d2l?qi=5&ou=77']: page('<p>No submissions</p>')
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['quizzes'], () => {});
    assert.ok(out.entries.some((e) => e.path === 'Quizzes/Week 1.html'), 'quizzes from the first page were discarded');
    assert.ok(out.notes.length > 0, 'the failed page was not reported');
});

// Invariant 4: a 403 on the submissions page is not the same as an empty page.
// The saved page must not claim the quiz was not taken.
test('a failed quiz submissions request is saved as not taken', async () => {
    const routes = baseRoutes({
        [API + '/quizzes/']: json({ Objects: [{ QuizId: 5, Name: 'Week 1' }], Next: null }),
        ['/d2l/lms/quizzing/user/quiz_submissions.d2l?qi=5&ou=77']: page('Forbidden', 403)
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['quizzes'], () => {});
    const saved = out.entries.find((e) => e.path === 'Quizzes/Week 1.html');
    const html = saved ? new TextDecoder().decode(saved.bytes) : '';
    assert.ok(!/Not taken/.test(html), 'a failed submissions request was saved as "Not taken"');
});

// Invariant 4: a bare "%" in a D2L viewFile name must not abort the whole
// assignment collection. The right behavior is a safe fallback for that one
// file name and the other assignment still saved.
test('a bare percent in a history filename loses all assignments', async () => {
    const routes = baseRoutes({
        [API + '/dropbox/folders/']: json([{ Id: 1, Name: 'Kit lab' }, { Id: 2, Name: 'Second lab' }]),
        [API + '/dropbox/folders/1/submissions/mysubmissions/']: json(null, 403),
        ['/d2l/lms/dropbox/user/folders_history.d2l?db=1&isprv=0&bp=0&ou=77']: page(
            '<a href="/d2l/common/viewFile.d2lfile/Database/Xy/Kit%200.25W%201%%20Resistor.pdf?ou=77">x</a>'
        ),
        [API + '/dropbox/folders/1/feedback/user/555']: json(null, 403),
        [API + '/dropbox/folders/2/submissions/mysubmissions/']: json([])
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['assignments'], () => {});
    assert.ok(out.entries.some((e) => e.path === 'Assignments/Kit lab/Assignment.html'), 'the first assignment was lost');
    assert.ok(out.entries.some((e) => e.path === 'Assignments/Second lab/Assignment.html'), 'the second assignment was lost');
});

// Invariant 2: a link attachment comes from D2L and must not keep a
// javascript: URL that executes when the saved page is opened offline.
test('an assignment link attachment keeps a javascript URL', async () => {
    const routes = baseRoutes({
        [API + '/dropbox/folders/']: json([{
            Id: 1,
            Name: 'Reading',
            LinkAttachments: [
                { Href: 'javascript:alert(1)', LinkName: 'Reading link' },
                { Href: 'https://learn.inside.dtu.dk/d2l/le/content/77/viewContent/1/View', LinkName: 'Normal link' }
            ]
        }]),
        [API + '/dropbox/folders/1/submissions/mysubmissions/']: json([])
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['assignments'], () => {});
    const saved = out.entries.find((e) => e.path === 'Assignments/Reading/Assignment.html');
    assert.ok(saved, 'assignment page missing');
    const html = new TextDecoder().decode(saved.bytes);
    assert.ok(!/javascript:/i.test(html), 'javascript: link attachment survived into the saved page');
    assert.ok(html.includes('href="https://learn.inside.dtu.dk/d2l/le/content/77/viewContent/1/View"'), 'the normal link was lost');
});

// Invariant 3: collecting activity only issues GET requests and never asks D2L
// to start or resume a quiz.
test('holds: collecting only sends GET requests and never starts a quiz', async () => {
    const routes = baseRoutes({
        [API + '/news/']: json([]),
        [API + '/dropbox/folders/']: json([]),
        [API + '/quizzes/']: json({ Objects: [{ QuizId: 5, Name: 'Week 1' }], Next: null }),
        ['/d2l/lms/quizzing/user/quiz_submissions.d2l?qi=5&ou=77']: page('<p>No submissions</p>'),
        [API + '/discussions/forums/']: json([]),
        [API + '/grades/values/myGradeValues/']: json([])
    });
    const { api, calls } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['announcements', 'assignments', 'quizzes', 'discussions', 'grades'], () => {});
    assert.ok(out.entries.some((e) => e.path === 'Quizzes/Week 1.html'));
    for (const call of calls) {
        assert.ok(!call.opts.method || /^GET$/i.test(call.opts.method), 'non-GET request to ' + call.path);
    }
    assert.ok(!calls.some((c) => /quiz_start|StartQuiz|questions|attempt\//i.test(c.path)), 'a quiz was started or its questions requested');
});

// Invariant 4: a 404 on one attachment costs only that attachment, and the
// remaining attachments and page still save.
test('holds: a 404 attachment costs only that attachment', async () => {
    const routes = baseRoutes({
        [API + '/news/']: json([{
            Id: 1, Title: 'Week 1', StartDate: '2026-09-01T10:00:00Z',
            Attachments: [{ FileId: 11, FileName: 'gone.pdf' }, { FileId: 12, FileName: 'ok.pdf' }]
        }]),
        [API + '/news/1/attachments/12']: bytesResponse('OK')
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['announcements'], () => {});
    assert.ok(out.failed.includes('gone.pdf'));
    assert.ok(out.entries.some((e) => e.path === 'Announcements/Attachments/ok.pdf'));
    assert.ok(out.entries.some((e) => e.path === 'Announcements/Announcements.html'));
});

// Invariant 4: two assignments with the same name and the same attachment name
// must still produce unique ZIP paths and working page links.
test('holds: duplicate assignment and attachment names never collide', async () => {
    const routes = baseRoutes({
        [API + '/dropbox/folders/']: json([{ Id: 1, Name: 'Lab 1' }, { Id: 2, Name: 'Lab 1' }]),
        [API + '/dropbox/folders/1/submissions/mysubmissions/']: json([{
            Entity: { EntityId: 555, EntityType: 'User' },
            Submissions: [{ Id: 40, SubmissionDate: '2026-09-30T10:00:00Z', Files: [{ FileId: 8, FileName: 'report.pdf' }] }],
            Feedback: { Score: 8, Feedback: null, Files: [] }
        }]),
        [API + '/dropbox/folders/1/submissions/40/files/8']: bytesResponse('PDF 1'),
        [API + '/dropbox/folders/2/submissions/mysubmissions/']: json([{
            Entity: { EntityId: 555, EntityType: 'User' },
            Submissions: [{ Id: 41, SubmissionDate: '2026-09-30T10:00:00Z', Files: [{ FileId: 9, FileName: 'report.pdf' }] }],
            Feedback: { Score: 9, Feedback: null, Files: [] }
        }]),
        [API + '/dropbox/folders/2/submissions/41/files/9']: bytesResponse('PDF 2')
    });
    const { api } = loadActivity(async (url) => routes[url] || json(null, 404));
    const out = await api.collectCourseActivity('77', ['assignments'], () => {});
    const paths = out.entries.map((e) => e.path);
    assert.equal(new Set(paths).size, paths.length, 'duplicate ZIP paths: ' + paths.join(', '));
    assert.ok(paths.includes('Assignments/Lab 1/Your submission/report.pdf'));
    assert.ok(paths.includes('Assignments/Lab 1/Your submission/report (1).pdf'));
    assert.ok(paths.includes('Assignments/Lab 1/Assignment.html'));
    assert.ok(paths.includes('Assignments/Lab 1/Assignment (1).html'));
    const second = new TextDecoder().decode(out.entries.find((e) => e.path === 'Assignments/Lab 1/Assignment (1).html').bytes);
    assert.ok(second.includes('href="Your%20submission/report%20(1).pdf"'), second);
});

// Invariant 2: titles and course names are escaped, and the scrubber drops
// event handlers, srcdoc and javascript: URLs while keeping safe attributes.
test('holds: saved-page titles are escaped and active attributes are dropped', () => {
    const { api } = loadActivity();
    const html = api.htmlPage('</title><script>alert(1)</script>', 'Course <b>', '<p>ok</p>', '2026-09-01T10:00:00Z');
    assert.ok(!html.includes('<script>'), 'raw script tag reached the page');
    assert.ok(html.includes('&lt;/title&gt;&lt;script&gt;'), 'title was not escaped');
    assert.ok(html.includes('Course &lt;b&gt;'), 'course name was not escaped');

    const { api: scrubApi } = extractFunctions('darkmode.lessons-bulk.activity.js', ['absUrl', 'scrub'], {
        globals: { location: { origin: ORIGIN } }
    });
    const attrs = [
        { name: 'onclick', value: 'x()' },
        { name: 'href', value: 'javascript:alert(1)' },
        { name: 'srcdoc', value: '<script>x()</script>' },
        { name: 'title', value: 'safe' }
    ];
    const node = {
        get attributes() { return attrs.slice(); },
        removeAttribute(name) {
            const i = attrs.findIndex((a) => a.name === name);
            if (i >= 0) attrs.splice(i, 1);
        },
        setAttribute(name, value) {
            const a = attrs.find((x) => x.name === name);
            if (a) a.value = String(value); else attrs.push({ name, value: String(value) });
        }
    };
    scrubApi.scrub({ ownerDocument: {}, querySelectorAll: (selector) => (selector === '*' ? [node] : []) });
    assert.deepEqual(attrs.map((a) => a.name), ['title']);
});
