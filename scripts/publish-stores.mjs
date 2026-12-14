#!/usr/bin/env node
// Uploads a release to the Chrome Web Store and Firefox Add-ons (AMO) and submits it for review.
//
//   node scripts/publish-stores.mjs status
//   node scripts/publish-stores.mjs submit [--store=chrome,firefox] [--notes=FILE] [--go]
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
    const res = await fetch(url, init);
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

// ----- main -----
async function main() {
    if (command === 'status') {
        if (stores.includes('chrome')) console.log('chrome:', JSON.stringify(await cwsStatus()));
        if (stores.includes('firefox')) console.log('firefox:', JSON.stringify(await amoStatus()));
        return;
    }
    if (command !== 'submit') fail('usage: publish-stores.mjs status | submit [--store=chrome,firefox] [--notes=FILE] [--go]');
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
            if (s.submitted && s.submitted.state === 'PENDING_REVIEW') fail('chrome: ' + s.submitted.version + ' is still in review; a new submission would replace it');
            if (!newer(version, have)) fail('chrome: store has ' + have + ', not older than ' + version);
            plan.push({ store, zip, sha, have });
        } else {
            const list = await amoStatus();
            const have = list[0] && list[0].version;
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
