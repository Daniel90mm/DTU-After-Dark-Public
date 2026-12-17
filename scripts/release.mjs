#!/usr/bin/env node
// Builds, checks, commits and (with --go) submits and pushes a release.
//
//   node scripts/release.mjs <version> [--go]
//
// Before running: write "## Version <version> release notes" in docs/STORE_LISTING.md (store text, plain words)
// and the student notes for <version> in darkmode.settings.whats-new.js (shown under the version in Settings)
// and a changes.md row per change. The tree must be clean on main.
// Without --go: bumps manifest.json, manifest_chrome.json and tests/release-version.test.mjs, builds both zips into
// dist/release-<version>/, runs the unit suite, the public-boundary audit, check-load and the kurser archive replay
// (dark and light, about 4 min), commits "Release <version>", and dry-runs scripts/publish-stores.mjs.
// With --go (only on Daniel's yes for this release): the same, then submits to both stores, pushes origin main,
// and publishes main's tree to the public mirror without the paths in .dtu-dev/release-private-paths.txt.
// Rerun with --go after a dry run: an existing "Release <version>" commit at HEAD is reused, the checks run again.
// Slower checks for big releases (matrix-check, a11y-check, darkreader-check, site-structure) are not run here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync, spawn } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const version = process.argv[2];
const go = process.argv.includes('--go');

function fail(msg) { console.error('RELEASE STOPPED: ' + msg); process.exit(1); }
function step(msg) { console.log('\n== ' + msg); }
function git(args, opts = {}) { return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', ...opts }).trim(); }
function run(cmd, args, opts = {}) {
    const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
    const out = (r.stdout || '') + (r.stderr || '');
    if (r.status !== 0) fail(cmd + ' ' + args.join(' ') + ' exited ' + r.status + '\n' + out.slice(-3000));
    return out;
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const writeFile = (f, s) => fs.writeFileSync(path.join(ROOT, f), s);

if (!/^\d+\.\d+\.\d+$/.test(version || '')) fail('usage: release.mjs <x.y.z> [--go]');
if (git(['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') fail('not on main');
if (git(['status', '--porcelain'])) fail('the tree is not clean:\n' + git(['status', '--short']));

const listing = read('docs/STORE_LISTING.md');
const notesMatch = listing.match(new RegExp('## Version ' + version.replace(/\./g, '\\.') + ' release notes\\n([\\s\\S]*?)(?=\\n## |$)'));
if (!notesMatch || !notesMatch[1].trim()) fail('docs/STORE_LISTING.md has no "## Version ' + version + ' release notes" section');
const notes = notesMatch[1].trim();
// The student sees these in Settings (hover the version); a release without them shows old notes.
if (!new RegExp("'" + version.replace(/\./g, '\\.') + "': \\[").test(read('darkmode.settings.whats-new.js'))) {
    fail('darkmode.settings.whats-new.js has no notes for ' + version + ': add up to 4 short lines a student understands');
}

const current = JSON.parse(read('manifest.json')).version;
// Already bumped: the release commit is at HEAD, or under a fix made while finishing a failed --go run.
// What this release ships: every commit since the last release on the public mirror. Read it before --go: on
// 2026-12-15 a release carried work Daniel had paused for his own review.
if (spawnSync('git', ['-C', ROOT, 'fetch', '-q', 'public'], { timeout: 30000 }).status !== 0) console.log('(could not fetch public: "ships since" uses the last fetched public/main)');
const lastPub = (git(['log', '-1', '--format=%s', 'public/main']).match(/^Release (\d+\.\d+\.\d+)/) || [])[1];
const lastPubCommit = lastPub && git(['log', '-1', '--format=%H', '--grep=^Release ' + lastPub.replace(/\./g, '\\.') + ':', 'main']);
step('ships since ' + (lastPub || '?'));
console.log(lastPubCommit ? git(['log', '--oneline', '--no-merges', lastPubCommit + '..HEAD']) : 'unknown: no "Release ' + lastPub + ':" commit on main');

// Store state first: Chrome takes one version in review at a time, and finding that out after 4.5 min of checks wastes them.
step('stores now');
const storeState = run('node', ['scripts/publish-stores.mjs', 'status']);
const chromeNow = JSON.parse((storeState.match(/^chrome: (.*)$/m) || [])[1] || 'null');
if (!chromeNow) fail('could not read the Chrome state:\n' + storeState.slice(-800));
console.log('chrome: ' + (chromeNow.published ? chromeNow.published.version + ' published' : 'nothing published') + (chromeNow.submitted ? ', ' + chromeNow.submitted.version + ' ' + chromeNow.submitted.state : ''));
// Chrome busy with another version: Firefox and the pushes go now, Chrome's zip is queued and submits itself once
// that version is published (publish-stores.mjs queue-chrome; dtu-store-watch.timer runs the queue and says so).
const chromeQueued = !!(chromeNow.submitted && chromeNow.submitted.state === 'PENDING_REVIEW' && chromeNow.submitted.version !== version);
if (chromeQueued) console.log('chrome: ' + chromeNow.submitted.version + ' is in review, so ' + version + ' will be queued for Chrome; Firefox goes now');

const headIsRelease = git(['log', '-1', '--format=%s']).startsWith('Release ' + version + ':') || current === version;
if (!headIsRelease) {
    step('version ' + current + ' to ' + version);
    for (const f of ['manifest.json', 'manifest_chrome.json']) {
        const s = read(f);
        if (!s.includes('"version": "' + current + '"')) fail(f + ' does not hold version ' + current);
        writeFile(f, s.replace('"version": "' + current + '"', '"version": "' + version + '"'));
    }
    const t = read('tests/release-version.test.mjs');
    const t2 = t.split(current).join(version);
    if (t2 === t) fail('tests/release-version.test.mjs does not name ' + current);
    writeFile('tests/release-version.test.mjs', t2);
} else if (current !== version) fail('HEAD is "Release ' + version + '" but manifest.json says ' + current);

step('build');
run('node', ['scripts/build.mjs']);
const relDir = path.join(ROOT, 'dist', 'release-' + version);
fs.mkdirSync(relDir, { recursive: true });
for (const b of ['chrome', 'firefox']) fs.copyFileSync(path.join(ROOT, 'dist', 'dtu-dark-mode-' + b + '.zip'), path.join(relDir, 'dtu-dark-mode-' + b + '.zip'));
console.log(run('sha256sum', [path.join(relDir, 'dtu-dark-mode-chrome.zip'), path.join(relDir, 'dtu-dark-mode-firefox.zip')]).trim());

// Checks are skipped when they already passed on exactly this tree (working tree, version bump included): a rerun
// after a store or push failure does not wait 4.5 min again. Files outside git (.dtu-dev probes, fixtures) are not
// in the key; after changing those, delete dist/release-<version>/checks-passed.json.
const workTree = (() => {
    const idx = path.join(os.tmpdir(), 'dtu-release-tree-' + process.pid + '.index');
    const env = { ...process.env, GIT_INDEX_FILE: idx };
    execFileSync('git', ['-C', ROOT, 'read-tree', 'HEAD'], { env });
    execFileSync('git', ['-C', ROOT, 'add', '-u'], { env });
    const t = execFileSync('git', ['-C', ROOT, 'write-tree'], { encoding: 'utf8', env }).trim();
    fs.rmSync(idx, { force: true });
    return t;
})();
const passedFile = path.join(relDir, 'checks-passed.json');
const passed = fs.existsSync(passedFile) ? JSON.parse(fs.readFileSync(passedFile, 'utf8')) : null;
if (passed && passed.tree === workTree) {
    step('checks: passed on this tree at ' + passed.at + ', not run again');
    console.log(passed.lines.join('\n'));
} else {
    fs.rmSync(passedFile, { force: true });
    const lines = [];
    const say = (s) => { lines.push(s); console.log(s); };
    step('unit suite');
    const testFiles = fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => 'tests/' + f);
    say(run('node', ['--test', ...testFiles]).match(/ℹ (tests|pass|fail) \d+/g).join(', '));
    step('public-boundary audit');
    say(run('node', ['scripts/audit-public-boundary.mjs']).trim().split('\n').pop());
    step('check-load');
    say(run('node', ['.dtu-dev/check-load.mjs']).trim().split('\n').pop());
    step('kurser archive replay, dark and light');
    // Both modes at once, as the replay's own docs advise (about 4 min instead of 7).
    const replays = ['dark', 'light'].map((mode) => new Promise((resolve) => {
        const p = spawn('node', ['.dtu-dev/replay-kurser-archive.mjs', '--mode=' + mode], { cwd: ROOT });
        const child = { stdout: '', stderr: '', status: null };
        p.stdout.on('data', (d) => { child.stdout = (child.stdout + d).slice(-20000); });
        p.stderr.on('data', (d) => { child.stderr = (child.stderr + d).slice(-20000); });
        p.on('close', (code) => { child.status = code; resolve({ mode, child }); });
    }));
    for (const { mode, child } of await Promise.all(replays)) {
        if (child.status !== 0) fail('replay ' + mode + ' exited ' + child.status + '\n' + (child.stdout + child.stderr).slice(-2000));
        const rows = fs.readFileSync(path.join(ROOT, '.dtu-dev/out/replay-kurser-' + mode + '.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        const errors = rows.filter((r) => r.errors.length).length;
        const light = mode === 'dark' ? rows.filter((r) => (r.light || []).length).length : 0;
        say(mode + ': ' + rows.length + ' pages, ' + errors + ' with errors' + (mode === 'dark' ? ', ' + light + ' with light boxes' : '') + ', course map on ' + rows.filter((r) => r.features.courseMap).length);
        if (errors || light) fail('replay ' + mode + ' found problems: .dtu-dev/out/replay-kurser-' + mode + '.jsonl');
    }
    fs.writeFileSync(passedFile, JSON.stringify({ tree: workTree, at: new Date().toISOString(), lines }, null, 1));
}

if (!headIsRelease) {
    step('commit');
    git(['add', 'manifest.json', 'manifest_chrome.json', 'tests/release-version.test.mjs']);
    if (git(['status', '--porcelain']).split('\n').some((l) => l && !l.startsWith('M  '))) fail('unexpected changes:\n' + git(['status', '--short']));
    git(['commit', '-q', '-m', 'Release ' + version + ': version bump']);
    console.log(git(['log', '--oneline', '-1']));
}

const notesFile = path.join(os.tmpdir(), 'dtu-release-notes-' + version + '.txt');
fs.writeFileSync(notesFile, notes + '\n');
step('stores' + (go ? '' : ' (dry run)'));
console.log(run('node', ['scripts/publish-stores.mjs', 'submit', '--notes=' + notesFile, ...(chromeQueued ? ['--store=firefox'] : []), ...(go ? ['--go'] : [])]).trim());
if (chromeQueued) console.log(run('node', ['scripts/publish-stores.mjs', 'queue-chrome', ...(go ? ['--go'] : [])]).trim());
if (!go) { console.log('\nDry run done. Nothing was sent or pushed. Rerun with --go on Daniel\'s yes.'); process.exit(0); }

step('push origin');
console.log(run('git', ['push', 'origin', 'main']).trim());

step('public mirror');
run('git', ['fetch', 'public']);
const priv = read('.dtu-dev/release-private-paths.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const index = path.join(os.tmpdir(), 'dtu-public-' + process.pid + '.index');
const env = { ...process.env, GIT_INDEX_FILE: index };
run('git', ['read-tree', 'main'], { env });
const tracked = git(['ls-tree', '-r', '--name-only', 'main']).split('\n');
const drop = priv.filter((p) => tracked.includes(p));
if (drop.length) run('git', ['update-index', '--force-remove', ...drop], { env });
const gi = git(['show', 'main:.gitignore']).split('\n').filter((l) => !priv.some((p) => l.trim() === '!/' + p)).join('\n') + '\n';
const giFile = index + '.gitignore';
fs.writeFileSync(giFile, gi);
const blob = git(['hash-object', '-w', giFile]);
run('git', ['update-index', '--cacheinfo', '100644,' + blob + ',.gitignore'], { env });
const tree = execFileSync('git', ['-C', ROOT, 'write-tree'], { encoding: 'utf8', env }).trim();
fs.rmSync(index, { force: true }); fs.rmSync(giFile, { force: true });
const left = git(['ls-tree', '-r', '--name-only', tree]).split('\n').filter((f) => priv.includes(f));
if (left.length) fail('private paths still in the public tree: ' + left.join(', '));
const archive = fs.mkdtempSync(path.join(os.tmpdir(), 'dtu-public-tree-'));
execFileSync('sh', ['-c', 'git -C "$1" archive "$2" | tar -x -C "$3"', 'sh', ROOT, tree, archive]);
const pubTests = spawnSync('node', ['--test', ...fs.readdirSync(path.join(archive, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => 'tests/' + f)], { cwd: archive, encoding: 'utf8', maxBuffer: 1 << 28 });
fs.rmSync(archive, { recursive: true, force: true });
if (pubTests.status !== 0) fail('unit suite fails in the public tree\n' + (pubTests.stdout + pubTests.stderr).slice(-2000));
console.log('public tree tests: ' + (pubTests.stdout.match(/ℹ (pass|fail) \d+/g) || []).join(', '));
const commit = git(['commit-tree', tree, '-p', 'public/main', '-m', 'Release ' + version]);
console.log(run('git', ['push', 'public', commit + ':refs/heads/main']).trim());
run('git', ['fetch', 'public']);
if (git(['rev-parse', 'public/main^{tree}']) !== tree) fail('public/main does not hold the tree that was tested');
console.log('\nRelease ' + version + (chromeQueued ? ' submitted to Firefox, queued for Chrome,' : ' submitted to both stores') + ' and pushed (origin ' + git(['rev-parse', '--short', 'main']) + ', public ' + commit.slice(0, 7) + ').');
console.log('Next: node scripts/publish-stores.mjs status until both reviews pass.');
