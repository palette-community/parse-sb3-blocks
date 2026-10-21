// Regression: an unregistered/unknown opcode used as an INSERTED block (fed
// into another block's input) must NOT crash the forward render.
//
// Before the fix, parseInsertedBlock threw "Unknown block info for opcode ...".
// projectToSnippets runs on the forward path (toScratchblocks -> parseScript),
// so the throw propagated; scratch-git's sbTextForProject swallows it into
// `{ targets: {} }`, which blanks out EVERY .sb on import (silent data loss).
// parseInsertedBlock now degrades to an empty slot, mirroring parseScript's
// handling of unknown statement blocks (warn + skip).
import { projectToSnippets } from '../../src/index.js';

const project = {
    targets: [{
        isStage: false,
        name: 'S',
        comments: {},
        blocks: {
            // Known block with an input fed by an INSERTED (unknown) block:
            a: {
                opcode: 'motion_movesteps',
                next: null, parent: null, topLevel: true, x: 0, y: 0,
                inputs: { STEPS: [3, 'b', [1, [4, '10']]] },
                fields: {},
            },
            // Unknown extension opcode (extension not registered) plugged into
            // `a`'s STEPS input — this is what used to throw.
            b: {
                opcode: 'myext_unknown_reporter',
                next: null, parent: 'a', topLevel: false,
                inputs: {}, fields: {},
            },
        },
    }],
};

let threw = null;
let out;
try {
    out = await projectToSnippets(project, { locale: 'en' });
} catch (e) {
    threw = e;
}

const warn = console.warn;
const errs = [];
console.warn = (...a) => errs.push(a.join(' '));

let failed = false;
if (threw) {
    failed = true;
    console.error('FAIL: projectToSnippets threw on an unknown inserted block:', threw.message);
} else {
    const text = out.targets[0];
    const all = [...text.scripts, ...text.orphans].join('\n');
    if (!all.includes('move')) {
        failed = true;
        console.error('FAIL: parent block was not rendered:', JSON.stringify(all));
    }
    if (out.targets.length !== 1) {
        failed = true;
        console.error('FAIL: expected 1 target');
    }
}
console.warn = warn;

if (failed) process.exit(1);
console.log('PASS: unknown inserted block degrades gracefully (no crash, parent preserved)');
