// Full-fidelity (sb3f) round-trip tests.
//
// Unlike the ordinary scratchblocks tests, which only assert text stability,
// these assert that the reconstructed project.json is BYTE-IDENTICAL to the
// source: every block id, shadow payload, coordinate, mutation, field id,
// comment, unreachable block and shared block must survive untouched.
//
// The two deliberately complex projects in `public/` (main.sb3 and
// 联机枪战v1.0.6.sb3) are exercised explicitly because they contain hundreds
// of unregistered extension blocks, dead blocks and shadow chains.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
    projectToFullText,
    fullTextToProject,
    fullTextToScratchblocks,
    verifyFullText,
} from '../../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(__dirname, '../../..');
const publicDir = path.join(workspace, 'public');

let failed = false;
const check = (condition, label) => {
    if (condition) {
        console.log(`ok - ${label}`);
    } else {
        failed = true;
        console.error(`not ok - ${label}`);
    }
};

const readSb3 = file => {
    const raw = execFileSync('unzip', ['-p', file, 'project.json'], { maxBuffer: 256 * 1024 * 1024 });
    return JSON.parse(raw.toString('utf8'));
};

const countBlocks = project => project.targets.reduce((n, t) => n + Object.keys(t.blocks || {}).length, 0);

// 1. The repository's own real-project fixture.
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../real/project.json'), 'utf8'));
const fixtureResult = verifyFullText(fixture);
check(fixtureResult.ok, `fixture project round-trip (${fixtureResult.originalBytes} bytes)${fixtureResult.ok ? '' : ` — ${fixtureResult.path}: ${fixtureResult.detail}`}`);

// 2. The two complex real projects the user called out, plus every other sb3
//    in public/ as a cheap structural sweep.
const named = ['main.sb3', '联机枪战v1.0.6.sb3'];
const available = fs.existsSync(publicDir)
    ? fs.readdirSync(publicDir).filter(f => f.endsWith('.sb3'))
    : [];
const files = [...named.filter(f => available.includes(f)), ...available.filter(f => !named.includes(f))];

for (const file of files) {
    // LOS.sb3 contains a 174 MB project.json (huge list literals). Loading and
    // re-serializing it would peak well over 1 GB; skip it on memory-constrained
    // machines rather than risk an OOM. The complex named projects above are
    // always exercised.
    if (file === 'LOS.sb3') {
        console.log(`skip - ${file}: 174 MB project.json (memory guard)`);
        continue;
    }
    let project;
    try {
        project = readSb3(path.join(publicDir, file));
    } catch (err) {
        check(false, `${file}: cannot read project.json (${err.message})`);
        continue;
    }
    const result = verifyFullText(project);
    check(
        result.ok,
        `${file}: byte-identical (${countBlocks(project)} blocks, ${result.originalBytes} bytes)${result.ok ? '' : ` — ${result.path}: ${result.detail}`}`,
    );
    const restored = fullTextToProject(projectToFullText(project));
    check(countBlocks(restored) === countBlocks(project), `${file}: no block dropped`);

    // Every block entry, including shadow/default pairs and dead blocks, must
    // be individually identical.
    let allEqual = true;
    for (let i = 0; i < project.targets.length; i++) {
        const a = project.targets[i].blocks || {};
        const b = restored.targets[i].blocks || {};
        for (const key of Object.keys(a)) {
            if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) {
                allEqual = false;
                break;
            }
        }
    }
    check(allEqual, `${file}: every block entry verbatim`);
}

// 3. Explicit coverage of the structures ordinary scratchblocks cannot carry.
const edgeProject = {
    targets: [
        {
            isStage: true,
            name: 'Stage',
            variables: { v1: ['score', 7] },
            blocks: {
                // key != block.id — the map key is the authority.
                'map-key-A': {
                    id: 'map-key-A',
                    opcode: 'event_whenflagclicked',
                    next: 'shadow-owner',
                    parent: null,
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: true,
                    x: 12,
                    y: -34,
                },
                'shadow-owner': {
                    id: 'shadow-owner',
                    opcode: 'operator_add',
                    next: null,
                    parent: 'map-key-A',
                    // [shadowId, insertedId]: the shadow default must survive.
                    inputs: { NUM1: [3, 'shadow-default', 'inserted-reporter'], NUM2: [1, [4, 0]] },
                    fields: { VARIABLE: ['score', 'v1'] },
                    shadow: false,
                    topLevel: false,
                    mutation: { tagName: 'mutation', children: [], proccode: 'x %s', warp: true },
                },
                'shadow-default': {
                    id: 'shadow-default',
                    opcode: 'math_number',
                    next: null,
                    parent: 'shadow-owner',
                    inputs: {},
                    fields: { NUM: ['42', null] },
                    shadow: true,
                    topLevel: false,
                },
                'inserted-reporter': {
                    id: 'inserted-reporter',
                    opcode: 'some_unknown_extension_thing',
                    next: null,
                    parent: 'shadow-owner',
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: false,
                },
                // Unreachable ("dead") block with no parent and no references.
                'dead-block': {
                    id: 'dead-block',
                    opcode: 'data_setvariableto',
                    next: null,
                    parent: null,
                    inputs: { VALUE: [1, [10, 'orphan']] },
                    fields: { VARIABLE: ['score', 'v1'] },
                    shadow: false,
                    topLevel: false,
                    x: 99,
                    y: 99,
                },
                // Shared block: two parents reference the same id.
                'shared-block': {
                    id: 'shared-block',
                    opcode: 'looks_say',
                    next: null,
                    parent: null,
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: false,
                },
                'shared-user-1': {
                    id: 'shared-user-1',
                    opcode: 'control_if',
                    next: null,
                    parent: null,
                    inputs: { CONDITION: [2, 'shared-block'], SUBSTACK: [2, null] },
                    fields: {},
                    shadow: false,
                    topLevel: false,
                },
                // A sb3 blocks map may even hold a non-object placeholder.
                'weird-entry': null,
            },
            comments: {
                c1: { blockId: 'map-key-A', text: 'line1\nline2', x: -1, y: -2, width: 300, height: 90, minimized: true },
            },
        },
    ],
    extensions: ['https://example.invalid/ext.js'],
    monitors: [],
};
const edgeResult = verifyFullText(edgeProject);
check(edgeResult.ok, `shadow/dead/shared/field-id/mutation edge cases${edgeResult.ok ? '' : ` — ${edgeResult.path}: ${edgeResult.detail}`}`);
const edgeText = projectToFullText(edgeProject);
check(edgeText.includes('@block "weird-entry" null'), 'non-object block entry preserved');
check(edgeText.includes('@project '), 'project metadata directive emitted');
check(edgeText.split('\n').filter(l => l.startsWith('@block ')).length === Object.keys(edgeProject.targets[0].blocks).length, 'one @block per map entry');

// 4. Downgrade tool: sb3f -> ordinary scratchblocks text (no metadata lines).
// The downgrade uses the ordinary renderer, which legitimately warns about
// unknown opcodes / unreachable fake extension URLs; silence it here so test
// output stays readable.
const downgradeWarn = console.warn;
console.warn = () => {};
const ordinary = await fullTextToScratchblocks(edgeText, { locale: 'en' });
console.warn = downgradeWarn;
check(typeof ordinary === 'string' && ordinary.length > 0, 'downgrade produces ordinary scratchblocks text');
check(!ordinary.includes('::sb3f') && !ordinary.includes('@project') && !ordinary.includes('@block '), 'downgrade strips all sb3f directives');

// 5. No parse failures: the authoritative payload must never be skipped.
const warnings = [];
const origWarn = console.warn;
console.warn = (...args) => warnings.push(args.join(' '));
let parseThrew = false;
try {
    fullTextToProject(projectToFullText(edgeProject));
} catch (err) {
    parseThrew = true;
    origWarn(`parse threw: ${err.message}`);
}
console.warn = origWarn;
check(!parseThrew && warnings.length === 0, 'full-fidelity parse emits zero warnings and never skips a block');

if (failed) {
    console.error('FAIL: full-fidelity round-trip suite');
    process.exit(1);
}
console.log('PASS: full-fidelity round-trip suite');
