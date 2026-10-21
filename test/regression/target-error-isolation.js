// Regression: a target whose blocks cannot be rendered must NOT sink the whole
// project.
//
// projectToSnippets renders every target in one call; a single un-renderable
// target used to throw out of the call, and scratch-git's sbTextForProject
// turned that into `{ targets: {} }` — blanking EVERY .sb on import (silent
// data loss for the whole project). Targets are now rendered with per-target
// error isolation: the failing one degrades to empty text, the rest survive.
import { projectToSnippets } from '../../src/index.js';

// Target 1 is deliberately malformed: a menu input whose menu block lacks the
// expected field key, which makes the renderer throw ("Non-existent key ...").
const project = {
    targets: [
        {
            isStage: false, name: 'Good', comments: {},
            blocks: {
                a: {
                    opcode: 'motion_movesteps', next: null, parent: null, topLevel: true, x: 0, y: 0,
                    inputs: { STEPS: [1, [4, '10']] }, fields: {},
                },
            },
        },
        {
            isStage: false, name: 'Bad', comments: {},
            blocks: {
                s: {
                    opcode: 'looks_switchcostumeto', next: null, parent: null, topLevel: true, x: 0, y: 0,
                    inputs: { COSTUME: [1, 'm'] }, fields: {},
                },
                m: {
                    opcode: 'looks_costume', next: null, parent: 's', topLevel: false,
                    inputs: {}, fields: { WRONGKEY: ['x', null] },
                },
            },
        },
    ],
};

let out;
let threw = null;
try {
    out = await projectToSnippets(project, { locale: 'en' });
} catch (e) {
    threw = e;
}

let failed = false;
const fail = (m) => { failed = true; console.error('FAIL:', m); };

if (threw) {
    fail(`projectToSnippets threw instead of isolating: ${threw.message}`);
} else {
    if (out.targets.length !== 2) fail(`expected 2 targets, got ${out.targets.length}`);
    if (out.positions.length !== 2) fail(`positions must stay index-aligned, got ${out.positions.length}`);

    // The healthy target must still render its blocks.
    const good = out.targets[0];
    const goodText = [...good.scripts, ...good.orphans].join('\n');
    if (!goodText.includes('move')) fail(`good target lost its blocks: ${JSON.stringify(goodText)}`);

    // The failing target degrades to empty text (not a missing target).
    const bad = out.targets[1];
    if (bad.scripts.length || bad.orphans.length) {
        fail(`bad target should degrade to empty, got ${bad.scripts.length}/${bad.orphans.length}`);
    }
    if (bad.name !== 'Bad') fail('target order must be preserved');
}

if (failed) process.exit(1);
console.log('PASS: per-target error isolation — one bad target does not blank the project');
