// Saved Learn drafts (darkmode.learn-drafts.js): storage shape, draft keys,
// editor eligibility, post-button detection and HTML restore sanitising.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadModuleInternals, plain, readSource } from './_harness.mjs';

const DRAFT_NAMES = [
    'buildDraftKey', 'contextParamsFromSearch', 'draftPageKind', 'isExcludedDraftPath',
    'kindLabelForPageKind', 'sanitizeDraftStore', 'upsertDraft', 'removeDraftFromStore',
    'getActiveDraft', 'isEmptyDraftText', 'isEmptyDraftHtml', 'draftTextFromHtml',
    'isPostButtonLabel', 'isRemovedDraftTag', 'isDangerousDraftAttribute', 'sanitizeDraftElement',
    'contextHintFromAncestors', 'shadowAncestorChain', 'stableIdForElement', 'isGeneratedEditorId',
    'surfaceEligibility', 'labelOfButtonLike', 'draftRestoredText', 'htmlFromDraftText',
    'readSurfaceValue', 'writeSurfaceValue', 'putDraft', 'deleteDraft', 'readActiveDraft',
    'clearAllDrafts', 'loadDraftStore'
];

class FakeEvent {
    constructor(type, options) {
        this.type = type;
        this.bubbles = !!(options && options.bubbles);
        this.composed = !!(options && options.composed);
    }
}

function makeApi({ enabled = true, stored = {}, hostname = 'example.invalid', pathname = '/d2l/le/123/discussions/topics/456/' } = {}) {
    const sets = [];
    const storage = {
        getExtensionStorageArea: () => null,
        storageLocalGet: (defaults, cb) => cb(Object.assign({}, defaults, stored)),
        storageLocalSet: (items) => {
            const copy = {};
            Object.keys(items).forEach((key) => { copy[key] = JSON.parse(JSON.stringify(items[key])); });
            sets.push(copy);
            Object.assign(stored, items);
            return Promise.resolve();
        }
    };
    const flags = {
        FEATURE_LEARN_DRAFTS_KEY: 'dtuAfterDarkFeatureLearnDrafts',
        isFeatureFlagEnabled: () => enabled
    };
    const { api } = loadModuleInternals('darkmode.learn-drafts.js', DRAFT_NAMES, {
        DTUAfterDarkStorage: storage,
        DTUAfterDarkFeatureFlags: flags,
        Event: FakeEvent,
        // The test DOM cannot parse HTML: the fake body keeps the string and the fake editor writes it back.
        DOMParser: class { parseFromString(html) { return { body: { querySelectorAll: () => [], tagName: 'BODY', childNodes: [{ html: String(html) }] } }; } },
        location: { hostname, pathname, search: '?ou=123&token=secret-token', href: 'https://example.invalid/' }
    });
    return { api, stored, sets };
}

function fakeEl(attrs = {}, children = []) {
    const el = {
        tagName: 'DIV',
        attrs: { ...attrs },
        children: [...children],
        parentElement: null,
        _removed: false,
        _events: [],
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
        getAttributeNames() { return Object.keys(this.attrs); },
        removeAttribute(name) { delete this.attrs[name]; },
        remove() { this._removed = true; },
        querySelectorAll() { return this.children; },
        dispatchEvent(event) { this._events.push(event); return true; },
        focus() { this._focused = true; }
    };
    children.forEach((child) => { child.parentElement = el; });
    return el;
}

test('a draft key names the page and editor, and never carries other query values', () => {
    const { api } = makeApi();
    const key = api.buildDraftKey({
        pathname: '/d2l/lms/discussions/topics/topic.d2l/',
        search: '?tid=7&token=abc-secret&ou=99&sfr=xyz',
        pageKind: 'discussion', stableId: '', contextHint: 'data-topic-id=7', ordinal: 2, surfaceKind: 'rich'
    });
    assert.equal(key, '/d2l/lms/discussions/topics/topic.d2l|ou=99&tid=7|discussion|editor-2|data-topic-id=7|rich');
    assert.doesNotMatch(key, /abc-secret|xyz|token|sfr/);
    assert.equal(api.contextParamsFromSearch('?OU=5&db=9&sfr=SECRET&grpid=3'), 'db=9&grpid=3&ou=5');
    assert.equal(api.contextParamsFromSearch(''), '');
});

test('page kinds name discussions and assignments, and quiz pages are excluded', () => {
    const { api } = makeApi();
    assert.equal(api.draftPageKind('/d2l/le/123/discussions/topics/456/x'), 'discussion');
    assert.equal(api.draftPageKind('/d2l/lms/dropbox/user/folder_submit_files.d2l'), 'assignment');
    assert.equal(api.draftPageKind('/d2l/le/content/123/viewContent/456'), '');
    assert.equal(api.kindLabelForPageKind('discussion'), 'discussion reply');
    assert.equal(api.kindLabelForPageKind('assignment'), 'assignment comment');
    assert.equal(api.kindLabelForPageKind(''), '');
    assert.equal(api.isExcludedDraftPath('/d2l/lms/quiz/user/attempt.d2l'), true);
    assert.equal(api.isExcludedDraftPath('/d2l/lms/survey/user/attempt/123'), true);
    assert.equal(api.isExcludedDraftPath('/d2l/le/123/discussions/topics/456'), false);
});

test('editor eligibility needs a rich text editor or a discussion or assignment page', () => {
    const { api } = makeApi();
    const base = { excludedPath: false, ownUi: false, disabled: false, readOnly: false, role: '', viaHtmlEditor: false, pageKind: '' };
    assert.equal(api.surfaceEligibility({ ...base, viaHtmlEditor: true }), true);
    assert.equal(api.surfaceEligibility({ ...base, pageKind: 'discussion' }), true);
    assert.equal(api.surfaceEligibility({ ...base, pageKind: 'assignment' }), true);
    assert.equal(api.surfaceEligibility(base), false);
    assert.equal(api.surfaceEligibility({ ...base, viaHtmlEditor: true, excludedPath: true }), false);
    assert.equal(api.surfaceEligibility({ ...base, pageKind: 'discussion', ownUi: true }), false);
    assert.equal(api.surfaceEligibility({ ...base, pageKind: 'discussion', readOnly: true }), false);
    assert.equal(api.surfaceEligibility({ ...base, pageKind: 'discussion', role: 'searchbox' }), false);
});

test('the stored draft list drops expired and invalid entries and keeps the newest twenty', () => {
    const { api } = makeApi();
    const now = 1700000000000;
    const day = 24 * 60 * 60 * 1000;
    const store = {
        fresh: { text: 'hi', html: '', savedAt: now - day, label: 'discussion reply' },
        old: { text: 'gone', html: '', savedAt: now - 31 * day, label: '' },
        broken: { text: 42, savedAt: 'nope' },
        oversize: { text: 'short', html: 'x'.repeat(100001), savedAt: now, label: 'draft label' }
    };
    for (let i = 0; i < 25; i++) {
        store['k' + i] = { text: 't' + i, html: '', savedAt: now - 2 * day - i * 1000, label: '' };
    }
    const clean = plain(api.sanitizeDraftStore(store, now));
    assert.equal(clean.old, undefined);
    assert.equal(clean.broken, undefined);
    assert.equal(clean.oversize.html, '');
    assert.equal(clean.oversize.label, '');
    assert.equal(Object.keys(clean).length, 20);
    assert.equal(clean.k0.text, 't0');
    assert.equal(api.getActiveDraft(store, 'old', now), null);
    assert.deepEqual(plain(api.getActiveDraft(store, 'fresh', now)), store.fresh);
});

test('upsert saves text, an empty upsert removes, and remove drops one key', () => {
    const { api } = makeApi();
    const now = 1700000000000;
    let store = api.upsertDraft({}, 'a', { text: 'hello', html: '<p>hello</p>', label: 'assignment comment' }, now);
    assert.deepEqual(plain(store), { a: { text: 'hello', html: '<p>hello</p>', savedAt: now, label: 'assignment comment' } });
    store = api.upsertDraft(store, 'a', { text: '   ', html: '<p><br></p>', label: '' }, now + 1000);
    assert.deepEqual(plain(store), {});
    store = api.upsertDraft({}, 'a', { text: 'x', html: '', label: '' }, now);
    store = api.upsertDraft(store, 'b', { text: 'y', html: '', label: '' }, now);
    assert.deepEqual(plain(api.removeDraftFromStore(store, 'a', now)), { b: { text: 'y', html: '', savedAt: now, label: '' } });
});

test('empty checks and plain text from rich html', () => {
    const { api } = makeApi();
    assert.equal(api.isEmptyDraftText('  \n '), true);
    assert.equal(api.isEmptyDraftText(''), true);
    assert.equal(api.isEmptyDraftText('x'), false);
    assert.equal(api.isEmptyDraftHtml('<p><br></p>'), true);
    assert.equal(api.isEmptyDraftHtml('<p>&nbsp;</p>'), true);
    assert.equal(api.isEmptyDraftHtml('<img src="shot.png">'), false);
    assert.equal(api.isEmptyDraftHtml('<p>word</p>'), false);
    assert.equal(api.draftTextFromHtml('<p>Hello <b>world</b></p><p>again &amp; again</p>'), 'Hello world\nagain & again');
    assert.equal(api.htmlFromDraftText('a<b>\n\nsecond line'), '<p>a&lt;b&gt;</p><p>second line</p>');
});

test('only post and submit buttons clear a draft, never reply or save draft', () => {
    const { api } = makeApi();
    for (const label of ['Post', 'Submit', 'submit assignment', 'Publish', 'IndSend', '  Post   reply ']) {
        assert.equal(api.isPostButtonLabel(label), true, label);
    }
    for (const label of ['Reply', 'Save Draft', 'Cancel', 'Preview', '']) {
        assert.equal(api.isPostButtonLabel(label), false, label);
    }
    assert.equal(api.labelOfButtonLike({ getAttribute: () => ' Post ', innerText: 'ignored' }), 'Post');
    assert.equal(api.labelOfButtonLike({ getAttribute: () => null, textContent: ' Submit\nassignment ' }), 'Submit assignment');
});

test('restore sanitising removes active elements and script attributes only', () => {
    const { api } = makeApi();
    assert.equal(api.isRemovedDraftTag('SCRIPT'), true);
    assert.equal(api.isRemovedDraftTag('iframe'), true);
    assert.equal(api.isRemovedDraftTag('P'), false);
    assert.equal(api.isDangerousDraftAttribute('onclick', 'go()'), true);
    assert.equal(api.isDangerousDraftAttribute('href', 'javascript:alert(1)'), true);
    assert.equal(api.isDangerousDraftAttribute('href', ' https://example.dk/x'), false);
    assert.equal(api.isDangerousDraftAttribute('src', 'data:image/png;base64,AAAA'), false);
    assert.equal(api.isDangerousDraftAttribute('src', 'data:text/html;base64,AAAA'), true);

    const script = fakeEl(); script.tagName = 'SCRIPT';
    const link = fakeEl({ href: 'javascript:alert(1)', onclick: 'go()', title: 'kept' }); link.tagName = 'A';
    const root = fakeEl({}, [script, link]);
    api.sanitizeDraftElement(root);
    assert.equal(script._removed, true);
    assert.deepEqual(link.attrs, { title: 'kept' });
});

test('ancestor chains climb through shadow hosts before looking for a context hint', () => {
    const { api } = makeApi();
    const outer = fakeEl({ 'data-topic-id': '42' });
    const app = fakeEl();
    outer.parentElement = app;
    app.getRootNode = () => ({});
    const innerTop = fakeEl({ id: 'mce_12' });
    innerTop.getRootNode = () => ({ host: outer });
    const leaf = fakeEl();
    leaf.parentElement = innerTop;

    const chain = api.shadowAncestorChain(leaf);
    assert.equal(chain.length, 3);
    assert.equal(chain[0], innerTop);
    assert.equal(chain[1], outer);
    assert.equal(chain[2], app);
    assert.equal(api.contextHintFromAncestors(chain), 'data-topic-id=42');
    assert.equal(api.contextHintFromAncestors([fakeEl({ id: 'mce_12' })]), '');
    assert.equal(api.contextHintFromAncestors([fakeEl({ id: 'replyBox' })]), 'id=replyBox');
    assert.equal(
        api.contextHintFromAncestors([fakeEl({ id: 'box' }), fakeEl({ 'data-post-id': '9' })]),
        'data-post-id=9'
    );
    assert.equal(api.isGeneratedEditorId('tinymce-1'), true);
    assert.equal(api.stableIdForElement(fakeEl({ id: 'mce_9', name: 'messageText' })), 'messageText');
    assert.equal(api.stableIdForElement(fakeEl({ id: 'replyBox' })), 'replyBox');
    assert.equal(api.stableIdForElement(fakeEl()), '');
});

test('reading and writing editor surfaces, with an input event after a restore', () => {
    const { api } = makeApi();
    const area = { value: 'typed text' };
    assert.deepEqual(plain(api.readSurfaceValue({ el: area, kind: 'textarea' })), { text: 'typed text', html: '' });

    const rich = { innerHTML: '<p>One<br>Two &amp; three</p>', innerText: undefined };
    assert.deepEqual(plain(api.readSurfaceValue({ el: rich, kind: 'rich' })), {
        text: 'One\nTwo & three',
        html: '<p>One<br>Two &amp; three</p>'
    });

    const target = fakeEl();
    target.value = '';
    api.writeSurfaceValue({ el: target, kind: 'textarea' }, { text: 'restored' });
    assert.equal(target.value, 'restored');
    assert.equal(target._events.length, 1);
    assert.equal(target._events[0].type, 'input');
    assert.equal(target._events[0].bubbles, true);

    const editable = fakeEl();
    editable.innerHTML = '';
    editable.replaceChildren = (...nodes) => { editable.innerHTML = nodes.map((n) => n.html).join(''); };
    api.writeSurfaceValue({ el: editable, kind: 'editable' }, { text: 'a<b>\n\nsecond' });
    assert.equal(editable.innerHTML, '<p>a&lt;b&gt;</p><p>second</p>');
});

test('the restored note names the kind and date without quoting the draft', () => {
    const { api } = makeApi();
    assert.equal(
        api.draftRestoredText('discussion reply', '6 Dec 2026'),
        'Restored your unsent discussion reply draft from 6 Dec 2026. Delete the text to discard it.'
    );
    assert.equal(
        api.draftRestoredText('', 'an earlier visit'),
        'Restored your unsent draft from an earlier visit. Delete the text to discard it.'
    );
});

test('drafts round trip through extension storage and deletion clears them', async () => {
    const { api, stored } = makeApi();
    const now = Date.now();
    const saved = await api.putDraft('some-key', { text: 'hi there', html: '<p>hi there</p>', label: 'discussion reply' }, now);
    assert.equal(saved.text, 'hi there');
    assert.deepEqual(plain(stored.dtuAfterDarkLearnDraftsV1['some-key']), {
        text: 'hi there', html: '<p>hi there</p>', savedAt: now, label: 'discussion reply'
    });
    const read = await api.readActiveDraft('some-key');
    assert.equal(read.text, 'hi there');

    await api.putDraft('some-key', { text: '  ', html: '', label: '' }, now + 1);
    assert.equal(await api.readActiveDraft('some-key'), null);

    await api.putDraft('other-key', { text: 'again', html: '', label: '' }, now);
    await api.deleteDraft('other-key');
    assert.equal(await api.readActiveDraft('other-key'), null);

    await api.clearAllDrafts();
    assert.deepEqual(plain(await api.loadDraftStore()), {});
});

test('expired stored drafts load as an empty store', async () => {
    const now = Date.now();
    const { api } = makeApi({
        stored: { dtuAfterDarkLearnDraftsV1: { stale: { text: 'old', html: '', savedAt: now - 31 * 24 * 60 * 60 * 1000, label: '' } } }
    });
    assert.deepEqual(plain(await api.loadDraftStore()), {});
});

test('with Saved Drafts off, loading on DTU Learn clears stored drafts', () => {
    const { sets } = makeApi({ enabled: false, hostname: 'learn.inside.dtu.dk' });
    assert.deepEqual(plain(sets), [{ dtuAfterDarkLearnDraftsV1: {} }]);
});

test('the module fails loudly when the storage namespace is missing', () => {
    assert.throws(
        () => loadModuleInternals('darkmode.learn-drafts.js', DRAFT_NAMES, {
            DTUAfterDarkStorage: undefined,
            DTUAfterDarkFeatureFlags: { FEATURE_LEARN_DRAFTS_KEY: 'x', isFeatureFlagEnabled: () => true },
            location: { hostname: 'example.invalid', pathname: '/', search: '' }
        }),
        /loaded before darkmode\.storage\.js/
    );
});

test('the module loads only in the DTU Learn top-frame group in both manifests', () => {
    for (const name of ['manifest.json', 'manifest_chrome.json']) {
        const manifest = JSON.parse(readSource(name));
        const groups = manifest.content_scripts.filter((group) => (group.js || []).includes('darkmode.learn-drafts.js'));
        assert.equal(groups.length, 1, name);
        assert.deepEqual(groups[0].matches, ['*://learn.inside.dtu.dk/*']);
        assert.equal(groups[0].all_frames, false);
        assert.ok(groups[0].js.indexOf('darkmode.learn-drafts.js') > groups[0].js.indexOf('darkmode.learn-tab-title.js'), name);
    }
});
