// Saved drafts for DTU Learn discussion replies and assignment comments.
// Text typed into a rich text editor (the d2l-htmleditor TinyMCE iframe, or a
// contenteditable or textarea inside that editor) or into a plain textarea or
// contenteditable on a discussion or assignment page is kept in extension
// storage on this device only. It is never sent anywhere, it is offered back
// put back at once, with a quiet "Restored your unsent draft" line, when the same editor is empty again (for
// example after the D2L session timed out and the student signed back in),
// and it is deleted when the text is posted, when the editor is emptied by
// hand, when the saved draft is discarded, when Saved Drafts is switched
// off, or 30 days after it was saved. The offer never shows the draft text.
(function () {
    'use strict';

    var __dom = globalThis.DTUAfterDarkDom;
    if (!__dom) throw new Error('darkmode.learn-drafts.js loaded before darkmode.dom.js');
    var markExt = __dom.markExt;
    var deepQueryAll = __dom.deepQueryAll;
    var formatReadDate = __dom.formatReadDate;
    var isTopWindow = __dom.isTopWindow;
    if (typeof deepQueryAll !== 'function' || typeof formatReadDate !== 'function'
        || typeof isTopWindow !== 'function') {
        throw new Error('darkmode.dom.js must expose deepQueryAll, formatReadDate and isTopWindow for darkmode.learn-drafts.js');
    }
    var __storage = globalThis.DTUAfterDarkStorage;
    if (!__storage) throw new Error('darkmode.learn-drafts.js loaded before darkmode.storage.js');
    var storageLocalGet = __storage.storageLocalGet;
    var storageLocalSet = __storage.storageLocalSet;
    if (typeof storageLocalGet !== 'function' || typeof storageLocalSet !== 'function') {
        throw new Error('darkmode.storage.js must expose storageLocalGet and storageLocalSet for darkmode.learn-drafts.js');
    }
    var __flags = globalThis.DTUAfterDarkFeatureFlags;
    if (!__flags) throw new Error('darkmode.learn-drafts.js loaded before darkmode.feature-flags.js');
    var FEATURE_LEARN_DRAFTS_KEY = __flags.FEATURE_LEARN_DRAFTS_KEY;
    var isFeatureFlagEnabled = __flags.isFeatureFlagEnabled;
    if (typeof FEATURE_LEARN_DRAFTS_KEY !== 'string' || !FEATURE_LEARN_DRAFTS_KEY
        || typeof isFeatureFlagEnabled !== 'function') {
        throw new Error('darkmode.feature-flags.js must expose FEATURE_LEARN_DRAFTS_KEY and isFeatureFlagEnabled for darkmode.learn-drafts.js');
    }

    var DRAFTS_STORAGE_KEY = 'dtuAfterDarkLearnDraftsV1';
    var MAX_DRAFT_AGE_MS = 30 * 24 * 60 * 60 * 1000;
    var MAX_DRAFTS = 20;
    var MAX_DRAFT_TEXT_CHARS = 100000;
    var MAX_DRAFT_HTML_CHARS = 100000;
    var SAVE_DEBOUNCE_MS = 400;
    var PASS_DEBOUNCE_MS = 150;
    var POST_RECHECK_MS = 1500;
    // Query parameters that name the discussion topic or assignment folder on
    // legacy D2L pages, where the ids live in the address and not the path.
    // Anything else (session values included) never enters a draft key.
    var CONTEXT_PARAMS = { ou: true, oid: true, tid: true, fid: true, db: true, grpid: true };
    var REMOVED_DRAFT_TAGS = {
        SCRIPT: true, STYLE: true, IFRAME: true, OBJECT: true, EMBED: true, FORM: true,
        INPUT: true, BUTTON: true, SELECT: true, TEXTAREA: true, LINK: true, META: true,
        BASE: true, TITLE: true, FRAME: true, FRAMESET: true, APPLET: true
    };
    var POST_BUTTON_LABELS = {
        post: true, submit: true, publish: true, send: true,
        'submit assignment': true, 'save and post': true, 'post reply': true,
        indsend: true
    };
    var CONTEXT_HINT_ATTRS = ['data-post-id', 'data-topic-id', 'data-forum-id', 'data-folder-id', 'data-id'];

    function draftsEnabled() {
        return !!isFeatureFlagEnabled(FEATURE_LEARN_DRAFTS_KEY);
    }

    function isEmptyDraftText(text) {
        return !String(text == null ? '' : text).replace(/\s/g, '');
    }

    function decodeDraftEntities(text) {
        return String(text == null ? '' : text)
            .replace(/&#x([0-9a-f]+);/gi, function (m, hex) {
                var code = parseInt(hex, 16);
                return isFinite(code) ? String.fromCharCode(code) : m;
            })
            .replace(/&#(\d+);/g, function (m, dec) {
                var code = parseInt(dec, 10);
                return isFinite(code) ? String.fromCharCode(code) : m;
            })
            .replace(/&nbsp;/gi, ' ')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&apos;/gi, "'")
            .replace(/&#39;/g, "'")
            .replace(/&amp;/gi, '&');
    }

    // Readable text for a rich draft: block ends and line breaks become new
    // lines, every other tag goes, entities are decoded once.
    function draftTextFromHtml(html) {
        return decodeDraftEntities(String(html == null ? '' : html)
            .replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, ' ')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
            .replace(/<[^>]*>/g, ' '))
            .replace(/[ \t]+/g, ' ')
            .replace(/ *\n */g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    function isEmptyDraftHtml(html) {
        var source = String(html == null ? '' : html);
        if (!source) return true;
        if (/<(img|video|audio|embed|object|iframe)\b/i.test(source)) return false;
        return isEmptyDraftText(draftTextFromHtml(source));
    }

    function escapeDraftText(text) {
        return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // Plain paragraphs for a text draft restored into a rich editor.
    function htmlFromDraftText(text) {
        return String(text == null ? '' : text)
            .split(/\n{2,}/)
            .map(function (paragraph) {
                return '<p>' + escapeDraftText(paragraph).replace(/\n/g, '<br>') + '</p>';
            })
            .join('');
    }

    function isRemovedDraftTag(tagName) {
        return !!REMOVED_DRAFT_TAGS[String(tagName || '').toUpperCase()];
    }

    function isDangerousDraftAttribute(name, value) {
        var attr = String(name || '').toLowerCase();
        var val = String(value == null ? '' : value);
        if (attr.length > 2 && attr.indexOf('on') === 0) return true;
        if (attr === 'style' && /(expression\s*\(|javascript:|vbscript:)/i.test(val)) return true;
        if (attr === 'href' || attr === 'src' || attr === 'xlink:href' || attr === 'action'
            || attr === 'formaction' || attr === 'poster' || attr === 'background') {
            return /^\s*(javascript|vbscript|livescript|data\s*:\s*text\s*\/\s*html)/i.test(val);
        }
        return false;
    }

    // A saved draft is the student's own text, restored into their own editor,
    // but the stored HTML still passes through here first: active elements go
    // and so does event handler or script address attributes on the rest.
    function sanitizeDraftElement(rootEl) {
        if (!rootEl || typeof rootEl.querySelectorAll !== 'function') {
            throw new Error('sanitizeDraftElement needs an element with querySelectorAll');
        }
        Array.prototype.forEach.call(rootEl.querySelectorAll('*'), function (el) {
            if (isRemovedDraftTag(el.tagName)) {
                el.remove();
                return;
            }
            var names = [];
            if (typeof el.getAttributeNames === 'function') {
                names = el.getAttributeNames();
            } else if (el.attributes) {
                for (var i = 0; i < el.attributes.length; i++) names.push(el.attributes[i].name);
            }
            names.forEach(function (name) {
                if (isDangerousDraftAttribute(name, el.getAttribute(name))) el.removeAttribute(name);
            });
        });
        return rootEl;
    }

    // DOMParser builds an inert document (no script runs, no picture loads), so a saved draft is cleaned before any of it
    // touches the page, and the editor gets nodes, not an innerHTML assignment.
    function sanitizedDraftNodes(html, ownerDocument) {
        var view = ownerDocument && ownerDocument.defaultView;
        var Parser = (view && view.DOMParser) || (typeof DOMParser === 'function' ? DOMParser : null);
        if (!Parser) throw new Error('restoring a rich draft needs a DOMParser');
        var body = new Parser().parseFromString(String(html == null ? '' : html), 'text/html').body;
        sanitizeDraftElement(body);
        return Array.prototype.slice.call(body.childNodes);
    }

    function setSurfaceHtml(el, html) {
        el.replaceChildren.apply(el, sanitizedDraftNodes(html, el.ownerDocument || null));
    }

    function isExcludedDraftPath(pathname) {
        var path = String(pathname || '').toLowerCase();
        // Quiz and survey answers are exam text, not discussion or assignment
        // writing, so editors on those pages are never drafted.
        return /\/(quiz|quizzes|survey|attempts?|attempts)\b/.test(path) || /\b(quiz|survey)\b/.test(path.split('/').pop() || '');
    }

    function draftPageKind(pathname) {
        var path = String(pathname || '').toLowerCase();
        if (/discuss/.test(path)) return 'discussion';
        if (/dropbox|assignment/.test(path)) return 'assignment';
        return '';
    }

    function kindLabelForPageKind(pageKind) {
        if (pageKind === 'discussion') return 'discussion reply';
        if (pageKind === 'assignment') return 'assignment comment';
        return '';
    }

    function contextParamsFromSearch(search) {
        var raw = String(search || '').replace(/^\?/, '');
        if (!raw) return '';
        var picked = {};
        raw.split('&').forEach(function (pair) {
            if (!pair) return;
            var eqAt = pair.indexOf('=');
            var name = eqAt > -1 ? pair.slice(0, eqAt) : pair;
            var value = eqAt > -1 ? pair.slice(eqAt + 1) : '';
            try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch (e) { }
            var key = String(name).toLowerCase();
            if (!CONTEXT_PARAMS[key]) return;
            try { value = decodeURIComponent(value.replace(/\+/g, ' ')); } catch (e) { }
            picked[key] = String(value);
        });
        return Object.keys(picked).sort().map(function (key) {
            return key + '=' + encodeURIComponent(picked[key]);
        }).join('&');
    }

    function isGeneratedEditorId(id) {
        return /^(mce_|tinymce|d2l[-_])/i.test(String(id || ''));
    }

    function stableIdForElement(el) {
        if (!el || typeof el.getAttribute !== 'function') return '';
        var candidates = ['data-dtu-draft-id', 'id', 'name'];
        for (var i = 0; i < candidates.length; i++) {
            var value = String(el.getAttribute(candidates[i]) || '').trim();
            if (value && !isGeneratedEditorId(value)) return value.slice(0, 80);
        }
        return '';
    }

    // Parent chain that also climbs out of shadow roots: parentElement stops
    // at a shadow root, so follow each enclosing shadow host as well.
    function shadowAncestorChain(el) {
        var chain = [];
        var current = el;
        var guard = 0;
        while (current && guard < 50) {
            guard++;
            var parent = current.parentElement || null;
            if (parent) {
                chain.push(parent);
                current = parent;
                continue;
            }
            var root = typeof current.getRootNode === 'function' ? current.getRootNode() : null;
            var host = root && root.host ? root.host : null;
            if (host && host !== current) {
                chain.push(host);
                current = host;
                continue;
            }
            break;
        }
        return chain;
    }

    function contextHintFromAncestors(chain) {
        var list = chain || [];
        var i;
        var j;
        for (i = 0; i < list.length; i++) {
            var el = list[i];
            if (!el || typeof el.getAttribute !== 'function') continue;
            for (j = 0; j < CONTEXT_HINT_ATTRS.length; j++) {
                var value = String(el.getAttribute(CONTEXT_HINT_ATTRS[j]) || '').trim();
                if (value) return CONTEXT_HINT_ATTRS[j] + '=' + value.slice(0, 64);
            }
        }
        for (i = 0; i < list.length; i++) {
            var node = list[i];
            if (!node || typeof node.getAttribute !== 'function') continue;
            var id = String(node.getAttribute('id') || '').trim();
            if (id && !isGeneratedEditorId(id)) return 'id=' + id.slice(0, 64);
        }
        return '';
    }

    function buildDraftKey(parts) {
        var input = parts || {};
        var pathname = String(input.pathname || '/').split('?')[0].split('#')[0];
        if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
        var stable = String(input.stableId || '');
        var editorPart = stable ? 'id:' + stable : 'editor-' + String(input.ordinal || 1);
        return [
            pathname,
            contextParamsFromSearch(input.search || ''),
            String(input.pageKind || 'editor'),
            editorPart,
            String(input.contextHint || '-'),
            String(input.surfaceKind || 'rich')
        ].join('|');
    }

    function sanitizeDraftStore(input, now) {
        var stamp = typeof now === 'number' && isFinite(now) ? now : Date.now();
        var source = input && typeof input === 'object' ? input : {};
        var entries = [];
        Object.keys(source).forEach(function (key) {
            var entry = source[key];
            if (!entry || typeof entry !== 'object') return;
            var savedAt = Number(entry.savedAt);
            if (!isFinite(savedAt) || savedAt <= 0) return;
            if (stamp - savedAt > MAX_DRAFT_AGE_MS) return;
            var text = typeof entry.text === 'string' ? entry.text.slice(0, MAX_DRAFT_TEXT_CHARS) : '';
            var html = typeof entry.html === 'string' && entry.html.length <= MAX_DRAFT_HTML_CHARS ? entry.html : '';
            if (isEmptyDraftText(text) && isEmptyDraftHtml(html)) return;
            entries.push({
                key: key,
                value: {
                    text: text,
                    html: html,
                    savedAt: savedAt,
                    label: entry.label === 'discussion reply' || entry.label === 'assignment comment' ? entry.label : ''
                }
            });
        });
        entries.sort(function (a, b) { return b.value.savedAt - a.value.savedAt; });
        var clean = {};
        entries.slice(0, MAX_DRAFTS).forEach(function (item) { clean[item.key] = item.value; });
        return clean;
    }

    function upsertDraft(store, key, draft, now) {
        var stamp = typeof now === 'number' && isFinite(now) ? now : Date.now();
        var next = sanitizeDraftStore(store, stamp);
        var text = draft && typeof draft.text === 'string' ? draft.text : '';
        var html = draft && typeof draft.html === 'string' ? draft.html : '';
        if (isEmptyDraftText(text) && isEmptyDraftHtml(html)) {
            delete next[key];
            return next;
        }
        next[key] = {
            text: text.slice(0, MAX_DRAFT_TEXT_CHARS),
            html: html.length <= MAX_DRAFT_HTML_CHARS ? html : '',
            savedAt: stamp,
            label: draft && (draft.label === 'discussion reply' || draft.label === 'assignment comment') ? draft.label : ''
        };
        return sanitizeDraftStore(next, stamp);
    }

    function removeDraftFromStore(store, key, now) {
        var clean = sanitizeDraftStore(store, now);
        delete clean[key];
        return clean;
    }

    function getActiveDraft(store, key, now) {
        var clean = sanitizeDraftStore(store, now);
        return Object.prototype.hasOwnProperty.call(clean, key) ? clean[key] : null;
    }

    // The quiet line under an editor a saved draft was put back into: it says the text is
    // old and unposted, so it is not sent by mistake days later (Daniel 9 Dec: restore
    // without asking; the line is the only warning left).
    function draftRestoredText(label, dateText) {
        var head = label ? 'Restored your unsent ' + label + ' draft from ' : 'Restored your unsent draft from ';
        return head + dateText + '. Delete the text to discard it.';
    }

    function isPostButtonLabel(label) {
        var text = String(label == null ? '' : label).replace(/\s+/g, ' ').trim().toLowerCase();
        return !!POST_BUTTON_LABELS[text];
    }

    function labelOfButtonLike(el) {
        if (!el) return '';
        var label = '';
        if (typeof el.getAttribute === 'function') {
            label = el.getAttribute('aria-label') || el.getAttribute('title') || '';
        }
        if (!label) label = el.innerText || el.textContent || '';
        return String(label).replace(/\s+/g, ' ').trim();
    }

    function surfaceEligibility(fields) {
        var input = fields || {};
        if (input.excludedPath) return false;
        if (input.ownUi || input.disabled || input.readOnly) return false;
        if (input.role === 'searchbox' || input.role === 'combobox') return false;
        if (input.viaHtmlEditor) return true;
        return input.pageKind === 'discussion' || input.pageKind === 'assignment';
    }

    function readSurfaceValue(surface) {
        var el = surface && surface.el;
        if (!el) throw new Error('reading a draft needs an editor element');
        if (surface.kind === 'textarea') {
            return { text: String(el.value == null ? '' : el.value), html: '' };
        }
        var html = String(el.innerHTML == null ? '' : el.innerHTML);
        var inner = typeof el.innerText === 'string' ? el.innerText : '';
        var text = inner ? inner : draftTextFromHtml(html);
        return { text: text, html: html };
    }

    function isSurfaceEmpty(surface) {
        var value = readSurfaceValue(surface);
        if (value.html) return isEmptyDraftHtml(value.html) && isEmptyDraftText(value.text);
        return isEmptyDraftText(value.text);
    }

    function dispatchSurfaceInput(el) {
        var doc = el && el.ownerDocument ? el.ownerDocument : null;
        var view = doc && doc.defaultView ? doc.defaultView : null;
        var Ctor = (view && typeof view.Event === 'function') ? view.Event
            : (typeof Event === 'function' ? Event : null);
        if (!Ctor) throw new Error('restoring a draft needs an Event constructor');
        el.dispatchEvent(new Ctor('input', { bubbles: true, composed: true }));
    }

    function writeSurfaceValue(surface, draft) {
        var el = surface && surface.el;
        if (!el) throw new Error('restoring a draft needs an editor element');
        if (surface.kind === 'textarea') {
            el.value = String((draft && draft.text) || '');
        } else if (draft && draft.html) {
            setSurfaceHtml(el, draft.html);
        } else {
            setSurfaceHtml(el, htmlFromDraftText((draft && draft.text) || ''));
        }
        dispatchSurfaceInput(el);
    }

    // ===== Extension storage (the only place drafts live) =====

    function loadDraftStore() {
        return new Promise(function (resolve) {
            var defaults = {};
            defaults[DRAFTS_STORAGE_KEY] = {};
            storageLocalGet(defaults, function (result) {
                var value = result && result[DRAFTS_STORAGE_KEY];
                resolve(sanitizeDraftStore(value && typeof value === 'object' ? value : {}, Date.now()));
            });
        });
    }

    function persistDraftStore(store) {
        var clean = sanitizeDraftStore(store, Date.now());
        var items = {};
        items[DRAFTS_STORAGE_KEY] = clean;
        return Promise.resolve(storageLocalSet(items)).then(function () { return clean; });
    }

    function putDraft(key, draft, now) {
        var stamp = typeof now === 'number' && isFinite(now) ? now : Date.now();
        return loadDraftStore().then(function (store) {
            return persistDraftStore(upsertDraft(store, key, draft, stamp));
        }).then(function (store) { return getActiveDraft(store, key, stamp); });
    }

    function deleteDraft(key) {
        return loadDraftStore().then(function (store) {
            return persistDraftStore(removeDraftFromStore(store, key, Date.now()));
        });
    }

    function readActiveDraft(key) {
        return loadDraftStore().then(function (store) {
            return getActiveDraft(store, key, Date.now());
        });
    }

    function clearAllDrafts() {
        var items = {};
        items[DRAFTS_STORAGE_KEY] = {};
        return Promise.resolve(storageLocalSet(items));
    }

    // ===== Editors on the page =====

    var _records = new Map();
    var _seenRichFrames = new WeakSet();
    var _watching = false;
    var _observer = null;
    var _passTimer = null;

    function currentPageKind() {
        return draftPageKind(window.location.pathname);
    }

    function isOwnUiElement(el) {
        if (!el) return false;
        if (typeof el.getAttribute === 'function' && el.getAttribute('data-dtu-ext') === '1') return true;
        var chain = shadowAncestorChain(el);
        for (var i = 0; i < chain.length; i++) {
            var node = chain[i];
            if (node && typeof node.getAttribute === 'function' && node.getAttribute('data-dtu-ext') === '1') return true;
        }
        return false;
    }

    function chainIncludesTag(el, tagName) {
        var chain = shadowAncestorChain(el);
        for (var i = 0; i < chain.length; i++) {
            if (chain[i] && String(chain[i].tagName || '').toUpperCase() === tagName) return true;
        }
        return false;
    }

    function isEditableBody(doc) {
        if (!doc || !doc.body) return false;
        var body = doc.body;
        if (doc.designMode === 'on') return true;
        if (body.contentEditable === 'true') return true;
        return typeof body.getAttribute === 'function' && body.getAttribute('contenteditable') === 'true';
    }

    function richBodyForFrame(frame) {
        var doc = null;
        try { doc = frame.contentDocument || null; } catch (e) { doc = null; }
        if (!doc && frame.contentWindow) {
            try { doc = frame.contentWindow.document || null; } catch (e) { doc = null; }
        }
        return isEditableBody(doc) ? doc.body : null;
    }

    function surfaceFields(surfaceEl, viaHtmlEditor) {
        return {
            excludedPath: isExcludedDraftPath(window.location.pathname),
            ownUi: isOwnUiElement(surfaceEl),
            disabled: !!surfaceEl.disabled,
            readOnly: !!surfaceEl.readOnly,
            role: typeof surfaceEl.getAttribute === 'function' ? String(surfaceEl.getAttribute('role') || '').toLowerCase() : '',
            viaHtmlEditor: !!viaHtmlEditor,
            pageKind: currentPageKind()
        };
    }

    function collectDraftSurfaces() {
        var collected = [];
        var seen = new Set();
        function add(anchorEl, surfaceEl, kind, viaHtmlEditor) {
            if (!surfaceEl || seen.has(surfaceEl)) return;
            if (!surfaceEligibility(surfaceFields(surfaceEl, viaHtmlEditor))) return;
            seen.add(surfaceEl);
            collected.push({
                anchorEl: anchorEl,
                surfaceEl: surfaceEl,
                kind: kind,
                viaHtmlEditor: !!viaHtmlEditor
            });
        }

        deepQueryAll('d2l-htmleditor', document).forEach(function (host) {
            if (isOwnUiElement(host)) return;
            deepQueryAll('iframe', host).forEach(function (frame) {
                var body = richBodyForFrame(frame);
                if (!body) return;
                if (!_seenRichFrames.has(frame)) {
                    _seenRichFrames.add(frame);
                    if (typeof frame.addEventListener === 'function') {
                        frame.addEventListener('load', function () { schedulePass(); });
                    }
                }
                add(host, body, 'rich', true);
            });
            deepQueryAll('textarea, [contenteditable]', host).forEach(function (field) {
                var isTextArea = String(field.tagName || '').toUpperCase() === 'TEXTAREA';
                add(host, field, isTextArea ? 'textarea' : 'editable', true);
            });
        });

        if (currentPageKind()) {
            deepQueryAll('textarea, [contenteditable]', document).forEach(function (field) {
                var isTextArea = String(field.tagName || '').toUpperCase() === 'TEXTAREA';
                add(field, field, isTextArea ? 'textarea' : 'editable', false);
            });
        }
        return collected;
    }

    function draftKeyForSurface(surface, ordinal) {
        var anchor = surface.anchorEl || surface.surfaceEl;
        return buildDraftKey({
            pathname: window.location.pathname,
            search: window.location.search || '',
            pageKind: currentPageKind() || 'editor',
            stableId: stableIdForElement(anchor) || stableIdForElement(surface.surfaceEl),
            contextHint: contextHintFromAncestors(shadowAncestorChain(anchor)),
            ordinal: ordinal,
            surfaceKind: surface.kind
        });
    }

    function styleRestoredNote(el) {
        [['display', 'block'], ['margin', '4px 0'], ['color', 'inherit'], ['opacity', '0.75'],
         ['font-family', 'inherit'], ['font-size', '12px'], ['line-height', '1.4']]
            .forEach(function (pair) { el.style.setProperty(pair[0], pair[1], 'important'); });
    }

    // Writing the draft back fires input and mutation events; the note goes only once the
    // text differs from what was restored, that is, once the student really edits.
    function hideNoteIfEdited(record) {
        if (!record.offerEl) return;
        var now = readSurfaceValue({ el: record.surfaceEl, kind: record.kind }).text;
        if (record.restoredText !== undefined && now === record.restoredText) return;
        hideOffer(record);
    }

    function hideOffer(record) {
        if (record.offerEl && typeof record.offerEl.remove === 'function') record.offerEl.remove();
        record.offerEl = null;
    }

    function showRestoredNote(record, draft) {
        var anchor = record.anchorEl;
        var parent = anchor && anchor.parentNode ? anchor.parentNode : null;
        if (!parent) return;
        var doc = anchor.ownerDocument || document;
        var note = markExt(doc.createElement('div'));
        note.setAttribute('data-dtu-learn-draft-restored', '1');
        note.setAttribute('role', 'status');
        styleRestoredNote(note);
        var dateText = formatReadDate(draft.savedAt, { month: 'short', invalid: 'an earlier visit' });
        note.textContent = draftRestoredText(draft.label || record.label, dateText);
        if (anchor.nextSibling) parent.insertBefore(note, anchor);
        else parent.appendChild(note);
        record.offerEl = note;
    }

    // An empty editor with a saved draft gets the draft back at once. The note goes away at
    // the next save (flushSave hides it), that is, once the student types; emptying the
    // editor deletes the draft (flushSave with hadDraft).
    function maybeOfferDraft(record) {
        if (record.offerChecked || record.offerEl) return;
        record.offerChecked = true;
        var surface = { el: record.surfaceEl, kind: record.kind };
        if (!isSurfaceEmpty(surface)) return;
        readActiveDraft(record.key).then(function (draft) {
            if (!draft || !draftsEnabled()) return;
            if (!_records.has(record.surfaceEl)) return;
            if (!isSurfaceEmpty({ el: record.surfaceEl, kind: record.kind })) return;
            writeSurfaceValue({ el: record.surfaceEl, kind: record.kind }, draft);
            record.restoredText = readSurfaceValue({ el: record.surfaceEl, kind: record.kind }).text;
            record.hadDraft = true;
            showRestoredNote(record, draft);
        });
    }

    function flushSave(record) {
        if (!draftsEnabled()) return Promise.resolve();
        if (!_records.has(record.surfaceEl)) return Promise.resolve();
        var surface = { el: record.surfaceEl, kind: record.kind };
        var value = readSurfaceValue(surface);
        var empty = value.html ? isEmptyDraftHtml(value.html) && isEmptyDraftText(value.text) : isEmptyDraftText(value.text);
        if (empty) {
            if (record.userEdited || record.hadDraft) {
                record.hadDraft = false;
                return deleteDraft(record.key);
            }
            return Promise.resolve();
        }
        record.hadDraft = true;
        hideNoteIfEdited(record);
        return putDraft(record.key, { text: value.text, html: value.html, label: record.label }, Date.now())
            .then(function () { return null; });
    }

    function scheduleSave(record) {
        if (record.saveTimer) clearTimeout(record.saveTimer);
        record.saveTimer = setTimeout(function () {
            record.saveTimer = null;
            flushSave(record);
        }, SAVE_DEBOUNCE_MS);
    }

    function scheduleRecheckAfterPost(record) {
        if (record.recheckTimer) clearTimeout(record.recheckTimer);
        record.recheckTimer = setTimeout(function () {
            record.recheckTimer = null;
            // The post may have been refused (for example an empty required
            // file), leaving the same text in the editor. Keeping it as a
            // draft again costs nothing; a posted editor is gone or empty.
            if (!_records.has(record.surfaceEl) || !draftsEnabled()) return;
            if (record.surfaceEl.isConnected === false) return;
            if (!isSurfaceEmpty({ el: record.surfaceEl, kind: record.kind })) flushSave(record);
        }, POST_RECHECK_MS);
    }

    function detachRecord(record) {
        if (record.saveTimer) clearTimeout(record.saveTimer);
        if (record.recheckTimer) clearTimeout(record.recheckTimer);
        record.saveTimer = null;
        record.recheckTimer = null;
        if (record.listenTarget && record.inputHandler && typeof record.listenTarget.removeEventListener === 'function') {
            record.listenTarget.removeEventListener('input', record.inputHandler);
        }
        if (record.observer) record.observer.disconnect();
        hideOffer(record);
        _records.delete(record.surfaceEl);
    }

    function attachRecord(record) {
        var onInput = function () {
            record.userEdited = true;
            hideNoteIfEdited(record);
            scheduleSave(record);
        };
        record.inputHandler = onInput;
        if (record.kind === 'rich') {
            var doc = record.surfaceEl.ownerDocument;
            if (!doc) throw new Error('a rich text draft editor needs its iframe document');
            record.listenTarget = doc;
            doc.addEventListener('input', onInput);
            if (typeof MutationObserver !== 'function') {
                throw new Error('saving rich text drafts needs MutationObserver');
            }
            record.observer = new MutationObserver(function () { scheduleSave(record); });
            record.observer.observe(record.surfaceEl, { childList: true, subtree: true, characterData: true });
        } else {
            record.listenTarget = record.surfaceEl;
            record.surfaceEl.addEventListener('input', onInput);
        }
    }

    function pruneRecords() {
        Array.from(_records.values()).forEach(function (record) {
            if (record.surfaceEl.isConnected === false || record.anchorEl.isConnected === false) {
                detachRecord(record);
            }
        });
    }

    function runPass() {
        _passTimer = null;
        if (!draftsEnabled()) {
            stopWatchingAndClear();
            return;
        }
        pruneRecords();
        var surfaces = collectDraftSurfaces();
        surfaces.forEach(function (surface, index) {
            if (_records.has(surface.surfaceEl)) return;
            var record = {
                anchorEl: surface.anchorEl,
                surfaceEl: surface.surfaceEl,
                kind: surface.kind,
                label: kindLabelForPageKind(currentPageKind()),
                key: draftKeyForSurface(surface, index + 1),
                saveTimer: null,
                recheckTimer: null,
                observer: null,
                listenTarget: null,
                inputHandler: null,
                offerEl: null,
                offerChecked: false,
                userEdited: false,
                hadDraft: false
            };
            _records.set(surface.surfaceEl, record);
            attachRecord(record);
            maybeOfferDraft(record);
        });
        pruneRecords();
    }

    function schedulePass() {
        if (_passTimer || !_watching) return;
        _passTimer = setTimeout(runPass, PASS_DEBOUNCE_MS);
    }

    function onMutations(mutations) {
        var added = false;
        (mutations || []).forEach(function (mutation) {
            if (mutation.addedNodes && mutation.addedNodes.length) added = true;
        });
        if (added) schedulePass();
    }

    function regionContainsRecord(record, candidateEl) {
        var editorChain = [record.anchorEl].concat(shadowAncestorChain(record.anchorEl));
        var candidateChain = [candidateEl].concat(shadowAncestorChain(candidateEl));
        var limit = 14;
        for (var i = 0; i < Math.min(editorChain.length, limit); i++) {
            for (var j = 0; j < Math.min(candidateChain.length, limit); j++) {
                if (editorChain[i] === candidateChain[j]) return true;
            }
        }
        return false;
    }

    function onDocumentClick(event) {
        if (!draftsEnabled()) return;
        var path = event && typeof event.composedPath === 'function' ? event.composedPath() : [];
        var candidate = null;
        for (var i = 0; i < path.length; i++) {
            var node = path[i];
            if (!node || node === document || node === window) continue;
            var label = labelOfButtonLike(node);
            if (isPostButtonLabel(label)) {
                candidate = node;
                break;
            }
        }
        if (!candidate) return;
        Array.from(_records.values()).forEach(function (record) {
            if (!regionContainsRecord(record, candidate)) return;
            hideOffer(record);
            record.hadDraft = false;
            deleteDraft(record.key);
            scheduleRecheckAfterPost(record);
        });
    }

    function flushAllSaves() {
        Array.from(_records.values()).forEach(function (record) {
            if (record.saveTimer) {
                clearTimeout(record.saveTimer);
                record.saveTimer = null;
            }
            flushSave(record);
        });
    }

    function onVisibilityChange() {
        if (document.hidden) flushAllSaves();
    }

    function startWatching() {
        if (_watching) return;
        if (typeof MutationObserver !== 'function') {
            throw new Error('saving Learn drafts needs MutationObserver');
        }
        _observer = new MutationObserver(onMutations);
        _observer.observe(document.documentElement || document.body || document, { childList: true, subtree: true });
        document.addEventListener('dtu-after-dark-shadow-attached', schedulePass, true);
        document.addEventListener('click', onDocumentClick, true);
        document.addEventListener('visibilitychange', onVisibilityChange);
        document.addEventListener('pagehide', flushAllSaves);
        if (typeof window.addEventListener === 'function') window.addEventListener('pagehide', flushAllSaves);
        _watching = true;
        runPass();
    }

    function stopWatchingAndClear() {
        if (_observer) {
            _observer.disconnect();
            _observer = null;
        }
        if (_passTimer) {
            clearTimeout(_passTimer);
            _passTimer = null;
        }
        if (_watching) {
            document.removeEventListener('dtu-after-dark-shadow-attached', schedulePass, true);
            document.removeEventListener('click', onDocumentClick, true);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            document.removeEventListener('pagehide', flushAllSaves);
            if (typeof window.removeEventListener === 'function') window.removeEventListener('pagehide', flushAllSaves);
        }
        _watching = false;
        Array.from(_records.values()).forEach(function (record) { detachRecord(record); });
        clearAllDrafts();
    }

    function runLearnDraftChecks() {
        if (!window.location || window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (!isTopWindow()) return;
        if (!draftsEnabled()) {
            stopWatchingAndClear();
            return;
        }
        startWatching();
    }

    globalThis.DTUAfterDarkLearnDrafts = {
        runLearnDraftChecks: runLearnDraftChecks
    };

    if (typeof window !== 'undefined' && window.location && window.location.hostname === 'learn.inside.dtu.dk' && isTopWindow()) {
        runLearnDraftChecks();
    }
})();
