(function () {
    'use strict';

    var _settingsBridge = globalThis.DTUAfterDarkSettingsBridge;
    if (!_settingsBridge) throw new Error('darkmode.settings.footer.js loaded before darkmode.settings.bridge.js');
    var _settingsPause = globalThis.DTUAfterDarkSettingsPause;
    if (!_settingsPause || typeof _settingsPause.showPausedUrlRulesModal !== 'function') {
        throw new Error('darkmode.settings.footer.js loaded before darkmode.settings.pause.js');
    }

    var markExt = _settingsBridge.markExt;
    var showPausedUrlRulesModal = _settingsPause.showPausedUrlRulesModal;

    function getAfterDarkDisclaimerText() {
        return 'DTU After Dark is unofficial and not affiliated with DTU, Arcanic, or any service provider. '
            + 'Information shown (exam dates, deadlines, grades, bus times) may be inaccurate or outdated. '
            + 'Always verify critical information through official DTU channels. '
            + 'The developer(s) accept no responsibility for any consequences arising from the use of this extension.';
    }

    // The draft carries what a bug report needs to be reproduced. The page is given without its query
    // or hash (they can hold ids), and the student sees and can edit everything before sending.
    function getAfterDarkFeedbackContext() {
        var lines = [];
        // Which tool, not which course: ids in the path (course, unit, topic numbers) become N.
        try { lines.push('Page: ' + window.location.origin + window.location.pathname.replace(/\d{3,}/g, 'N')); } catch (e0) { }
        var version = '';
        try {
            var rt = (globalThis.browser && globalThis.browser.runtime) || (globalThis.chrome && globalThis.chrome.runtime);
            version = (rt && rt.getManifest && rt.getManifest().version) || '';
        } catch (e1) { }
        var ua = '';
        try { ua = String(navigator.userAgent || ''); } catch (e2) { }
        var m = ua.match(/(Firefox|Edg|OPR|Chrome)\/(\d+)/);
        var browserName = m ? ({ Edg: 'Edge', OPR: 'Opera' }[m[1]] || m[1]) + ' ' + m[2] : 'unknown browser';
        lines.push('Extension: ' + (version ? 'DTU After Dark ' + version : 'DTU After Dark') + ', ' + browserName);
        lines.push('Theme: ' + (_settingsBridge.isDarkModeEnabled() ? 'dark' : 'light')
            + (_settingsBridge.isFollowingDeviceTheme() ? ' (follows device)' : '')
            + ', accent ' + _settingsBridge.getAccentThemeId());
        var off = [];
        var keys = _settingsBridge.getFeatureKeys() || {};
        Object.keys(keys).forEach(function (name) {
            if (!_settingsBridge.isFeatureFlagEnabled(keys[name])) off.push(name);
        });
        if (!_settingsBridge.isBusEnabled()) off.push('bus');
        if (!_settingsBridge.isDeadlinesEnabled()) off.push('deadlines');
        lines.push('Features off: ' + (off.length ? off.join(', ') : 'none'));
        var os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'other';
        var media = function (q) { try { return window.matchMedia(q).matches; } catch (eM) { return false; } };
        var display = [];
        if (typeof window.innerWidth === 'number') display.push(window.innerWidth + 'x' + window.innerHeight + ' px', 'pixel ratio ' + Math.round((window.devicePixelRatio || 1) * 100) / 100);
        if (media('(forced-colors: active)')) display.push('high contrast');
        if (media('(prefers-reduced-motion: reduce)')) display.push('reduced motion');
        display.push('device ' + (media('(prefers-color-scheme: dark)') ? 'dark' : 'light'));
        lines.push('System: ' + os + ', ' + display.join(', '));
        try { lines.push('Page language: ' + (document.documentElement.lang || 'not set')); } catch (e4) { }
        return lines.join('\n');
    }

    // The draft the feedback button opens. The details block lists the setup, never the person:
    // no names, grades or page content; the user sees all of it and can delete any line.
    function buildAfterDarkFeedbackBody(problems) {
        var lines = ['Hi Daniel,', '', 'Idea or issue:', '', '', '', 'Technical details (delete anything you do not want to share):', getAfterDarkFeedbackContext()];
        var recent = (problems || []).slice(-3).map(function (p) { return '- ' + p.day + ' ' + p.text; });
        lines.push(recent.length ? 'Recent problems:\n' + recent.join('\n') : 'Recent problems: none');
        return lines.join('\n') + '\n';
    }

    // problems: from DTUAfterDarkRecentProblems.read(). Mail programs drop mailto links longer
    // than about 2000 characters, so the oldest problems go first until the link fits.
    function getAfterDarkDebugIdeasMailtoHref(problems) {
        var subject = 'DTU After Dark - Debug/Ideas';
        var list = Array.isArray(problems) ? problems.slice(-3) : [];
        var href;
        for (;;) {
            href = 'mailto:daniel-yttesen@hotmail.com?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(buildAfterDarkFeedbackBody(list));
            if (href.length <= 1900 || !list.length) return href;
            list = list.slice(1);
        }
    }

    function createAfterDarkDisclaimerFooter() {
        var disclaimerFooter = document.createElement('div');
        markExt(disclaimerFooter);
        disclaimerFooter.style.cssText = 'padding:12px 18px 14px;font-size:10.5px;line-height:1.45;color:var(--dtu-am-muted);border-top:1px solid var(--dtu-am-border);margin-top:auto;';

        var textNode = document.createElement('span');
        markExt(textNode);
        textNode.textContent = getAfterDarkDisclaimerText();
        disclaimerFooter.appendChild(textNode);

        var actionRow = document.createElement('div');
        markExt(actionRow);
        actionRow.style.cssText = 'display:flex;align-items:center;gap:18px;flex-wrap:nowrap;overflow-x:auto;margin-top:10px;padding-bottom:2px;';

        function applyFooterActionTextStyle(btn) {
            btn.style.cssText = 'display:inline-flex;align-items:center;justify-content:flex-start;'
                + 'appearance:none;-webkit-appearance:none;margin:0;padding:0;border:0;background:transparent;'
                + 'color:var(--dtu-am-active-text);font-size:11px;font-weight:700;line-height:1.45;cursor:pointer;'
                + 'white-space:nowrap;text-decoration:none;';
            try {
                btn.style.setProperty('background', 'transparent', 'important');
                btn.style.setProperty('background-color', 'transparent', 'important');
                btn.style.setProperty('background-image', 'none', 'important');
                btn.style.setProperty('border', '0', 'important');
                btn.style.setProperty('box-shadow', 'none', 'important');
            } catch (e00) { }
            btn.addEventListener('mouseenter', function () {
                try {
                    btn.style.textDecoration = 'underline';
                    btn.style.setProperty('background', 'transparent', 'important');
                    btn.style.setProperty('background-color', 'transparent', 'important');
                    btn.style.setProperty('box-shadow', 'none', 'important');
                } catch (e0) { }
            });
            btn.addEventListener('mouseleave', function () {
                try {
                    btn.style.textDecoration = 'none';
                    btn.style.setProperty('background', 'transparent', 'important');
                    btn.style.setProperty('background-color', 'transparent', 'important');
                    btn.style.setProperty('box-shadow', 'none', 'important');
                } catch (e1) { }
            });
            btn.addEventListener('mousedown', function () {
                try {
                    btn.style.setProperty('background', 'transparent', 'important');
                    btn.style.setProperty('background-color', 'transparent', 'important');
                    btn.style.setProperty('box-shadow', 'none', 'important');
                } catch (e2) { }
            });
            btn.addEventListener('mouseup', function () {
                try {
                    btn.style.setProperty('background', 'transparent', 'important');
                    btn.style.setProperty('background-color', 'transparent', 'important');
                    btn.style.setProperty('box-shadow', 'none', 'important');
                } catch (e3) { }
            });
            btn.addEventListener('focus', function () {
                try {
                    btn.style.setProperty('background', 'transparent', 'important');
                    btn.style.setProperty('background-color', 'transparent', 'important');
                    btn.style.setProperty('box-shadow', 'none', 'important');
                } catch (e4) { }
            });
        }

        var debugIdeasBtn = document.createElement('button');
        markExt(debugIdeasBtn);
        debugIdeasBtn.type = 'button';
        debugIdeasBtn.textContent = 'Send feedback or bug report';
        debugIdeasBtn.setAttribute('aria-label', 'Send feedback or bug report by email');
        applyFooterActionTextStyle(debugIdeasBtn);
        debugIdeasBtn.addEventListener('click', function (e) {
            try { if (e) e.preventDefault(); } catch (e0) { }
            try { if (e) e.stopPropagation(); } catch (e1) { }
            var recent = globalThis.DTUAfterDarkRecentProblems;
            Promise.resolve(recent ? recent.read() : []).catch(function () { return []; }).then(function (problems) {
                try { window.location.href = getAfterDarkDebugIdeasMailtoHref(problems); } catch (e2) { }
            });
        });
        actionRow.appendChild(debugIdeasBtn);

        var pausedUrlsBtn = document.createElement('button');
        markExt(pausedUrlsBtn);
        pausedUrlsBtn.type = 'button';
        pausedUrlsBtn.textContent = 'Paused URLs...';
        applyFooterActionTextStyle(pausedUrlsBtn);
        pausedUrlsBtn.addEventListener('click', function (e) {
            try { if (e) e.preventDefault(); } catch (e0) { }
            try { if (e) e.stopPropagation(); } catch (e1) { }
            showPausedUrlRulesModal({ reopenSettingsOnClose: true, initialFocus: 'add' });
        });
        actionRow.appendChild(pausedUrlsBtn);

        disclaimerFooter.appendChild(actionRow);
        return disclaimerFooter;
    }

    try {
        globalThis.DTUAfterDarkSettingsFooter = {
            getAfterDarkDisclaimerText: getAfterDarkDisclaimerText,
            getAfterDarkDebugIdeasMailtoHref: getAfterDarkDebugIdeasMailtoHref,
            createAfterDarkDisclaimerFooter: createAfterDarkDisclaimerFooter
        };
    } catch (eSettingsFooter) { }
})();
