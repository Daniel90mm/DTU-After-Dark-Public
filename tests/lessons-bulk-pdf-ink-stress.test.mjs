// Stress tests for writing teacher pen notes into a copy of a submitted PDF:
// byte preservation, valid incremental xref updates, hostile/corrupt PDFs, and
// unsafe annotation coordinates/text.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import vm from 'node:vm';
import { readSource } from './_harness.mjs';

const HARNESS_URL = new URL('./_harness.mjs', import.meta.url).href;

function loadInk() {
    const sb = { Blob, Response, DecompressionStream, Uint8Array, Math, Number, String, Object, Array, Set, Infinity, isFinite, parseInt, JSON };
    sb.globalThis = sb;
    vm.runInNewContext(readSource('darkmode.lessons-bulk.pdf-ink.js'), sb);
    return sb.DTUAfterDarkPdfInk;
}

function classicPdf(objs, { eol = '\r\n', trailing = '\n' } = {}) {
    let s = '%PDF-1.4\n';
    const off = {};
    const nums = Object.keys(objs).map(Number).sort((a, b) => a - b);
    for (const n of nums) {
        off[n] = s.length;
        s += n + ' 0 obj\n' + objs[n] + '\nendobj\n';
    }
    const xrefAt = s.length;
    const max = Math.max(...nums, 0);
    s += 'xref\n0 ' + (max + 1) + '\n0000000000 65535 f' + eol;
    for (let n = 1; n <= max; n++) {
        s += (off[n] != null ? String(off[n]).padStart(10, '0') + ' 00000 n' : '0000000000 00000 f') + eol;
    }
    s += 'trailer\n<< /Size ' + (max + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF' + trailing;
    return Buffer.from(s, 'latin1');
}

function pageObjects(pageExtra = '', { pagesExtra = ' /MediaBox [0 0 600 800]', kids = '[3 0 R]' } = {}) {
    return {
        1: '<< /Type /Catalog /Pages 2 0 R >>',
        2: '<< /Type /Pages /Kids ' + kids + ' /Count 1' + pagesExtra + ' >>',
        3: '<< /Type /Page /Parent 2 0 R' + pageExtra + ' >>'
    };
}

function lastStartxref(buf) {
    const s = buf.toString('latin1');
    const at = s.lastIndexOf('startxref');
    assert.ok(at >= 0, 'no startxref');
    return parseInt(s.slice(at + 9).trim(), 10);
}

function assertClassicIncremental(output, original) {
    const out = Buffer.from(output);
    assert.ok(out.subarray(0, original.length).equals(original), 'original bytes changed');
    const s = out.toString('latin1');
    const xrefAt = lastStartxref(out);
    assert.ok(s.startsWith('xref\n', xrefAt), 'startxref does not point at the xref table');
    const trailerAt = s.indexOf('trailer\n', xrefAt);
    assert.ok(trailerAt > xrefAt, 'no trailer after the xref table');
    const trailer = s.slice(trailerAt + 8);
    const size = Number((/\/Size (\d+)/.exec(trailer) || [])[1]);
    const prev = Number((/\/Prev (\d+)/.exec(trailer) || [])[1]);
    assert.ok(size > 0, 'missing /Size');
    assert.equal(prev, lastStartxref(original), '/Prev does not point at the previous xref');
    const lines = s.slice(xrefAt + 5, trailerAt).split('\n');
    for (let i = 0; i < lines.length;) {
        const header = lines[i++].replace(/\r$/, '');
        if (!header) continue;
        const hm = /^(\d+) (\d+)$/.exec(header);
        assert.ok(hm, 'bad xref subsection header: ' + header);
        const first = Number(hm[1]);
        const count = Number(hm[2]);
        assert.equal(count, 1, 'expected a one-object subsection');
        const em = /^(\d{10}) (\d{5}) n$/.exec(lines[i++].replace(/\r$/, ''));
        assert.ok(em, 'bad xref entry');
        const off = Number(em[1]);
        const gen = Number(em[2]);
        assert.ok(s.startsWith(first + ' ' + gen + ' obj\n', off), 'xref entry ' + first + ' points at the wrong object');
        assert.ok(first < size, '/Size is too small for object ' + first);
    }
}

function addClassicUpdate(input, num, body) {
    const prev = lastStartxref(input);
    const s = input.toString('latin1');
    const off = s.length;
    const obj = num + ' 0 obj\n' + body + '\nendobj\n';
    const xrefAt = off + obj.length;
    const oldTrailer = s.slice(prev);
    const oldSize = Number((/\/Size (\d+)/.exec(oldTrailer) || [])[1]) || 0;
    const size = Math.max(num + 1, oldSize);
    return Buffer.from(s + obj + 'xref\n' + num + ' 1\n' + String(off).padStart(10, '0')
        + ' 00000 n \r\ntrailer\n<< /Size ' + size + ' /Root 1 0 R /Prev ' + prev
        + ' >>\nstartxref\n' + xrefAt + '\n%%EOF\n', 'latin1');
}

function xrefStreamWithIndirectLengthAndAnnots() {
    const objs = {
        1: '<< /Type /Catalog /Pages 2 0 R >>',
        2: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 600 800] >>',
        3: '<< /Type /Page /Parent 2 0 R /Annots 5 0 R >>',
        4: '<< /Type /Annot /Subtype /Text /Rect [0 0 10 10] >>',
        5: '[4 0 R]'
    };
    const nums = Object.keys(objs).map(Number).sort((a, b) => a - b);
    let header = '';
    let body = '';
    nums.forEach((n) => { header += n + ' ' + body.length + ' '; body += objs[n] + '\n'; });
    const stmBody = header + body;
    let s = '%PDF-1.5\n';
    const lenOff = s.length;
    s += '8 0 obj\n' + stmBody.length + '\nendobj\n';
    const stmOff = s.length;
    s += '7 0 obj\n<< /Type /ObjStm /N ' + nums.length + ' /First ' + header.length
        + ' /Length 8 0 R >>\nstream\n' + stmBody + '\nendstream\nendobj\n';
    const xrefOff = s.length;
    const rows = [[0, 0, 0], [2, 7, 0], [2, 7, 1], [2, 7, 2], [2, 7, 3], [2, 7, 4],
        [1, stmOff, 0], [1, lenOff, 0], [1, xrefOff, 0]];
    const W = [1, 2, 2];
    let data = '';
    for (const row of rows) {
        for (let j = 0; j < 3; j++) {
            for (let b = W[j] - 1; b >= 0; b--) data += String.fromCharCode((row[j] >> (8 * b)) & 255);
        }
    }
    const index = '0 1 1 1 2 1 3 1 4 1 5 1 7 1 8 1 9 1';
    s += '9 0 obj\n<< /Type /XRef /Size 10 /Root 1 0 R /W [1 2 2] /Index [' + index
        + '] /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream\nendobj\nstartxref\n'
        + xrefOff + '\n%%EOF\n';
    return Buffer.from(s, 'latin1');
}

const stroke = { type: 'pspdfkit/ink', pageIndex: 0, lineWidth: 2, strokeColor: '#ff0000', lines: { points: [[[100, 100], [200, 150]]] } };

// Invariant 1: a corrupt object stream must be refused, not send the parser into
// an unbounded loop that never finishes the download.
test('a corrupt object stream with a huge /N hangs instead of failing', () => {
    const source = `
        import vm from 'node:vm';
        import { readSource } from ${JSON.stringify(HARNESS_URL)};
        const sb = { Blob, Response, DecompressionStream, Uint8Array, Math, Number, String, Object, Array, Set, Infinity, isFinite, parseInt, JSON };
        sb.globalThis = sb;
        vm.runInNewContext(readSource('darkmode.lessons-bulk.pdf-ink.js'), sb);
        let s = '%PDF-1.5\\n';
        const off1 = s.length;
        s += '1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n';
        const off10 = s.length;
        s += '10 0 obj\\n<< /Type /ObjStm /N 1000000000 /First 0 /Length 0 >>\\nstream\\n\\nendstream\\nendobj\\n';
        const xrefOff = s.length;
        const rows = [[0, 0, 0], [1, off1, 0], [2, 10, 0], [1, off10, 0], [1, xrefOff, 0]];
        const W = [1, 2, 2];
        let data = '';
        for (const row of rows) for (let j = 0; j < 3; j++) for (let b = W[j] - 1; b >= 0; b--) data += String.fromCharCode((row[j] >> (8 * b)) & 255);
        s += '11 0 obj\\n<< /Type /XRef /Size 12 /Root 1 0 R /W [1 2 2] /Index [0 1 1 1 2 1 10 1 11 1] /Length '
            + data.length + ' >>\\nstream\\n' + data + '\\nendstream\\nendobj\\nstartxref\\n' + xrefOff + '\\n%%EOF\\n';
        const pdf = Buffer.from(s, 'latin1');
        const stroke = { type: 'pspdfkit/ink', pageIndex: 0, lineWidth: 2, strokeColor: '#ff0000', lines: { points: [[[100, 100], [200, 150]]] } };
        try {
            const result = await sb.DTUAfterDarkPdfInk.addFeedbackAnnotations(new Uint8Array(pdf), [stroke]);
            const untouched = !!result && result.drawn === 0 && Buffer.from(result.bytes).equals(pdf);
            process.stdout.write(JSON.stringify({ ok: true, untouched }));
        } catch (err) {
            process.stdout.write(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
        }
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
        encoding: 'utf8',
        timeout: 1500,
        maxBuffer: 1024 * 1024
    });
    if (result.error) {
        assert.fail('addFeedbackAnnotations did not report failure within 1500 ms (' + (result.error.code || result.error.message) + ')');
    }
    assert.equal(result.status, 0, result.stderr || 'child exited with ' + result.status);
    const parsed = JSON.parse(result.stdout.trim().split('\n').pop());
    assert.ok(parsed.ok === false || parsed.untouched === true,
        'the corrupt object stream was neither refused nor returned untouched');
});

// Invariant 1: CRLF/LF xref tables, a missing final newline, an indirect /Annots
// array, a comment containing "endobj" and /MediaBox inherited through two Pages
// nodes must still produce a readable incremental update.
test('holds: CRLF, indirect /Annots, comments and inherited MediaBox produce valid updates', async () => {
    const ink = loadInk();
    const variants = [
        {
            name: 'CRLF',
            pdf: classicPdf(pageObjects(), { eol: '\r\n', trailing: '\r\n' })
        },
        {
            name: 'LF indirect Annots',
            pdf: classicPdf({
                ...pageObjects(' /Annots 5 0 R % endobj\n', { kids: '[6 0 R]' }),
                6: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
                4: '<< /Type /Annot /Subtype /Text /Rect [0 0 10 10] >>',
                5: '[4 0 R]'
            }, { eol: '\n', trailing: '' })
        }
    ];
    for (const v of variants) {
        const r = await ink.addFeedbackAnnotations(new Uint8Array(v.pdf), [stroke]);
        assert.equal(r.drawn, 1, v.name + ': stroke not drawn');
        assertClassicIncremental(r.bytes, v.pdf);
        const added = Buffer.from(r.bytes).subarray(v.pdf.length).toString('latin1');
        assert.match(added, /\/InkList \[\[100 700 200 650\]\]/, v.name + ': inherited MediaBox coordinates wrong');
        if (v.name === 'LF indirect Annots') {
            assert.match(added, /\/Annots \[4 0 R \d+ 0 R\]/, 'existing indirect annotations were lost');
        }
        const again = await ink.addFeedbackAnnotations(r.bytes, [stroke]);
        assert.equal(again.drawn, 1, v.name + ': output could not be read again');
    }
});

// Invariant 1: two earlier incremental updates and a /Prev chain must still be
// read and extended with the correct /Prev and xref offsets.
test('holds: two earlier incremental updates and a /Prev chain stay readable', async () => {
    const ink = loadInk();
    let pdf = classicPdf(pageObjects(' /Annots []'));
    pdf = addClassicUpdate(pdf, 3, '<< /Type /Page /Parent 2 0 R /Annots [] >>');
    pdf = addClassicUpdate(pdf, 4, '<< /Type /Annot /Subtype /Text /Rect [0 0 10 10] >>');
    const r = await ink.addFeedbackAnnotations(new Uint8Array(pdf), [stroke]);
    assert.equal(r.drawn, 1);
    assertClassicIncremental(r.bytes, pdf);
    const added = Buffer.from(r.bytes).subarray(pdf.length).toString('latin1');
    assert.match(added, /\/Annots \[\s*\d+ 0 R\]/);
    const again = await ink.addFeedbackAnnotations(r.bytes, [stroke]);
    assert.equal(again.drawn, 1);
});

// Invariant 1 and supported object/xref streams: an ObjStm whose /Length is an
// indirect object, with the page in that ObjStm and /Annots indirect, must still
// be updated and read again.
test('holds: object streams, indirect /Length and indirect /Annots work', async () => {
    const ink = loadInk();
    const pdf = xrefStreamWithIndirectLengthAndAnnots();
    const r = await ink.addFeedbackAnnotations(new Uint8Array(pdf), [stroke]);
    assert.equal(r.drawn, 1);
    assert.ok(Buffer.from(r.bytes).subarray(0, pdf.length).equals(pdf), 'original bytes changed');
    const added = Buffer.from(r.bytes).subarray(pdf.length).toString('latin1');
    assert.match(added, /\/Type \/XRef \/Size \d+ \/W \[1 4 2\]/);
    assert.match(added, /\/Prev \d+/);
    assert.match(added, /\/Annots \[4 0 R \d+ 0 R\]/);
    const again = await ink.addFeedbackAnnotations(r.bytes, [stroke]);
    assert.equal(again.drawn, 1);
});

// Invariant 1: negative and outside-page coordinates, NaN points and note text
// with parentheses, a backslash, Danish letters and emoji must not corrupt the
// incremental update.
test('holds: hostile coordinates and note text still produce a valid PDF', async () => {
    const ink = loadInk();
    const pdf = classicPdf(pageObjects());
    const annotations = [
        { type: 'pspdfkit/ink', pageIndex: 0, lineWidth: 2, strokeColor: '#ff0000', lines: { points: [[[-200, 100], [900, 1200]]] } },
        { type: 'pspdfkit/ink', pageIndex: 0, lineWidth: 2, strokeColor: '#ff0000', lines: { points: [[[NaN, 100], [200, NaN]]] } },
        { type: 'pspdfkit/note', pageIndex: 0, bbox: [100, 92, 32, 32], color: '#FFD000', text: { format: 'plain', value: '(a) \\ Ø 😀' } }
    ];
    const r = await ink.addFeedbackAnnotations(new Uint8Array(pdf), annotations);
    assert.equal(r.drawn, 2);
    assert.equal(r.skipped, 1);
    assertClassicIncremental(r.bytes, pdf);
    const added = Buffer.from(r.bytes).subarray(pdf.length).toString('latin1');
    assert.ok(!/\bNaN\b|\bInfinity\b|\bundefined\b/.test(added), 'invalid numeric token in the update');
    assert.match(added, /\/Rect \[-202 -402 902 702\]/);
    assert.ok(added.includes('/Contents <FEFF0028006100290020005C002000D80020D83DDE00>'), 'note text was not safely encoded');
});

// Invariant 1: a wrong startxref must be refused and the input must stay intact.
test('holds: a wrong startxref is refused without touching the input', async () => {
    const ink = loadInk();
    const good = classicPdf(pageObjects());
    const bad = Buffer.from(good.toString('latin1').replace(/startxref\n\d+/, 'startxref\n999999'), 'latin1');
    const input = new Uint8Array(bad);
    const before = Buffer.from(input);
    await assert.rejects(ink.addFeedbackAnnotations(input, [stroke]));
    assert.ok(Buffer.from(input).equals(before), 'the input bytes were modified');
});
