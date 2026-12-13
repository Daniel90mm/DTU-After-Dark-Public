import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A nav item of ours that is in AFTER_DARK_NAV_ORDER but not in the fold selector is never folded into
// More, so it runs past the window edge (the Bus item once did). Keep the two lists the same.
const src = fs.readFileSync(new URL('../darkmode.learn-nav.js', import.meta.url), 'utf8');

test('every ordered After Dark nav item is also folded to fit', () => {
    const order = src.match(/AFTER_DARK_NAV_ORDER = \[([^\]]*)\]/)[1].match(/dtu-[a-z-]+-nav-item/g);
    const fold = src.match(/foldAfterDarkNavItemsToFit[\s\S]*?querySelectorAll\('([^']*)'\)/)[1];
    for (const cls of order) assert.ok(fold.includes(':scope > .' + cls), cls + ' missing from the fold selector');
});

test('My Course gets a Course description link to kurser.dtu.dk by course code', () => {
    assert.match(src, /getNavDropdownTargets\(\/\^My Course\$\/i\)/);
    assert.match(src, /'https:\/\/kurser\.dtu\.dk\/course\/' \+ encodeURIComponent\(courseCode\)/);
});
