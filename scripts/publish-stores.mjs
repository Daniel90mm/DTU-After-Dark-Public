#!/usr/bin/env node
// Uploads a release to the Chrome Web Store and Firefox Add-ons (AMO) and submits it for review.
//
//   node scripts/publish-stores.mjs status
//   node scripts/publish-stores.mjs submit [--store=chrome,firefox] [--notes=FILE] [--go]
//   node scripts/publish-stores.mjs notify
//   node scripts/publish-stores.mjs cancel-chrome <version> --go   (withdraws that version from Chrome review)
//   node scripts/publish-stores.mjs queue-chrome --go   (Chrome zip of manifest.json's version waits for the one in review)
//   node scripts/publish-stores.mjs notify --dry        (what notify and the Chrome queue would do; sends and writes nothing)
//
// notify (run by the user timer dtu-store-watch.timer every 30 min): compares each store's state with the last
// run (~/.local/state/dtu-store-watch.json) and sends Daniel one Telegram message (tg-send) when it changed. A
// rejection also lists the newest store mails (tbmail) so the reason is one tap away.
//
// submit reads dist/release-<version>/dtu-dark-mode-{chrome,firefox}.zip, <version> from manifest.json.
// Without --go it only checks: the zips exist, each zip's manifest has that version, the version is newer than
// what the store has, and the credentials work. With --go it uploads and submits. A submission cannot be taken
// back from here (Chrome: cancel in the dashboard; AMO: disable the version), so run --go only on Daniel's yes.
// --notes: a text file with the release notes shown on AMO (Chrome has no per-version notes).
//
// Credentials, outside the repo (never print them):
//   ~/.config/amo/env                                AMO_JWT_ISSUER, AMO_JWT_SECRET
//   ~/.config/chrome-webstore/service-account.json   Google service account linked in the CWS dashboard
//   ~/.config/chrome-webstore/publisher-id           CWS publisher ID
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const CHROME_ITEM_ID = 'hemonfanogjedclfjhmkhjbkknackiel';
const AMO_GUID = 'dtu-dark-mode@dtu-after-dark';
const AMO_API = 'https://addons.mozilla.org/api/v5/';
const CWS_API = 'https://chromewebstore.googleapis.com/';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOME = os.homedir();

const args = process.argv.slice(2);
const command = args[0];
const opt = (name) => { const a = args.find((x) => x.startsWith('--' + name + '=')); return a ? a.slice(name.length + 3) : null; };
const go = args.includes('--go');
const stores = (opt('store') || 'chrome,firefox').split(',');

function fail(msg) { console.error('FAILED: ' + msg); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// Compares dotted versions: 9.10.0 > 9.3.1.
function newer(a, b) {
    const x = a.split('.').map(Number), y = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
}

async function call(url, init, what) {
    // "fetch failed" (no answer at all) hit two release runs on 2026-12-15 while curl reached both stores: retry twice.
    let res;
    for (let attempt = 1; ; attempt++) {
        try { res = await fetch(url, init); break; } catch (e) {
            if (attempt >= 3) fail(what + ': ' + e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : ''));
            console.log(what + ': ' + e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '') + ', retrying');
            await sleep(5000 * attempt);
        }
    }
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch (e) { body = text; }
    if (!res.ok) fail(what + ': HTTP ' + res.status + ' ' + (typeof body === 'string' ? body : JSON.stringify(body)).slice(0, 800));
    return body;
}

// ----- Firefox (AMO) -----
function amoAuth() {
    const file = path.join(HOME, '.config/amo/env');
    if (!fs.existsSync(file)) fail('missing ' + file);
    const env = Object.fromEntries(fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
    const now = Math.floor(Date.now() / 1000);
    const head = b64url({ alg: 'HS256', typ: 'JWT' });
    const body = b64url({ iss: env.AMO_JWT_ISSUER, jti: crypto.randomUUID(), iat: now, exp: now + 60 });
    const sig = crypto.createHmac('sha256', env.AMO_JWT_SECRET).update(head + '.' + body).digest('base64url');
    return { Authorization: 'JWT ' + head + '.' + body + '.' + sig };
}

async function amoStatus() {
    const v = await call(AMO_API + 'addons/addon/' + AMO_GUID + '/versions/?filter=all_with_unlisted&page_size=3', { headers: amoAuth() }, 'AMO versions');
    return v.results.map((x) => ({ version: x.version, channel: x.channel, status: x.file && x.file.status }));
}

async function amoSubmit(zip, version, notes) {
    const form = new FormData();
    form.append('upload', new Blob([fs.readFileSync(zip)]), path.basename(zip));
    form.append('channel', 'listed');
    let up = await call(AMO_API + 'addons/upload/', { method: 'POST', headers: amoAuth(), body: form }, 'AMO upload');
    for (let i = 0; !up.processed && i < 60; i++) {
        await sleep(5000);
        up = await call(AMO_API + 'addons/upload/' + up.uuid + '/', { headers: amoAuth() }, 'AMO upload status');
    }
    if (!up.processed) fail('AMO validation still running after 5 min; upload ' + up.uuid);
    const v = up.validation || {};
    console.log('firefox: validation ' + (v.errors || 0) + ' errors, ' + (v.warnings || 0) + ' warnings, ' + (v.notices || 0) + ' notices');
    for (const m of (v.messages || []).filter((m) => m.type !== 'notice')) console.log('  ' + m.type + ': ' + m.message + (m.file ? ' (' + m.file + ')' : ''));
    if (!up.valid) fail('AMO says the upload is not valid');
    if (up.version !== version) fail('AMO read version ' + up.version + ', expected ' + version);
    const body = { upload: up.uuid };
    if (notes) body.release_notes = { 'en-US': notes };
    const created = await call(AMO_API + 'addons/addon/' + AMO_GUID + '/versions/', {
        method: 'POST', headers: { ...amoAuth(), 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }, 'AMO create version');
    console.log('firefox: submitted ' + created.version + ', file status ' + (created.file && created.file.status));
}

// ----- Chrome Web Store -----
let cwsToken = null;
async function cwsAuth() {
    if (cwsToken) return cwsToken;
    const file = path.join(HOME, '.config/chrome-webstore/service-account.json');
    if (!fs.existsSync(file)) fail('missing ' + file);
    const sa = JSON.parse(fs.readFileSync(file, 'utf8'));
    const now = Math.floor(Date.now() / 1000);
    const head = b64url({ alg: 'RS256', typ: 'JWT' });
    const body = b64url({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/chromewebstore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 });
    const sig = crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), sa.private_key).toString('base64url');
    const t = await call('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + body + '.' + sig })
    }, 'Google token');
    cwsToken = { Authorization: 'Bearer ' + t.access_token };
    return cwsToken;
}

function cwsItem() {
    const file = path.join(HOME, '.config/chrome-webstore/publisher-id');
    if (!fs.existsSync(file)) fail('missing ' + file);
    return 'publishers/' + fs.readFileSync(file, 'utf8').trim() + '/items/' + CHROME_ITEM_ID;
}

async function cwsStatus() {
    const s = await call(CWS_API + 'v2/' + cwsItem() + ':fetchStatus', { headers: await cwsAuth() }, 'CWS status');
    const rev = (r) => r ? { state: r.state, version: ((r.distributionChannels || [])[0] || {}).crxVersion } : null;
    return { published: rev(s.publishedItemRevisionStatus), submitted: rev(s.submittedItemRevisionStatus), lastUpload: s.lastAsyncUploadState, warned: !!s.warned, takenDown: !!s.takenDown };
}

async function cwsSubmit(zip, version) {
    let up = await call(CWS_API + 'upload/v2/' + cwsItem() + ':upload', {
        method: 'POST', headers: { ...(await cwsAuth()), 'Content-Type': 'application/zip' }, body: fs.readFileSync(zip)
    }, 'CWS upload');
    let state = up.uploadState;
    for (let i = 0; state === 'IN_PROGRESS' && i < 60; i++) {
        await sleep(5000);
        state = (await call(CWS_API + 'v2/' + cwsItem() + ':fetchStatus', { headers: await cwsAuth() }, 'CWS status')).lastAsyncUploadState;
    }
    if (state !== 'SUCCEEDED') fail('CWS upload state ' + state + ' ' + JSON.stringify(up).slice(0, 500));
    if (up.crxVersion && up.crxVersion !== version) fail('CWS read version ' + up.crxVersion + ', expected ' + version);
    console.log('chrome: uploaded ' + (up.crxVersion || version));
    const pub = await call(CWS_API + 'v2/' + cwsItem() + ':publish', {
        method: 'POST', headers: { ...(await cwsAuth()), 'Content-Type': 'application/json' }, body: '{}'
    }, 'CWS publish');
    console.log('chrome: submitted, state ' + pub.state);
    if (pub.warningInfo) console.log('chrome: warnings ' + JSON.stringify(pub.warningInfo));
}

// ----- review watch -----
function storeLine(store, s) {
    if (store === 'chrome') {
        if (s.takenDown) return 'TAKEN DOWN';
        if (s.submitted) return s.submitted.version + ' ' + s.submitted.state + (s.published ? ' (live: ' + s.published.version + ')' : '');
        return s.published ? s.published.version + ' ' + s.published.state + (s.warned ? ' WARNED' : '') : 'nothing published';
    }
    const v = s[0];
    return v ? v.version + ' ' + v.status : 'no versions';
}

// ----- Chrome queue -----
// Chrome takes one version in review at a time. A release made while one is pending queues its Chrome zip here
// (queue-chrome, called by release.mjs --go); notify submits it once the version it waits for is PUBLISHED, and holds it
// (one Telegram) if that version is rejected, cancelled or replaced. The yes for the release covers the queued submit.
const QUEUE_FILE = path.join(HOME, '.local/state/dtu-chrome-queue.json');
const readQueue = () => { try { return JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8')); } catch (e) { return null; } };

async function queueChrome(version) {
    const zip = path.join(ROOT, 'dist', 'release-' + version, 'dtu-dark-mode-chrome.zip');
    if (!fs.existsSync(zip)) fail('missing ' + zip + ' (build the release first)');
    const zipVersion = JSON.parse(execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' })).version;
    if (zipVersion !== version) fail(path.basename(zip) + ' has version ' + zipVersion + ', expected ' + version);
    const s = await cwsStatus();
    if (!s.submitted || s.submitted.state !== 'PENDING_REVIEW') fail('chrome: nothing in review, submit ' + version + ' directly');
    if (!newer(version, s.submitted.version)) fail('chrome: ' + version + ' is not newer than ' + s.submitted.version + ' in review');
    const q = readQueue();
    if (q && q.version !== version) console.log('chrome: replaces queued ' + q.version);
    const entry = { version, zip, sha: crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex'), waitingFor: s.submitted.version, at: new Date().toISOString() };
    if (!go) { console.log('chrome: would queue ' + version + ' behind ' + s.submitted.version + '. Add --go.'); return; }
    fs.mkdirSync(path.dirname(QUEUE_FILE), { recursive: true });
    fs.writeFileSync(QUEUE_FILE, JSON.stringify(entry, null, 1));
    console.log('chrome: queued ' + version + ', submits itself when ' + s.submitted.version + ' is published (dtu-store-watch.timer)');
}

// Returns a line for the Telegram message, or null when nothing happened. dry: say what it would do, change nothing.
async function runQueue(s, dry) {
    const q = readQueue();
    if (!q) return null;
    if (s.submitted && s.submitted.state === 'PENDING_REVIEW') return null;
    const live = s.published && s.published.version;
    if (live === q.waitingFor) {
        if (!fs.existsSync(q.zip) || crypto.createHash('sha256').update(fs.readFileSync(q.zip)).digest('hex') !== q.sha) {
            if (!q.held && !dry) fs.writeFileSync(QUEUE_FILE, JSON.stringify({ ...q, held: 'zip changed or missing' }, null, 1));
            return q.held ? null : 'Chrome: queued ' + q.version + ' NOT submitted: its zip changed or is gone (' + q.zip + ')';
        }
        if (dry) return 'Chrome: would submit queued ' + q.version + ' now';
        await cwsSubmit(q.zip, q.version);
        fs.rmSync(QUEUE_FILE, { force: true });
        return 'Chrome: ' + q.waitingFor + ' is live, queued ' + q.version + ' submitted for review';
    }
    if (q.held) return null;
    const why = s.submitted && s.submitted.version === q.waitingFor ? q.waitingFor + ' is ' + s.submitted.state : 'Chrome shows ' + storeLine('chrome', s);
    if (!dry) fs.writeFileSync(QUEUE_FILE, JSON.stringify({ ...q, held: why }, null, 1));
    return 'Chrome: queued ' + q.version + ' held (' + why + '). Fix, then release again or delete ' + QUEUE_FILE;
}

async function notify() {
    const dry = args.includes('--dry');
    const stateFile = path.join(HOME, '.local/state/dtu-store-watch.json');
    let last = {};
    try { last = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { }
    const chromeStatus = await cwsStatus();
    const now = { chrome: storeLine('chrome', chromeStatus), firefox: storeLine('firefox', await amoStatus()) };
    const changed = Object.keys(now).filter((k) => last[k] !== undefined && last[k] !== now[k]);
    const queued = await runQueue(chromeStatus, dry);
    if (dry) { console.log(JSON.stringify(now) + '\nqueue: ' + (queued || 'nothing to do') + ' (dry: nothing sent or written)'); return; }
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(now));
    console.log(JSON.stringify(now) + (changed.length ? ' changed: ' + changed.join(',') : '') + (queued ? '\n' + queued : ''));
    if (!changed.length && !queued) return;
    let text = 'DTU After Dark store review:\n' + changed.map((k) => k + ': ' + last[k] + ' -> ' + now[k]).join('\n') + (queued ? (changed.length ? '\n' : '') + queued : '');
    if (changed.some((k) => /REJECTED|TAKEN DOWN|WARNED|disabled|rejected/i.test(now[k]))) {
        const mails = ['chrome', 'mozilla'].map((from) => {
            try { return execFileSync('tbmail', ['search', '--from', from, '--since', '3d'], { encoding: 'utf8' }).split('\n').filter((l) => /^\s*\d+ /.test(l)).slice(0, 2).join('\n'); } catch (e) { return ''; }
        }).filter(Boolean).join('\n');
        text += '\nLatest store mails:\n' + (mails || '(none found)');
    }
    execFileSync('tg-send', ['--message', text.replace(/ -> /g, ' to ')]);
}

// ----- main -----
async function main() {
    if (command === 'notify') return notify();
    if (command === 'status') {
        if (stores.includes('chrome')) console.log('chrome:', JSON.stringify(await cwsStatus()));
        if (stores.includes('firefox')) console.log('firefox:', JSON.stringify(await amoStatus()));
        return;
    }
    if (command === 'queue-chrome') return queueChrome(JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version);
    if (command === 'cancel-chrome') {
        const want = args[1];
        const s = await cwsStatus();
        if (!s.submitted || s.submitted.version !== want) fail('chrome: ' + want + ' is not the version in review (' + JSON.stringify(s.submitted) + ')');
        if (!go) { console.log('chrome: would cancel review of ' + want + '. Add --go.'); return; }
        await call(CWS_API + 'v2/' + cwsItem() + ':cancelSubmission', {
            method: 'POST', headers: { ...(await cwsAuth()), 'Content-Type': 'application/json' }, body: '{}'
        }, 'CWS cancelSubmission');
        console.log('chrome: cancelled, now ' + JSON.stringify(await cwsStatus()));
        return;
    }
    if (command !== 'submit') fail('usage: publish-stores.mjs status | submit [--store=chrome,firefox] [--notes=FILE] [--go] | cancel-chrome <version> [--go] | queue-chrome [--go] | notify [--dry]');
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
    const notesFile = opt('notes');
    const notes = notesFile ? fs.readFileSync(notesFile, 'utf8').trim() : null;
    const plan = [];
    for (const store of stores) {
        if (store !== 'chrome' && store !== 'firefox') fail('unknown store ' + store);
        const zip = path.join(ROOT, 'dist', 'release-' + version, 'dtu-dark-mode-' + store + '.zip');
        if (!fs.existsSync(zip)) fail('missing ' + zip + ' (build the release first)');
        const zipVersion = JSON.parse(execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' })).version;
        if (zipVersion !== version) fail(path.basename(zip) + ' has version ' + zipVersion + ', manifest.json has ' + version);
        const sha = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
        if (store === 'chrome') {
            const s = await cwsStatus();
            const have = s.published && s.published.version;
            // A rerun after one store failed: the one that already took this version is skipped.
            if (s.submitted && s.submitted.version === version && s.submitted.state !== 'CANCELLED') { console.log('chrome: ' + version + ' already submitted (' + s.submitted.state + '), skipped'); continue; }
            if (s.submitted && s.submitted.state === 'PENDING_REVIEW') fail('chrome: ' + s.submitted.version + ' is still in review; a new submission would replace it');
            if (!newer(version, have)) fail('chrome: store has ' + have + ', not older than ' + version);
            plan.push({ store, zip, sha, have });
        } else {
            const list = await amoStatus();
            const have = list[0] && list[0].version;
            if (list.some((v) => v.version === version)) { console.log('firefox: ' + version + ' already on AMO, skipped'); continue; }
            if (!newer(version, have)) fail('firefox: AMO has ' + have + ', not older than ' + version);
            plan.push({ store, zip, sha, have });
        }
    }
    for (const p of plan) console.log(p.store + ': ' + p.have + ' then ' + version + ', ' + path.relative(ROOT, p.zip) + ' sha256 ' + p.sha.slice(0, 12));
    if (stores.includes('firefox')) console.log('firefox notes: ' + (notes ? notes.length + ' characters' : 'none (add --notes=FILE)'));
    if (!go) { console.log('dry run: nothing sent. Add --go to upload and submit.'); return; }
    for (const p of plan) {
        if (p.store === 'chrome') await cwsSubmit(p.zip, version);
        else await amoSubmit(p.zip, version, notes);
    }
}

main().catch((e) => fail(e && e.stack || String(e)));
