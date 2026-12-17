// Builds grade-data.json: every saved karakterer.dtu.dk grade page, parsed with the extension's own
// parseGradeDistribution (background.grades.js), so the Grades widget can draw the distribution without
// asking karakterer for terms the extension already ships.
//   node scripts/build-grade-data.mjs HTML_DIR [OUT=grade-data.json]
// HTML_DIR is crawl-exam-stats.mjs --html-dir output: HTML_DIR/CODE/Winter-2025.html (empty file = 404).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));

export function loadParser() {
    const ctx = { console, URL, encodeURIComponent };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['background.shared.js', 'background.grades.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
    return ctx.DTUAfterDarkGrades.parseGradeDistribution;
}

// Only the fields the widget reads; parseGradeDistribution recomputes nothing from them.
const KEEP = ['mode', 'counts', 'total', 'gradedTotal', 'passedTotal', 'failedTotal', 'average', 'passRate', 'passFailCounts', 'registered'];

export function buildGradeData(htmlDir, parse) {
    const courses = {};
    let pages = 0, usable = 0;
    for (const code of fs.readdirSync(htmlDir).sort()) {
        const dir = path.join(htmlDir, code);
        if (!fs.statSync(dir).isDirectory()) continue;
        const terms = {};
        for (const file of fs.readdirSync(dir).filter((f) => /^(Winter|Summer)-\d{4}\.html$/.test(f))) {
            pages++;
            const html = fs.readFileSync(path.join(dir, file), 'utf8');
            if (!html) continue;
            const data = parse(html);
            if (!data) continue;
            const kept = {};
            for (const k of KEEP) if (data[k] !== undefined) kept[k] = typeof data[k] === 'number' ? Math.round(data[k] * 1000) / 1000 : data[k];
            terms[file.replace('.html', '')] = kept;
            usable++;
        }
        if (Object.keys(terms).length) courses[code] = terms;
    }
    return { courses, pages, usable };
}

if (import.meta.url === 'file://' + process.argv[1]) {
    const [htmlDir, out = 'grade-data.json'] = process.argv.slice(2);
    if (!htmlDir) throw new Error('usage: node scripts/build-grade-data.mjs HTML_DIR [OUT]');
    const { courses, pages, usable } = buildGradeData(htmlDir, loadParser());
    const json = JSON.stringify({ v: 1, source: 'https://karakterer.dtu.dk', generatedAt: new Date().toISOString(), courses });
    fs.writeFileSync(out, json);
    console.error(Object.keys(courses).length + ' courses, ' + usable + ' distributions from ' + pages + ' pages, ' + Math.round(json.length / 1024) + ' KB');
}
