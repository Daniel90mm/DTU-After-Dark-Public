(function () {
    'use strict';
    var dom = globalThis.DTUAfterDarkDom;
    var markExt = dom.markExt;
    var isTopWindow = dom.isTopWindow;
    var deepQueryAll = dom.deepQueryAll;
    if (typeof deepQueryAll !== 'function') {
        throw new Error('darkmode.smart-room-linker.js requires DTUAfterDarkDom.deepQueryAll');
    }

    var MAZEMAP_CAMPUS_ID = 89; // DTU Lyngby
    var MAZEMAP_RESOLVE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

    var smartRoomLinkerTimer = null;
    // Roots asked for before the timer fires; all are scanned (one root used to win).
    var smartRoomLinkerPendingRoots = [];
    var smartRoomLinkerPendingFull = false;
    // Text nodes already read that hold no room: skipped on later scans.
    var smartRoomLinkerSeenTextNodes = new WeakSet();
    var smartRoomLinkerLastScanTs = 0;
    var smartRoomLinkerDidFullScan = false;
    var smartRoomLinkerTooltipEl = null;
    // Shadow roots are remembered per feature combination: a root scanned with
    // room links off (or course links off) must be scanned again when that
    // feature is switched on.
    var smartRoomLinkerScannedShadowRoots = new WeakMap();
    var smartRoomLinkerHtmlBlockProbeTimer = null;
    var smartRoomLinkerShadowSweepTimer = null;
    // Set when links are removed: the next full scan (the feature switched back on) also re-seeds
    // the shadow roots, or links inside D2L components came back only after a reload.
    var smartLinkerNeedsShadowSweep = false;
    var smartRoomLinkerGlobalClickBound = false;
    var mazemapResolveCache = {};
    // Course-number links (Learn and CampusNet only): code to course name from
    // the bundled course-map-data.json. Null until that file loads; a code is
    // linked only when it is in the catalogue, so amounts and other five-digit
    // numbers stay plain text.
    var smartCourseCatalogue = null;
    var smartCourseCataloguePromise = null;

    function getDeps() {
        try { return globalThis.DTUAfterDarkSmartRoomLinkerDeps || null; } catch (e0) { return null; }
    }

    function callDep(name, args, fallback) {
        var deps = getDeps();
        if (deps && typeof deps[name] === 'function') {
            return deps[name].apply(null, args || []);
        }
        return fallback;
    }

    function getDepValue(name, fallback) {
        var deps = getDeps();
        if (deps && Object.prototype.hasOwnProperty.call(deps, name)) return deps[name];
        return fallback;
    }

    function sendRuntimeMessage(msg, cb) {
        return callDep('sendRuntimeMessage', [msg, cb], null);
    }



    function isFeatureFlagEnabled(key) {
        return !!callDep('isFeatureFlagEnabled', [key], false);
    }

    function isDarkModeEnabled() {
        return !!callDep('isDarkModeEnabled', [], false);
    }

    function isDTULearnLegacyHeavyCourseToolPage() {
        return !!callDep('isDTULearnLegacyHeavyCourseToolPage', [], false);
    }

    function getFeatureSmartRoomLinkerKey() {
        var deps = getDeps();
        return (deps && deps.featureSmartRoomLinkerKey) || globalThis.DTUAfterDarkFeatureFlags.FEATURE_SMART_ROOM_LINKER_KEY;
    }

    function getFeatureSmartCourseLinkerKey() {
        var deps = getDeps();
        if (deps && deps.featureSmartCourseLinkerKey) return deps.featureSmartCourseLinkerKey;
        var flags = globalThis.DTUAfterDarkFeatureFlags;
        if (!flags || !flags.FEATURE_COURSE_LINKS_KEY) {
            throw new Error('DTUAfterDarkFeatureFlags.FEATURE_COURSE_LINKS_KEY is missing');
        }
        return flags.FEATURE_COURSE_LINKS_KEY;
    }

    function getExtensionUrlDep() {
        var deps = getDeps();
        if (!deps || typeof deps.getExtensionUrl !== 'function') {
            throw new Error('DTUAfterDarkSmartRoomLinkerDeps.getExtensionUrl is missing');
        }
        return deps.getExtensionUrl;
    }

    // Announcements are where lecturers name rooms, so they stay linked even
    // though the news tool counts as a legacy-heavy page. Class lists, groups
    // and assignment folders stay excluded: long tables, no room text.
    function isDTULearnAnnouncementsPage() {
        return window.location.hostname === 'learn.inside.dtu.dk'
            && /^\/d2l\/lms\/news\//i.test(window.location.pathname || '');
    }

    function shouldRunSmartRoomLinkerInThisWindow() {
        if (!isFeatureFlagEnabled(getFeatureSmartRoomLinkerKey())) return false;
        if (!isSmartRoomLinkerAllowedOnHost()) return false;
        if (isDTULearnLegacyHeavyCourseToolPage() && !isDTULearnAnnouncementsPage()) return false;
        if (isTopWindow()) return true;
        return window.location.hostname === 'learn.inside.dtu.dk';
    }

    function isSmartCourseLinkerAllowedOnHost() {
        var host = window.location.hostname || '';
        return host === 'learn.inside.dtu.dk' || host === 'campusnet.dtu.dk';
    }

    function shouldRunSmartCourseLinkerInThisWindow() {
        if (!isFeatureFlagEnabled(getFeatureSmartCourseLinkerKey())) return false;
        if (!isSmartCourseLinkerAllowedOnHost()) return false;
        if (isDTULearnLegacyHeavyCourseToolPage() && !isDTULearnAnnouncementsPage()) return false;
        if (isTopWindow()) return true;
        return window.location.hostname === 'learn.inside.dtu.dk';
    }

    function shouldRunSmartLinkerInThisWindow() {
        return shouldRunSmartRoomLinkerInThisWindow() || shouldRunSmartCourseLinkerInThisWindow();
    }

    // The bundled catalogue (course code to name) is the only source of course
    // titles, so Learn and CampusNet need no request to kurser.dtu.dk. A load
    // failure is logged once and course linking stays off; room links are not
    // affected. When the catalogue arrives, scans that ran before it landed
    // are run again, because their course candidates were left unmarked.
    function loadSmartCourseCatalogue() {
        if (smartCourseCataloguePromise) return smartCourseCataloguePromise;
        var getUrl = getExtensionUrlDep();
        smartCourseCataloguePromise = fetch(getUrl('course-map-data.json'))
            .then(function (res) {
                if (!res || !res.ok) throw new Error('http ' + (res ? res.status : 'no response'));
                return res.json();
            })
            .then(function (data) {
                if (!data || !data.courses || typeof data.courses !== 'object') {
                    throw new Error('course-map-data.json has no courses object');
                }
                var catalogue = {};
                Object.keys(data.courses).forEach(function (code) {
                    var entry = data.courses[code];
                    var name = entry && typeof entry.n === 'string' ? entry.n.trim() : '';
                    catalogue[String(code).toUpperCase()] = name;
                });
                smartCourseCatalogue = catalogue;
                smartRoomLinkerDidFullScan = false;
                scheduleSmartRoomLinkerScan(null, 60);
                scheduleSmartRoomLinkerHtmlBlockProbe(140);
                scheduleSmartRoomLinkerShadowSweep(180);
                return catalogue;
            })
            .catch(function (err) {
                console.error('DTU After Dark: course numbers cannot be linked because course-map-data.json could not be loaded ('
                    + (err && err.message ? err.message : 'unknown error') + '). Room links still work.');
                return null;
            });
        return smartCourseCataloguePromise;
    }

    function ensureSmartCourseCatalogue() {
        if (!shouldRunSmartCourseLinkerInThisWindow()) return;
        if (smartCourseCatalogue) return;
        loadSmartCourseCatalogue();
    }

    function normalizeMazemapBuilding(building) {
        return String(building || '').trim().toUpperCase();
    }

    function normalizeMazemapRoom(room) {
        return String(room || '').trim().toUpperCase();
    }

    function buildMazemapSharePoiUrl(poiId) {
        return 'https://use.mazemap.com/#v=1&campusid=' + MAZEMAP_CAMPUS_ID
            + '&sharepoitype=poi&sharepoi=' + encodeURIComponent(String(poiId));
    }

    function buildMazemapSearchUrl(query) {
        return 'https://use.mazemap.com/#v=1&campusid=' + MAZEMAP_CAMPUS_ID
            + '&search=' + encodeURIComponent(String(query || '').trim());
    }

    function getMazemapInlineLinkStyleString() {
        var isDark = isDarkModeEnabled();
        var color = isDark ? '#5cafff' : '#1565c0';
        var border = isDark ? 'rgba(92,175,255,0.75)' : 'rgba(21,101,192,0.55)';
        return ''
            + 'color:' + color + ' !important;'
            + 'text-decoration:none !important;'
            + 'border-bottom:1px dotted ' + border + ' !important;'
            + 'padding:0 2px;'
            + 'border-radius:4px;'
            + 'cursor:pointer;';
    }

    function parseBuildingRoomFromTextOrQuery(value) {
        var text = String(value || '');
        if (!text) return null;

        var match = text.match(/\bB?\s*([0-9]{3}[A-Za-z]?)\s*[.\-]\s*([A-Za-z]?\s*[0-9]{1,4}\s*[A-Za-z]?)\b/i);
        if (match) {
            var tail = text.slice((match.index || 0) + match[0].length);
            var room0 = String((match[2] || '').replace(/\s+/g, ''));
            if (/^\s*(?:KB|MB|GB|TB)\b/i.test(tail)) return null;
            if (match[0].indexOf('.') !== -1 && /^[0-9]+$/.test(room0) && room0.length <= 2) return null;
            if (/\s-\s/.test(match[0]) && /^[0-9]{1,2}$/.test(room0)) return null;
            return {
                building: normalizeMazemapBuilding(match[1]),
                room: normalizeMazemapRoom(room0)
            };
        }

        match = text.match(/\bB\s*[.\s]*([0-9]{3}[A-Za-z]?)\s*\/\s*(?:aud(?:itorium)?\.?\s*)?([0-9]{1,4}[A-Za-z]?)\b/i);
        if (match) {
            return {
                building: normalizeMazemapBuilding(match[1]),
                room: normalizeMazemapRoom((match[2] || '').replace(/\s+/g, ''))
            };
        }

        match = text.match(/\b(?:Building|Bygning)\s*([0-9]{3}[A-Za-z]?)\b/i);
        if (match) {
            var building = normalizeMazemapBuilding(match[1]);
            var rest = text.slice((match.index || 0) + match[0].length);
            var roomMatch = rest.match(/\b(?:Room|Lokale|Lok\.?|Rum|R|Auditorium|Aud\.?|AUD|SA)\s*(R?[0-9]{1,2}(?:\.[0-9A-Za-z]{1,3}){1,3}|[A-Za-z]?\s*[0-9]{1,4}\s*[A-Za-z]?)\b/i);
            return {
                building: building,
                room: roomMatch ? normalizeMazemapRoom((roomMatch[1] || '').replace(/\s+/g, '')) : ''
            };
        }

        return null;
    }

    function ensureMazemapGlobalClickHandler() {
        if (smartRoomLinkerGlobalClickBound) return;
        smartRoomLinkerGlobalClickBound = true;

        document.addEventListener('click', function (ev) {
            try {
                if (!isFeatureFlagEnabled(getFeatureSmartRoomLinkerKey())) return;
                var anchor = null;
                var target = ev && ev.target ? ev.target : null;
                if (target && target.nodeType === 3) target = target.parentElement;
                if (target && target.closest) anchor = target.closest('[data-dtu-mazemap-link]');

                if (!anchor && ev && typeof ev.composedPath === 'function') {
                    var path = ev.composedPath() || [];
                    for (var i = 0; i < path.length; i++) {
                        var el = path[i];
                        if (!el || el.nodeType !== 1 || !el.getAttribute) continue;
                        if (el.getAttribute('data-dtu-mazemap-link') === '1') {
                            anchor = el;
                            break;
                        }
                    }
                }
                if (!anchor) return;
                if (anchor.getAttribute('data-dtu-mazemap-bound') === '1') return;

                ev.preventDefault();
                try { ev.stopPropagation(); } catch (eStop) { }

                var building = anchor.getAttribute('data-dtu-mazemap-building') || '';
                var room = anchor.getAttribute('data-dtu-mazemap-room') || '';

                if (!building) {
                    var href = anchor.getAttribute('href') || '';
                    var parsed = null;
                    try {
                        var url = new URL(href, window.location.origin);
                        var query = url.searchParams.get('search') || '';
                        parsed = parseBuildingRoomFromTextOrQuery(query);
                    } catch (e1) { }
                    if (!parsed) parsed = parseBuildingRoomFromTextOrQuery(anchor.textContent || '');
                    if (parsed) {
                        building = parsed.building;
                        room = parsed.room || '';
                    }
                }

                building = normalizeMazemapBuilding(building);
                room = normalizeMazemapRoom(room);
                if (!building) return;

                var queryText = room ? (building + '-' + room) : ('Bygning ' + building);
                showMazemapTooltip(anchor, 'Locating ' + queryText + '...', 'info');

                resolveMazemapRoom(building, room, function (res) {
                    if (res && res.ok && typeof res.poiId === 'number') {
                        var exactUrl = buildMazemapSharePoiUrl(res.poiId);
                        removeMazemapTooltip();
                        showMazemapTooltip(anchor, 'Opening MazeMap...', 'info');
                        setTimeout(removeMazemapTooltip, 900);
                        try { window.open(exactUrl, '_blank', 'noopener,noreferrer'); } catch (e2) { }
                        return;
                    }

                    var fallbackUrl = buildMazemapSearchUrl(queryText);
                    removeMazemapTooltip();
                    showMazemapTooltip(anchor, (room ? 'Room not found. Opening search...' : 'Building not found. Opening search...'), 'error');
                    setTimeout(removeMazemapTooltip, 1400);
                    try { window.open(fallbackUrl, '_blank', 'noopener,noreferrer'); } catch (e3) { }
                });
            } catch (e0) {
            }
        }, true);
    }

    function ensureMazemapSmartRoomStyles() {
        var id = 'dtu-mazemap-smart-room-style';
        if (document.getElementById(id)) return;
        var color = isDarkModeEnabled() ? '#5cafff' : '#1565c0';
        var glow = isDarkModeEnabled() ? 'rgba(92,175,255,0.22)' : 'rgba(21,101,192,0.18)';
        var border = isDarkModeEnabled() ? 'rgba(92,175,255,0.75)' : 'rgba(21,101,192,0.55)';
        var styleEl = document.createElement('style');
        styleEl.id = id;
        markExt(styleEl);
        styleEl.textContent = ''
            + '[data-dtu-mazemap-link]{'
            + 'color:' + color + ' !important;'
            + 'text-decoration:none !important;'
            + 'border-bottom:1px dotted ' + border + ' !important;'
            + 'padding:0 2px;'
            + 'border-radius:4px;'
            + 'cursor:pointer;'
            + 'display:inline-flex;'
            + 'align-items:center;'
            + 'gap:4px;'
            + 'line-height:1.2;'
            + '}'
            + '[data-dtu-mazemap-link]:hover{'
            + 'text-decoration:underline !important;'
            + 'box-shadow:0 0 0 2px ' + glow + ' !important;'
            + '}'
            + '[data-dtu-mazemap-link][data-dtu-mazemap-loading="1"]{'
            + 'opacity:0.85;'
            + 'border-bottom-style:solid !important;'
            + '}'
            + '[data-dtu-course-link]{'
            + 'color:' + color + ' !important;'
            + 'text-decoration:none !important;'
            + 'border-bottom:1px dotted ' + border + ' !important;'
            + 'padding:0 2px;'
            + 'border-radius:4px;'
            + 'cursor:pointer;'
            + '}'
            + '[data-dtu-course-link]:hover{'
            + 'text-decoration:underline !important;'
            + 'box-shadow:0 0 0 2px ' + glow + ' !important;'
            + '}'
            + '[data-dtu-mazemap-icon]{display:inline-flex;flex:0 0 auto;}'
            + '@keyframes dtuMazemapSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}'
            + '[data-dtu-mazemap-spinner]{'
            + 'width:12px;height:12px;'
            + 'border:2px solid currentColor;'
            + 'border-top-color:transparent;'
            + 'border-radius:50%;'
            + 'box-sizing:border-box;'
            + 'animation:dtuMazemapSpin .85s linear infinite;'
            + 'display:block;'
            + '}';
        (document.head || document.documentElement).appendChild(styleEl);
    }

    // A drawn map pin in the link colour; the emoji rendered as a platform
    // picture that ignored the link colour and theme.
    function setMazemapPinIcon(iconEl) {
        if (!iconEl) return;
        var doc = iconEl.ownerDocument || document;
        while (iconEl.firstChild) iconEl.removeChild(iconEl.firstChild);
        var ns = 'http://www.w3.org/2000/svg';
        var svg = doc.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '0.95em');
        svg.setAttribute('height', '0.95em');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.style.cssText = 'display:inline-block;vertical-align:-0.12em;';
        // darkmode.css forces `svg{color:#e0e0e0}`; keep the link colour.
        svg.style.setProperty('color', 'inherit', 'important');
        var pin = doc.createElementNS(ns, 'path');
        pin.setAttribute('d', 'M12 21s-6.5-6.2-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.8-6.5 11-6.5 11Z');
        pin.setAttribute('fill', 'none');
        pin.setAttribute('stroke', 'currentColor');
        pin.setAttribute('stroke-width', '2');
        pin.setAttribute('stroke-linejoin', 'round');
        var dot = doc.createElementNS(ns, 'circle');
        dot.setAttribute('cx', '12');
        dot.setAttribute('cy', '10');
        dot.setAttribute('r', '2.3');
        dot.setAttribute('fill', 'currentColor');
        svg.appendChild(pin);
        svg.appendChild(dot);
        iconEl.appendChild(svg);
    }

    function removeMazemapTooltip() {
        if (smartRoomLinkerTooltipEl && smartRoomLinkerTooltipEl.parentNode) {
            smartRoomLinkerTooltipEl.parentNode.removeChild(smartRoomLinkerTooltipEl);
        }
        smartRoomLinkerTooltipEl = null;
    }

    function showMazemapTooltip(anchorEl, text, tone) {
        removeMazemapTooltip();
        if (!anchorEl || !anchorEl.getBoundingClientRect) return null;
        var rect = anchorEl.getBoundingClientRect();
        var tip = document.createElement('div');
        markExt(tip);
        tip.setAttribute('data-dtu-mazemap-tooltip', '1');
        tip.textContent = String(text || '');
        var isDark = isDarkModeEnabled();
        var bg = isDark ? '#1a1a1a' : '#ffffff';
        // State shows as the colour of the full 1px border, never a one-edge stripe.
        var border = (tone === 'error') ? 'var(--dtu-ad-status-danger)' : (isDark ? '#404040' : '#d1d5db');
        var fg = isDark ? '#e0e0e0' : '#111827';
        tip.style.cssText = 'position:fixed;z-index:999999;max-width:280px;'
            + 'padding:6px 10px;border-radius:8px;font-size:12px;'
            + 'box-shadow:' + (isDark ? '0 10px 28px rgba(0,0,0,0.45)' : '0 10px 28px rgba(15,23,42,0.16)') + ';'
            + 'pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        tip.style.setProperty('background', bg, 'important');
        tip.style.setProperty('background-color', bg, 'important');
        tip.style.setProperty('border', '1px solid ' + border, 'important');
        tip.style.setProperty('color', fg, 'important');
        tip.style.top = Math.round(Math.max(8, rect.top - 34)) + 'px';
        tip.style.left = Math.round(Math.min(Math.max(8, rect.left), window.innerWidth - 300)) + 'px';
        (document.body || document.documentElement).appendChild(tip);
        smartRoomLinkerTooltipEl = tip;
        return tip;
    }

    function setMazemapLinkLoading(linkEl, loading) {
        if (!linkEl) return;
        if (loading) linkEl.setAttribute('data-dtu-mazemap-loading', '1');
        else linkEl.removeAttribute('data-dtu-mazemap-loading');
        var icon = linkEl.querySelector('[data-dtu-mazemap-icon]');
        if (!icon) return;
        if (loading) icon.textContent = '...';
        else setMazemapPinIcon(icon);
    }

    function applyMazemapSmartLinkInlineStyle(anchor) {
        if (!anchor || !anchor.style) return;
        var isDark = isDarkModeEnabled();
        var color = isDark ? '#5cafff' : '#1565c0';
        var border = isDark ? 'rgba(92,175,255,0.75)' : 'rgba(21,101,192,0.55)';
        anchor.style.setProperty('color', color, 'important');
        anchor.style.setProperty('text-decoration', 'none', 'important');
        anchor.style.setProperty('border-bottom', '1px dotted ' + border, 'important');
        anchor.style.setProperty('padding', '0 2px', 'important');
        anchor.style.setProperty('border-radius', '4px', 'important');
        anchor.style.setProperty('cursor', 'pointer', 'important');
        anchor.style.setProperty('display', 'inline-flex', 'important');
        anchor.style.setProperty('align-items', 'center', 'important');
        anchor.style.setProperty('gap', '4px', 'important');
        anchor.style.setProperty('line-height', '1.2', 'important');
        anchor.style.setProperty('pointer-events', 'auto', 'important');
    }

    function applyMazemapSmartIconInlineStyle(icon) {
        if (!icon || !icon.style) return;
        icon.style.setProperty('display', 'inline-flex', 'important');
        icon.style.setProperty('align-items', 'center', 'important');
        icon.style.setProperty('justify-content', 'center', 'important');
        icon.style.setProperty('flex', '0 0 auto', 'important');
        icon.style.setProperty('font-size', '12px', 'important');
        icon.style.setProperty('line-height', '1', 'important');
    }

    function resolveMazemapRoom(building, room, cb) {
        var normalizedBuilding = normalizeMazemapBuilding(building);
        var normalizedRoom = normalizeMazemapRoom(room);
        if (!normalizedBuilding) {
            if (cb) cb(null);
            return;
        }
        var key = normalizedBuilding + '-' + (normalizedRoom || '');
        var now = Date.now();
        var cached = mazemapResolveCache[key];
        if (cached && cached.ts && (now - cached.ts) < MAZEMAP_RESOLVE_CACHE_TTL_MS) {
            if (cb) cb(cached);
            return;
        }

        sendRuntimeMessage({ type: 'dtu-mazemap-resolve', building: normalizedBuilding, room: normalizedRoom }, function (resp) {
            var out = null;
            if (resp && resp.ok && typeof resp.poiId === 'number') {
                out = {
                    ok: true,
                    poiId: resp.poiId,
                    identifier: resp.identifier || '',
                    kind: resp.kind || 'room',
                    queryUsed: resp.queryUsed || '',
                    ts: Date.now()
                };
            } else {
                out = { ok: false, error: (resp && resp.error) ? resp.error : 'not_found', ts: Date.now() };
            }
            // Only an answer is kept for 12 h; a failed request (http, fetch_error, no reply) is asked again next click.
            if (out.ok || out.error === 'not_found' || /^invalid_/.test(out.error)) mazemapResolveCache[key] = out;
            if (cb) cb(out);
        });
    }

    function createMazemapSmartLink(building, room, labelText) {
        ensureMazemapSmartRoomStyles();
        ensureMazemapGlobalClickHandler();
        var normalizedBuilding = normalizeMazemapBuilding(building);
        var normalizedRoom = normalizeMazemapRoom(room);
        var query = normalizedRoom ? (normalizedBuilding + '-' + normalizedRoom) : ('Bygning ' + normalizedBuilding);

        var anchor = document.createElement('a');
        markExt(anchor);
        anchor.setAttribute('data-dtu-mazemap-link', '1');
        anchor.setAttribute('data-dtu-mazemap-bound', '1');
        anchor.setAttribute('data-dtu-mazemap-building', normalizedBuilding);
        if (normalizedRoom) anchor.setAttribute('data-dtu-mazemap-room', normalizedRoom);
        anchor.setAttribute('data-dtu-mazemap-text', String(labelText || query));
        anchor.href = buildMazemapSearchUrl(query);
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.title = normalizedRoom ? 'Open in MazeMap (click to resolve exact location)' : 'Open building in MazeMap';
        anchor.textContent = String(labelText || query);
        applyMazemapSmartLinkInlineStyle(anchor);

        var icon = document.createElement('span');
        markExt(icon);
        icon.setAttribute('data-dtu-mazemap-icon', '1');
        icon.setAttribute('aria-hidden', 'true');
        setMazemapPinIcon(icon);
        applyMazemapSmartIconInlineStyle(icon);
        anchor.appendChild(icon);

        anchor.addEventListener('click', function (ev) {
            try { ev.preventDefault(); } catch (e1) { }
            try { ev.stopPropagation(); } catch (e1b) { }
            if (anchor.getAttribute('data-dtu-mazemap-loading') === '1') return;

            setMazemapLinkLoading(anchor, true);
            showMazemapTooltip(anchor, 'Locating ' + query + '...', 'info');

            resolveMazemapRoom(normalizedBuilding, normalizedRoom, function (res) {
                setMazemapLinkLoading(anchor, false);
                if (res && res.ok && typeof res.poiId === 'number') {
                    var exactUrl = buildMazemapSharePoiUrl(res.poiId);
                    removeMazemapTooltip();
                    showMazemapTooltip(anchor, 'Opening MazeMap...', 'info');
                    setTimeout(removeMazemapTooltip, 900);
                    try {
                        window.open(exactUrl, '_blank', 'noopener,noreferrer');
                    } catch (e2) {
                        anchor.href = exactUrl;
                        anchor.click();
                    }
                    return;
                }

                var fallbackUrl = buildMazemapSearchUrl(query);
                removeMazemapTooltip();
                showMazemapTooltip(anchor, (normalizedRoom ? 'Room not found. Opening search...' : 'Building not found. Opening search...'), 'error');
                setTimeout(removeMazemapTooltip, 1400);
                try {
                    window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
                } catch (e3) {
                    anchor.href = fallbackUrl;
                    anchor.click();
                }
            });
        });

        return anchor;
    }

    function buildKurserCourseUrl(code) {
        return 'https://kurser.dtu.dk/course/' + encodeURIComponent(String(code || '').toUpperCase());
    }

    function courseLinkTitle(code, courseName) {
        var name = String(courseName || '').trim();
        var normalized = String(code || '').toUpperCase();
        return name ? (normalized + ' ' + name) : (normalized + ' on kurser.dtu.dk');
    }

    function getSmartCourseInlineLinkStyleString() {
        var isDark = isDarkModeEnabled();
        var color = isDark ? '#5cafff' : '#1565c0';
        var border = isDark ? 'rgba(92,175,255,0.75)' : 'rgba(21,101,192,0.55)';
        return ''
            + 'color:' + color + ' !important;'
            + 'text-decoration:none !important;'
            + 'border-bottom:1px dotted ' + border + ' !important;'
            + 'padding:0 2px;'
            + 'border-radius:4px;'
            + 'cursor:pointer;';
    }

    function applySmartCourseLinkInlineStyle(anchor) {
        if (!anchor || !anchor.style) return;
        var isDark = isDarkModeEnabled();
        var color = isDark ? '#5cafff' : '#1565c0';
        var border = isDark ? 'rgba(92,175,255,0.75)' : 'rgba(21,101,192,0.55)';
        anchor.style.setProperty('color', color, 'important');
        anchor.style.setProperty('text-decoration', 'none', 'important');
        anchor.style.setProperty('border-bottom', '1px dotted ' + border, 'important');
        anchor.style.setProperty('padding', '0 2px', 'important');
        anchor.style.setProperty('border-radius', '4px', 'important');
        anchor.style.setProperty('cursor', 'pointer', 'important');
        // D2L's course banner title is pointer-events:none, and our link inherited it (2026-12-11).
        anchor.style.setProperty('pointer-events', 'auto', 'important');
    }

    function createSmartCourseLink(code, labelText, courseName) {
        ensureMazemapSmartRoomStyles();
        var normalized = String(code || '').toUpperCase();
        var anchor = document.createElement('a');
        markExt(anchor);
        anchor.setAttribute('data-dtu-course-link', '1');
        anchor.setAttribute('data-dtu-course-code', normalized);
        anchor.setAttribute('data-dtu-course-text', String(labelText || normalized));
        anchor.href = buildKurserCourseUrl(normalized);
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.title = courseLinkTitle(normalized, courseName);
        anchor.textContent = String(labelText || normalized);
        applySmartCourseLinkInlineStyle(anchor);
        return anchor;
    }

    function isSmartRoomLinkerAllowedOnHost() {
        var host = window.location.hostname || '';
        if (host === 's.brightspace.com') return false;
        return true;
    }

    // Ranges that must stay intact for the textbook scanner (ISBNs) and that
    // look like rooms or courses but are chemistry registry numbers.
    function getSmartLinkProtectedRanges(value) {
        var ranges = [];
        var match;
        var isbnRe = /\b(?:97[89](?:[\s-]?\d){10}|\d(?:[\s-]?\d){8}[\s-]?[0-9Xx])\b/g;
        while ((match = isbnRe.exec(value)) !== null) {
            ranges.push({ start: match.index, end: match.index + match[0].length });
        }
        var casRe = /\b\d{2,7}-\d{2}-\d\b/g;
        while ((match = casRe.exec(value)) !== null) {
            ranges.push({ start: match.index, end: match.index + match[0].length });
        }
        return ranges;
    }

    function smartLinkRangeOverlaps(ranges, start, end) {
        return ranges.some(function (range) { return start < range.end && end > range.start; });
    }

    // Auditorium numbers are unique on the Lyngby campus, so "auditorium A081" or "room A083" names a place
    // without a building (Daniel, 2026-12-15, 02451 survey). Numbers and buildings from MazeMap's
    // "AUDITORIUM nn" places, 2026-12-15. The room is sent as "A81" so the resolver looks up the auditorium,
    // not a room 081 in the same building.
    var AUDITORIUM_BUILDINGS = {
        11: '308', 12: '308', 13: '308', 21: '341', 22: '341', 23: '341',
        32: '306', 33: '306', 34: '306', 35: '306',
        41: '303A', 42: '303A', 43: '303A', 44: '303A', 45: '303A', 46: '303A', 47: '303A', 48: '303A', 49: '303A',
        53: '208', 54: '208', 71: '421', 72: '421', 73: '421', 74: '421', 81: '116', 82: '116', 83: '116', 91: '372'
    };
    var AUDITORIUM_ONLY_SOURCE = '\\b(?:auditori(?:um|et)|aud\\.?)\\s*A?0*([1-9][0-9])\\b|\\b(?:room|lokale|rum)\\s+A0?([1-9][0-9])\\b';

    function isRoomishText(value) {
        var v = String(value || '');
        if (new RegExp(AUDITORIUM_ONLY_SOURCE, 'i').test(v)) return true;
        return /\d{3}/.test(v) && /(bygning|building|auditorium|\baud\b|\bB\s*[.\s]*\d{3}|\b\d{3}\s*[.\-]\s*\d)/i.test(v);
    }

    function getSmartRoomMatches(text) {
        var value = String(text || '');
        if (!value) return [];
        if (!isRoomishText(value)) return [];

        var matches = [];
        var match;

        var reAud = new RegExp(AUDITORIUM_ONLY_SOURCE, 'gi');
        while ((match = reAud.exec(value)) !== null) {
            var audNo = parseInt(match[1] || match[2], 10);
            if (!AUDITORIUM_BUILDINGS[audNo]) continue;
            matches.push({ start: match.index, end: match.index + match[0].length, building: AUDITORIUM_BUILDINGS[audNo], room: 'A' + audNo, text: match[0] });
        }

        var reA = /\b(?:Building|Bygning|B)\s*([0-9]{3}[A-Za-z]?)\s*(?:,|\s)\s*(?:Room|Lokale|Lok\.?|Rum|R|Auditorium|Aud\.?|Seminar(?:\s*Room)?|Group(?:\s*Room)?|Exercise(?:\s*Room)?|AUD|SA)\s*(R?[0-9]{1,2}(?:\.[0-9A-Za-z]{1,3}){1,3}|[0-9]{1,4}[A-Za-z]?)\b/gi;
        while ((match = reA.exec(value)) !== null) {
            matches.push({ start: match.index, end: match.index + match[0].length, building: match[1], room: match[2], text: match[0] });
        }

        var reD2 = /\bB\s*[.\s]*([0-9]{3}[A-Za-z]?)\s*\/\s*aud(?:itorium)?\.?\s*([0-9]{1,4}[A-Za-z]?)\b/gi;
        while ((match = reD2.exec(value)) !== null) {
            matches.push({ start: match.index, end: match.index + match[0].length, building: match[1], room: match[2], text: match[0] });
        }

        var reD = /\bB\s*[.\s]*([0-9]{3}[A-Za-z]?)\s*\/\s*(?:aud(?:itorium)?\.?\s*)?([0-9]{1,4}[A-Za-z]?)\b/gi;
        while ((match = reD.exec(value)) !== null) {
            var full = match[0] || '';
            var token = match[2] || '';
            var fullUpper = full.toUpperCase();
            var tokenUpper = String(token).toUpperCase();
            var offset = fullUpper.lastIndexOf(tokenUpper);
            if (offset < 0) offset = full.length - token.length;
            var absStart = match.index + offset;
            matches.push({ start: absStart, end: absStart + token.length, building: match[1], room: token, text: token });
        }

        var reE = /\bB\s*[.\s]*([0-9]{3}[A-Za-z]?)\s*\/\s*([0-9]{1,4}[A-Za-z]?(?:\s*,\s*[0-9]{1,4}[A-Za-z]?)+)\b/gi;
        while ((match = reE.exec(value)) !== null) {
            var building = match[1];
            var list = match[2] || '';
            if (!list) continue;
            var full2 = match[0] || '';
            var baseOffset = full2.toUpperCase().indexOf(list.toUpperCase());
            if (baseOffset < 0) baseOffset = full2.length - list.length;
            var baseAbs = match.index + baseOffset;

            var tokRe = /[0-9]{1,4}[A-Za-z]?/g;
            var tokMatch;
            while ((tokMatch = tokRe.exec(list)) !== null) {
                var token2 = tokMatch[0];
                if (!token2) continue;
                matches.push({
                    start: baseAbs + tokMatch.index,
                    end: baseAbs + tokMatch.index + token2.length,
                    building: building,
                    room: token2,
                    text: token2
                });
            }
        }

        var reB = /\bB?\s*([0-9]{3}[A-Za-z]?)\s*[.\-]\s*([A-Za-z]?\s*[0-9]{1,4}[A-Za-z]?)\b/g;
        while ((match = reB.exec(value)) !== null) {
            var roomRaw = (match[2] || '').replace(/\s+/g, '');
            var tail = value.slice(match.index + match[0].length, match.index + match[0].length + 12);
            if (/^\s*(?:KB|MB|GB|TB)\b/i.test(tail)) continue;
            // "800 - 3" is arithmetic (evaluering: "svarprocent 362 / (800 - 3)"),
            // not a room: DTU rooms are written 306-031 or 116-81.
            if (/\s-\s/.test(match[0]) && /^[0-9]{1,2}$/.test(roomRaw)) continue;
            if (match[0].indexOf('.') !== -1) {
                var digits = roomRaw.replace(/[^0-9]/g, '');
                if (digits.length > 0 && digits.length <= 2) continue;
                if (/[KMGT]$/i.test(roomRaw) && /^\s*B\b/i.test(tail)) continue;
            }
            matches.push({
                start: match.index,
                end: match.index + match[0].length,
                building: match[1],
                room: roomRaw,
                text: match[0]
            });
        }

        var reC = /\b(?:Building|Bygning)\s*([0-9]{3}[A-Za-z]?)\b/gi;
        while ((match = reC.exec(value)) !== null) {
            matches.push({
                start: match.index,
                end: match.index + match[0].length,
                building: match[1],
                room: '',
                text: match[0]
            });
        }

        // Keep book identifiers intact so the textbook scanner can read them.
        // A hyphenated ISBN can contain a room-shaped token such as "978-0".
        var protectedRanges = getSmartLinkProtectedRanges(value);
        matches = matches.filter(function (room) {
            return !smartLinkRangeOverlaps(protectedRanges, room.start, room.end);
        });
        if (!matches.length) return [];
        // Some patterns end in \s*[A-Za-z]?\b and so swallow the space before the
        // next word ("B116-A081 and"); keep the link to the room text itself.
        matches.forEach(function (m) {
            var lead = m.text.length - m.text.replace(/^\s+/, '').length;
            var trail = m.text.length - m.text.replace(/\s+$/, '').length;
            if (!lead && !trail) return;
            m.start += lead;
            m.end -= trail;
            m.text = m.text.slice(lead, m.text.length - trail);
        });
        matches.sort(function (a, b) {
            if (a.start !== b.start) return a.start - b.start;
            return b.end - a.end;
        });

        var out = [];
        var lastEnd = -1;
        for (var i = 0; i < matches.length; i++) {
            var current = matches[i];
            if (!current || current.start < lastEnd) continue;
            lastEnd = current.end;
            out.push(current);
        }
        return out;
    }

    // DTU course codes as the rest of the extension reads them: two digits,
    // then three digits or capitals (02451, 41B02), or two capitals and three
    // digits (KU002, MA100, LY300: kurser lists these too). Capitals only, so
    // words such as "10min" are not course codes; only catalogue codes link.
    var SMART_COURSE_CODE_SOURCE = '\\d{2}[0-9A-Z]{3}|[A-Z]{2}\\d{3}';

    function hasSmartCourseCandidate(text) {
        var re = new RegExp('\\b(?:' + SMART_COURSE_CODE_SOURCE + ')\\b');
        return re.test(String(text || ''));
    }

    function getSmartCourseMatches(text) {
        var value = String(text || '');
        if (!value || value.length < 5) return [];
        if (!hasSmartCourseCandidate(value)) return [];

        var protectedRanges = getSmartLinkProtectedRanges(value);
        var re = new RegExp('\\b(' + SMART_COURSE_CODE_SOURCE + ')\\b', 'g');
        var matches = [];
        var match;
        while ((match = re.exec(value)) !== null) {
            var start = match.index;
            var end = start + match[0].length;
            if (smartLinkRangeOverlaps(protectedRanges, start, end)) continue;
            var before = start > 0 ? value.charAt(start - 1) : '';
            var after = end < value.length ? value.charAt(end) : '';
            // Decimals and version numbers ("02451.5") are not course numbers.
            if (after === '.' && /[0-9]/.test(value.charAt(end + 1))) continue;
            if (before === '.' && /[0-9]/.test(value.charAt(start - 2))) continue;
            // A code already inside a web address stays as written; the page
            // did not linkify it and neither do we. Slashes in prose lists
            // ("01017/01019") have no /course/ before the code.
            var head = value.slice(Math.max(0, start - 48), start);
            if (/(?:https?:\/\/|www\.|\/course\/)[^\s]*$/i.test(head)) continue;
            matches.push({
                start: start,
                end: end,
                code: String(match[1] || '').toUpperCase(),
                text: match[0]
            });
        }
        return matches;
    }

    function getKnownSmartCourseMatches(text, catalogue) {
        if (!catalogue) return [];
        return getSmartCourseMatches(text).filter(function (m) {
            return Object.prototype.hasOwnProperty.call(catalogue, m.code);
        });
    }

    // Room and course matches in one text node, tagged by kind, sorted and
    // without overlaps. On a shared start the longer match wins.
    function getSmartLinkMatches(text, includeRooms, includeCourses) {
        var matches = [];
        if (includeRooms) {
            getSmartRoomMatches(text).forEach(function (m) { m.kind = 'room'; matches.push(m); });
        }
        if (includeCourses && smartCourseCatalogue) {
            getKnownSmartCourseMatches(text, smartCourseCatalogue).forEach(function (m) {
                m.kind = 'course';
                m.name = smartCourseCatalogue[m.code] || '';
                matches.push(m);
            });
        }
        matches.sort(function (a, b) {
            if (a.start !== b.start) return a.start - b.start;
            return (b.end - b.start) - (a.end - a.start);
        });
        var out = [];
        var lastEnd = -1;
        for (var i = 0; i < matches.length; i++) {
            if (!matches[i] || matches[i].start < lastEnd) continue;
            lastEnd = matches[i].end;
            out.push(matches[i]);
        }
        return out;
    }

    function isSmartRoomLinkerSkippableElement(el) {
        if (!el || el.nodeType !== 1) return true;
        // .textLayer is pdf.js's invisible text over the page picture: a link there draws a second copy of the text.
        if (el.closest && el.closest('[data-dtu-mazemap-link],[data-dtu-course-link],[data-dtu-ext],.textLayer')) return true;
        var tag = (el.tagName || '').toUpperCase();
        if (!tag) return true;
        if (tag === 'A' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return true;
        if (tag === 'CODE' || tag === 'PRE') return true;
        if (el.isContentEditable) return true;
        // A link inside another control would fire both on one click.
        if (el.closest && el.closest('a, label, summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="option"], [role="treeitem"], [onclick]')) return true;
        return false;
    }

    function wrapSmartLinksInTextNode(textNode) {
        if (!textNode || textNode.nodeType !== 3) return 0;
        var parent = textNode.parentElement;
        if (!parent || isSmartRoomLinkerSkippableElement(parent)) return 0;

        var text = textNode.nodeValue || '';
        var matches = getSmartLinkMatches(text,
            shouldRunSmartRoomLinkerInThisWindow(),
            shouldRunSmartCourseLinkerInThisWindow() && !!smartCourseCatalogue);
        if (!matches.length) return 0;

        var frag = document.createDocumentFragment();
        var last = 0;
        for (var i = 0; i < matches.length; i++) {
            var match = matches[i];
            if (!match) continue;
            if (match.start > last) frag.appendChild(document.createTextNode(text.slice(last, match.start)));
            if (match.kind === 'course') {
                frag.appendChild(createSmartCourseLink(match.code, match.text, match.name || ''));
            } else {
                frag.appendChild(createMazemapSmartLink(match.building, match.room || '', match.text));
            }
            last = match.end;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        if (isInsideD2lCard(parent)) raiseAboveCardLink(frag);
        var added = Array.prototype.slice.call(frag.childNodes).filter(function (n) { return n.nodeType === 1; });
        parent.replaceChild(frag, textNode);
        added.forEach(fitSmartLinkToBackground);
        return matches.length;
    }

    // Our link blue is for plain page text. On a coloured band (CampusNet's red box header, 2026-12-16: blue on
    // dark red, contrast 1.95) it would be hard to read: there the link takes the text colour DTU gave that band,
    // keeping its dotted underline.
    function fitSmartLinkToBackground(anchor) {
        if (!anchor || !anchor.style || !anchor.parentElement) return;
        var bg = dom.solidBackgroundBehind(anchor.parentElement);
        var fg = dom.parseRgb(getComputedStyle(anchor).color);
        if (!bg || !fg || dom.contrastRatio(fg, bg) >= 3) return;
        anchor.style.setProperty('color', 'inherit', 'important');
        anchor.style.setProperty('border-bottom-color', 'currentColor', 'important');
    }

    // A D2L card (My Courses tile) lays its own link over the whole card, so a click on our link opened the course
    // (Daniel, 2026-12-11). Lift our links above it. Ancestors are walked across shadow roots: the text is slotted.
    function isInsideD2lCard(el) {
        for (var n = el; n; n = n.parentNode || n.host) {
            if (n.nodeType === 1 && n.tagName === 'D2L-CARD') return true;
        }
        return false;
    }

    function raiseAboveCardLink(frag) {
        frag.querySelectorAll('a[data-dtu-course-link], a[data-dtu-mazemap-link]').forEach(function (a) {
            a.style.setProperty('position', 'relative', 'important');
            a.style.setProperty('z-index', '2', 'important');
        });
    }

    function createMazemapSmartLinkHtmlElement(doc, building, room, labelText) {
        if (!doc || !doc.createElement) return null;
        var normalizedBuilding = normalizeMazemapBuilding(building);
        var normalizedRoom = normalizeMazemapRoom(room);
        if (!normalizedBuilding) return null;

        var query = normalizedRoom ? (normalizedBuilding + '-' + normalizedRoom) : ('Bygning ' + normalizedBuilding);
        var href = buildMazemapSearchUrl(query);

        var anchor = doc.createElement('a');
        anchor.setAttribute('data-dtu-mazemap-link', '1');
        anchor.setAttribute('data-dtu-mazemap-building', normalizedBuilding);
        if (normalizedRoom) anchor.setAttribute('data-dtu-mazemap-room', normalizedRoom);
        anchor.setAttribute('data-dtu-mazemap-text', String(labelText || query));
        anchor.setAttribute('href', href);
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.setAttribute('title', normalizedRoom ? 'Open in MazeMap (click to resolve exact location)' : 'Open building in MazeMap');
        anchor.setAttribute('style', getMazemapInlineLinkStyleString() + 'padding:0 !important;display:inline;line-height:inherit;');

        // Inline colour first: darkmode.css repaints unmarked spans with the
        // body text colour, which made the link indistinguishable from prose.
        var txt = doc.createElement('span');
        txt.setAttribute('style', 'color:inherit !important;');
        txt.textContent = String(labelText || query);
        anchor.appendChild(txt);

        var icon = doc.createElement('span');
        icon.setAttribute('data-dtu-mazemap-icon', '1');
        icon.setAttribute('aria-hidden', 'true');
        setMazemapPinIcon(icon);
        icon.setAttribute('style', 'color:inherit !important;display:inline;margin-left:4px;font-size:0.95em;opacity:0.9;text-decoration:none;');
        anchor.appendChild(icon);

        return anchor;
    }

    function createSmartCourseLinkHtmlElement(doc, code, labelText, courseName) {
        if (!doc || !doc.createElement) return null;
        var normalized = String(code || '').toUpperCase();
        if (!normalized) return null;

        var anchor = doc.createElement('a');
        anchor.setAttribute('data-dtu-course-link', '1');
        anchor.setAttribute('data-dtu-course-code', normalized);
        anchor.setAttribute('data-dtu-course-text', String(labelText || normalized));
        anchor.setAttribute('href', buildKurserCourseUrl(normalized));
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        anchor.setAttribute('title', courseLinkTitle(normalized, courseName));
        anchor.setAttribute('style', getSmartCourseInlineLinkStyleString() + 'padding:0 !important;display:inline;line-height:inherit;');

        var txt = doc.createElement('span');
        txt.setAttribute('style', 'color:inherit !important;');
        txt.textContent = String(labelText || normalized);
        anchor.appendChild(txt);
        return anchor;
    }

    function linkifyD2lHtmlBlockAttribute(block) {
        if (!block || !block.getAttribute || !block.setAttribute) return false;
        var raw = String(block.getAttribute('html') || '');
        if (!raw) return false;
        if (raw.indexOf('data-dtu-mazemap-link') !== -1) return false;
        if (raw.indexOf('data-dtu-course-link') !== -1) return false;
        var roomRuns = shouldRunSmartRoomLinkerInThisWindow();
        var courseRuns = shouldRunSmartCourseLinkerInThisWindow() && !!smartCourseCatalogue;
        var roomish = isRoomishText(raw);
        if (!((roomRuns && roomish) || (courseRuns && hasSmartCourseCandidate(raw)))) return false;

        var doc;
        try {
            doc = new DOMParser().parseFromString(raw, 'text/html');
        } catch (eParse) {
            return false;
        }
        if (!doc || !doc.body) return false;

        var did = false;
        var replaced = 0;
        var maxReplacements = 40;
        var nodes = [];

        try {
            var walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null);
            var node;
            while ((node = walker.nextNode())) nodes.push(node);
        } catch (eWalk) {
            return false;
        }

        for (var i = 0; i < nodes.length; i++) {
            if (replaced >= maxReplacements) break;
            var textNode = nodes[i];
            if (!textNode || textNode.nodeType !== 3) continue;
            var parent = textNode.parentNode;
            if (!parent) continue;
            var tag = (parent.nodeName || '').toUpperCase();
            if (tag === 'A' || tag === 'SCRIPT' || tag === 'STYLE') continue;

            var text = textNode.nodeValue || '';
            var matches = getSmartLinkMatches(text, roomRuns, courseRuns);
            if (!matches.length) continue;

            var frag = doc.createDocumentFragment();
            var last = 0;
            for (var j = 0; j < matches.length; j++) {
                if (replaced >= maxReplacements) break;
                var match = matches[j];
                if (!match) continue;
                if (match.start > last) frag.appendChild(doc.createTextNode(text.slice(last, match.start)));
                var anchor = match.kind === 'course'
                    ? createSmartCourseLinkHtmlElement(doc, match.code, match.text, match.name || '')
                    : createMazemapSmartLinkHtmlElement(doc, match.building, match.room || '', match.text);
                if (anchor) {
                    frag.appendChild(anchor);
                    replaced++;
                    did = true;
                } else {
                    frag.appendChild(doc.createTextNode(text.slice(match.start, match.end)));
                }
                last = match.end;
            }
            if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)));
            try { parent.replaceChild(frag, textNode); } catch (eReplace) { }
        }

        if (!did) return false;
        var out = '';
        try { out = doc.body.innerHTML; } catch (eSer) { out = ''; }
        if (!out || out === raw) return false;

        try {
            block.setAttribute('html', out);
            try { block.html = out; } catch (eProp) { }
            return true;
        } catch (eSet) {
            return false;
        }
    }

    function linkifyD2lHtmlBlocksInRoot(root) {
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (!root || !root.querySelectorAll) return;
        var blocks = root.querySelectorAll('d2l-html-block[html]');
        if (!blocks || !blocks.length) return;
        ensureMazemapGlobalClickHandler();
        for (var i = 0; i < blocks.length && i < 80; i++) {
            linkifyD2lHtmlBlockAttribute(blocks[i]);
        }
    }

    function runSmartRoomLinkerScan(rootNode) {
        if (!shouldRunSmartLinkerInThisWindow()) return;
        ensureSmartCourseCatalogue();

        var root = (rootNode && (rootNode.nodeType === 1 || rootNode.nodeType === 11))
            ? rootNode
            : (document.body || document.documentElement);
        if (!root) return;

        var now = Date.now();
        if (!rootNode) {
            if (smartRoomLinkerDidFullScan && (now - smartRoomLinkerLastScanTs) < 8000) return;
            smartRoomLinkerDidFullScan = true;
        }
        smartRoomLinkerLastScanTs = now;

        ensureMazemapSmartRoomStyles();
        ensureMazemapGlobalClickHandler();

        var isShadow = root && root.nodeType === 11;
        try {
            if (window.location.hostname === 'learn.inside.dtu.dk' && !isShadow) {
                linkifyD2lHtmlBlocksInRoot(root);
            }
        } catch (ePatch) { }

        var roomRuns = shouldRunSmartRoomLinkerInThisWindow();
        var courseRuns = shouldRunSmartCourseLinkerInThisWindow();
        var isHtmlBlockRendered = (!isShadow && root.nodeType === 1 && root.classList && root.classList.contains('d2l-html-block-rendered'));
        var maxTextNodes = (isShadow || isHtmlBlockRendered) ? 1600 : 420;
        var maxMs = (isShadow || isHtmlBlockRendered) ? 85 : 28;
        var start = Date.now();
        var processed = 0;

        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                try {
                    if (!node || node.nodeType !== 3) return NodeFilter.FILTER_REJECT;
                    var p = node.parentElement;
                    if (!p || isSmartRoomLinkerSkippableElement(p)) return NodeFilter.FILTER_REJECT;
                    if (smartRoomLinkerSeenTextNodes.has(node)) return NodeFilter.FILTER_REJECT;
                    var v = node.nodeValue || '';
                    if (!v || v.length < 5 || (!/\d{3}/.test(v) && !isRoomishText(v))) {
                        smartRoomLinkerSeenTextNodes.add(node);
                        return NodeFilter.FILTER_REJECT;
                    }
                    var roomish = isRoomishText(v);
                    var courseCandidate = hasSmartCourseCandidate(v);
                    if ((roomRuns && roomish)
                        || (courseRuns && smartCourseCatalogue && courseCandidate)) {
                        return NodeFilter.FILTER_ACCEPT;
                    }
                    // Left unmarked when a feature that could use this text is
                    // off or the course catalogue has not landed yet, so the
                    // scan after a toggle or the load can still read it.
                    if (roomish || courseCandidate) return NodeFilter.FILTER_REJECT;
                    smartRoomLinkerSeenTextNodes.add(node);
                    return NodeFilter.FILTER_REJECT;
                } catch (e0) {
                    return NodeFilter.FILTER_REJECT;
                }
            }
        }, false);

        var current;
        while ((current = walker.nextNode())) {
            processed++;
            wrapSmartLinksInTextNode(current);
            if (processed >= maxTextNodes) break;
            if ((Date.now() - start) > maxMs) break;
        }
    }

    function scheduleSmartRoomLinkerScan(rootNode, delayMs) {
        if (!shouldRunSmartLinkerInThisWindow()) return;
        ensureSmartCourseCatalogue();
        if (!rootNode) {
            smartRoomLinkerPendingFull = true;
            if (smartLinkerNeedsShadowSweep) {
                smartLinkerNeedsShadowSweep = false;
                scheduleSmartRoomLinkerShadowSweep((delayMs || 420) + 60);
            }
        } else if (smartRoomLinkerPendingRoots.indexOf(rootNode) < 0) smartRoomLinkerPendingRoots.push(rootNode);
        if (smartRoomLinkerTimer) return;
        smartRoomLinkerTimer = setTimeout(function () {
            smartRoomLinkerTimer = null;
            var roots = smartRoomLinkerPendingRoots;
            var full = smartRoomLinkerPendingFull;
            smartRoomLinkerPendingRoots = [];
            smartRoomLinkerPendingFull = false;
            var start = Date.now();
            if (full) { try { runSmartRoomLinkerScan(null); } catch (eFull) { } }
            for (var i = 0; i < roots.length; i++) {
                // Each scan has its own small budget; past 120 ms the rest waits for the next timer.
                if (Date.now() - start > 120) {
                    roots.slice(i).forEach(function (r) { scheduleSmartRoomLinkerScan(r, 200); });
                    break;
                }
                try { runSmartRoomLinkerScan(roots[i]); } catch (e0) { }
            }
        }, delayMs || 420);
    }

    function seedSmartRoomLinkerShadowRoot(shadowRoot) {
        if (!shadowRoot || shadowRoot.nodeType !== 11) return;
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        var featureMask = (shouldRunSmartRoomLinkerInThisWindow() ? 1 : 0)
            | (shouldRunSmartCourseLinkerInThisWindow() ? 2 : 0);
        if (!featureMask) return;
        if (smartRoomLinkerScannedShadowRoots.get(shadowRoot) === featureMask) return;
        smartRoomLinkerScannedShadowRoots.set(shadowRoot, featureMask);

        try {
            var targets = [];
            if (shadowRoot.querySelectorAll) {
                shadowRoot.querySelectorAll('.d2l-html-block-rendered').forEach(function (el) { targets.push(el); });
                shadowRoot.querySelectorAll('.d2l-datalist, .vui-list, .d2l-datalist-no-padding').forEach(function (el) { targets.push(el); });
            }
            if (targets.length) {
                for (var i = 0; i < targets.length && i < 12; i++) {
                    scheduleSmartRoomLinkerScan(targets[i], 520);
                }
                scheduleSmartRoomLinkerScan(shadowRoot, 820);
                try { seedSmartRoomLinkerNestedShadowRoots(shadowRoot); } catch (eNest0) { }
                return;
            }
        } catch (e1) { }

        scheduleSmartRoomLinkerScan(shadowRoot, 650);
        try { seedSmartRoomLinkerNestedShadowRoots(shadowRoot); } catch (eNest1) { }
    }

    function seedSmartRoomLinkerNestedShadowRoots(shadowRoot) {
        if (!shadowRoot || shadowRoot.nodeType !== 11 || !shadowRoot.querySelectorAll) return;
        var walker = document.createTreeWalker(shadowRoot, NodeFilter.SHOW_ELEMENT, null);
        var node = walker.nextNode();
        var scanned = 0;
        var start = Date.now();
        while (node) {
            scanned++;
            if (node.shadowRoot) seedSmartRoomLinkerShadowRoot(node.shadowRoot);
            if (scanned > 800) break;
            if ((Date.now() - start) > 35) break;
            node = walker.nextNode();
        }
    }

    // Text drawn into a D2L shadow root after the first sweep (the My Courses tiles) was never linked in light mode:
    // nothing watched the shadow roots there (Daniel, 2026-12-16). Each new D2L shadow root is watched for a few
    // seconds while it fills in.
    var SHADOW_FILL_WATCH_MS = 8000;
    function watchNewShadowRoot(e) {
        // Dark mode: the dark engine's rescans link them (17 to 19 of 19 tiles in 6 s, measured 2026-12-16); this
        // watcher added nothing there.
        if (isDarkModeEnabled() || !shouldRunSmartLinkerInThisWindow()) return;
        var host = e && e.composedPath ? e.composedPath()[0] : null;
        var root = host && host.shadowRoot;
        if (!root || !/^d2l-/i.test(host.tagName || '')) return;
        var timer = 0;
        var observer = new MutationObserver(function () {
            if (timer) return;
            timer = setTimeout(function () { timer = 0; scheduleSmartRoomLinkerScan(root, 0); }, 250);
        });
        observer.observe(root, { childList: true, subtree: true, characterData: true });
        setTimeout(function () { observer.disconnect(); }, SHADOW_FILL_WATCH_MS);
    }
    if (typeof document !== 'undefined' && document.addEventListener && window.location.hostname === 'learn.inside.dtu.dk') {
        document.addEventListener('dtu-after-dark-shadow-attached', watchNewShadowRoot, true);
    }

    function scheduleSmartRoomLinkerShadowSweep(delayMs) {
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (!shouldRunSmartLinkerInThisWindow()) return;
        if (smartRoomLinkerShadowSweepTimer) return;
        smartRoomLinkerShadowSweepTimer = setTimeout(function () {
            smartRoomLinkerShadowSweepTimer = null;
            try {
                var base = document.body || document.documentElement;
                if (!base) return;

                var walker = document.createTreeWalker(base, NodeFilter.SHOW_ELEMENT, null);
                var node = walker.nextNode();
                var scanned = 0;
                var start = Date.now();
                while (node) {
                    scanned++;
                    var tag = (node.tagName || '').toLowerCase();
                    if (tag && tag.indexOf('d2l-') === 0 && node.shadowRoot) {
                        seedSmartRoomLinkerShadowRoot(node.shadowRoot);
                    }
                    if (scanned > 1800) break;
                    if ((Date.now() - start) > 55) break;
                    node = walker.nextNode();
                }
            } catch (e0) { }
        }, delayMs || 900);
    }

    function scheduleSmartRoomLinkerHtmlBlockProbe(delayMs) {
        if (window.location.hostname !== 'learn.inside.dtu.dk') return;
        if (!shouldRunSmartLinkerInThisWindow()) return;
        if (smartRoomLinkerHtmlBlockProbeTimer) return;
        smartRoomLinkerHtmlBlockProbeTimer = setTimeout(function () {
            smartRoomLinkerHtmlBlockProbeTimer = null;
            if (!shouldRunSmartLinkerInThisWindow()) return;
            ensureSmartCourseCatalogue();
            try {
                var blocks = document.querySelectorAll('d2l-html-block');
                for (var i = 0; i < blocks.length && i < 80; i++) {
                    var block = blocks[i];
                    try { linkifyD2lHtmlBlockAttribute(block); } catch (eLinkify) { }
                    if (block && block.shadowRoot) seedSmartRoomLinkerShadowRoot(block.shadowRoot);
                }
            } catch (e0) { }
        }, delayMs || 650);
    }

    function removeSmartCourseLinks() {
        smartLinkerNeedsShadowSweep = true;
        deepQueryAll('[data-dtu-course-link]', document).forEach(function (anchor) {
            try {
                var text = anchor.getAttribute('data-dtu-course-text') || (anchor.textContent || '');
                anchor.replaceWith(document.createTextNode(text));
            } catch (e0) { }
        });
    }

    function removeSmartRoomLinks() {
        smartLinkerNeedsShadowSweep = true;
        removeMazemapTooltip();
        deepQueryAll('[data-dtu-mazemap-link]', document).forEach(function (anchor) {
            try {
                var text = anchor.getAttribute('data-dtu-mazemap-text') || (anchor.textContent || '');
                anchor.replaceWith(document.createTextNode(text));
            } catch (e0) { }
        });
    }

    try {
        globalThis.DTUAfterDarkSmartRoomLinkerUi = {
            createMazemapSmartLink: createMazemapSmartLink,
            seedSmartRoomLinkerShadowRoot: seedSmartRoomLinkerShadowRoot,
            scheduleSmartRoomLinkerHtmlBlockProbe: scheduleSmartRoomLinkerHtmlBlockProbe,
            scheduleSmartRoomLinkerScan: scheduleSmartRoomLinkerScan,
            scheduleSmartCourseLinkerScan: scheduleSmartRoomLinkerScan,
            scheduleSmartRoomLinkerShadowSweep: scheduleSmartRoomLinkerShadowSweep,
            removeSmartRoomLinks: removeSmartRoomLinks,
            removeSmartCourseLinks: removeSmartCourseLinks
        };
    } catch (eUi) { }
})();
