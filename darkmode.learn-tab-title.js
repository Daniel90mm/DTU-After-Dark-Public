// Browser tab titles on DTU Learn start with the course code (idea pool fix 1, Daniel 2026-12-06).
// D2L writes "Assignments - 34034 Lasers and photonic systems, Fall 2026 - DTU Learn - ...", so a
// narrow tab shows only the page name. The code moves to the front; no word is added or removed.
(function () {
    'use strict';

    // "Page - COURSE Course name..." to "COURSE Page - Course name...". Anything else is returned as it is.
    // Course codes as the rest of the extension reads them (darkmode.participant-intel-host.js):
    // five digits, two digits then three digits or capitals (41B02, 23F11), or KU123. Letters
    // must be capitals, so a segment like "10min" is never read as a course. The patterns stay
    // inside this function so tests can lift the function on its own.
    function courseFirstTitle(title) {
        var m = /^(.+?) - (\d{2}[0-9A-Z]{3}|[Kk][Uu]\d{3})(?: (.*))?$/.exec(String(title || ''));
        if (!m || /^(?:\d{2}[0-9A-Z]{3}|[Kk][Uu]\d{3}) /.test(m[1])) return title;
        // A code at the end, or followed by a dash segment, has no course name after it.
        var rest = m[3] || '';
        if (rest.indexOf('- ') === 0) rest = rest.slice(2);
        return rest ? m[2] + ' ' + m[1] + ' - ' + rest : m[2] + ' ' + m[1];
    }

    function retitle() {
        var next = courseFirstTitle(document.title);
        if (next !== document.title) document.title = next;
    }

    function start() {
        retitle();
        // D2L changes the title without a reload (Content units), and may swap the <title> element.
        new MutationObserver(retitle).observe(document.head || document.documentElement, {
            childList: true, subtree: true, characterData: true
        });
    }

    if (window.top === window && location.hostname === 'learn.inside.dtu.dk') {
        if (document.head) start();
        else document.addEventListener('DOMContentLoaded', start);
    }
})();
