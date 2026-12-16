// Stress tests for course videos and interactive lessons: classification,
// zero/unknown/huge sizes, and never reading video bytes into memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readSource } from './_harness.mjs';

function loadVideo(routes) {
    const calls = [];
    const fetch = async (url, opts = {}) => {
        calls.push({ url: String(url), opts });
        for (const [re, make] of routes) if (re.test(url)) return make(String(url), opts);
        return new Response('nope', { status: 404 });
    };
    const sb = {
        fetch, Response, URL, Map, Promise, Date, Number, String, Uint8Array, Math, Error, encodeURIComponent,
        location: { origin: 'https://learn.inside.dtu.dk' },
        localStorage: { getItem: () => 'csrf' }
    };
    sb.globalThis = sb;
    vm.runInNewContext(readSource('darkmode.lessons-bulk.video.js'), sb);
    return { video: sb.DTUAfterDarkLessonsBulkVideo, calls, sb };
}

const json = (body) => () => new Response(JSON.stringify(body), { status: 200 });
const hosted = { type: 'ContentService', url: 'd2l:brightspace:content:eu-west-1:t:video:c/latest', title: 'Lecture 1' };
const scorm = { type: 'ContentService', url: 'd2l:brightspace:content:eu-west-1:ten:scorm:pkg/latest', title: 'Rise lesson' };

// Invariant 5: hosted videos, SCORM topics and plain file videos are three
// different things and must be recognised apart.
test('holds: hosted videos, SCORM topics and file videos are told apart', () => {
    const { video } = loadVideo([]);
    assert.equal(video.isHostedVideo(hosted), true);
    assert.equal(video.isHostedVideo(scorm), false);
    assert.equal(video.isScorm(scorm), true);
    assert.equal(video.isScorm(hosted), false);
    assert.equal(video.isScorm({ type: 'Link', url: 'https://learn.inside.dtu.dk/d2l/le/content/9/viewContent/1/View' }), false);
    assert.equal(video.isFileVideo({ type: 'File', url: '/content/enforced/9-x/Lecture 1.MP4?download=1' }), true);
    assert.equal(video.isFileVideo({ type: 'File', url: '/content/enforced/9-x/Lecture 1.pdf' }), false);
    assert.equal(video.isFileVideo({ type: 'Link', url: '/content/enforced/9-x/Lecture 1.mp4' }), false);
    assert.equal(video.isVideoUrl('/content/enforced/9-x/Lecture%201.mov#t=5'), true);
    assert.equal(video.isVideoUrl('/content/enforced/9-x/Lecture%201.pdf'), false);
});

// Invariant 5: measuring a video's size uses only headers and cancels the body;
// the video itself must never be read with arrayBuffer/blob/text.
test('holds: video bytes are never read into memory', async () => {
    let read = false;
    let cancelled = false;
    const fakeResponse = {
        ok: true,
        status: 206,
        headers: { get: (name) => (String(name).toLowerCase() === 'content-range' ? 'bytes 0-0/137139650' : null) },
        body: { cancel() { cancelled = true; } },
        arrayBuffer() { read = true; throw new Error('video bytes read with arrayBuffer'); },
        blob() { read = true; throw new Error('video bytes read with blob'); },
        text() { read = true; throw new Error('video bytes read with text'); }
    };
    const { video, sb } = loadVideo([
        [/\/content\/enforced\/9-x\/Lecture%201\.mp4$/, () => fakeResponse]
    ]);
    const clicks = [];
    sb.document = {
        body: { appendChild() {} },
        createElement: () => {
            const a = { style: {}, remove() {}, click() { clicks.push({ href: a.href, download: a.download }); } };
            return a;
        }
    };
    const summary = await video.summarize('9', [
        { topicId: '1', entry: { type: 'File', url: '/content/enforced/9-x/Lecture 1.mp4' } }
    ]);
    assert.deepEqual({ ...summary }, { count: 1, bytes: 137139650, unknown: 0, scorm: 0 });
    assert.equal(cancelled, true, 'the hover-range response body was not cancelled');
    const saved = await video.saveVideo({ url: '/content/enforced/9-x/Lecture 1.mp4', name: 'Lecture 1.mp4' });
    assert.equal(saved.ok, true);
    assert.equal(clicks.length, 1);
    assert.equal(read, false, 'the video body was read into memory');
});

// Invariant 5: unknown and huge sizes are described without NaN or a zero total.
test('holds: unknown and huge video sizes are described sensibly', async () => {
    const { video } = loadVideo([
        [/oauth2\/token$/, json({ access_token: 'tok', expires_at: Date.now() / 1000 + 3600 })],
        [/\/d2l\/api\/hm\/content\/9\/files\/5$/, json({
            properties: {
                allowDownload: true,
                contentServiceEndpoint: 'https://api.eu-west-1.content-service.brightspace.com',
                tenantId: 't',
                contentServiceContentId: 'c'
            }
        })],
        [/revisions\/latest\?/, json({ extension: '.mp4', metadata: { revisionSize: 2400000000 } })]
    ]);
    assert.equal(video.describe({ count: 2, bytes: 0, unknown: 2 }), '2 videos, size unknown');
    assert.equal(video.describe({ count: 1, bytes: 2.4e9, unknown: 1 }), '1 video, over 2.4 GB');
    const summary = await video.summarize('9', [{ topicId: '5', entry: hosted }]);
    assert.deepEqual({ ...summary }, { count: 1, bytes: 2400000000, unknown: 0, scorm: 0 });
    assert.equal(video.describe(summary), '1 video, 2.4 GB');
});
