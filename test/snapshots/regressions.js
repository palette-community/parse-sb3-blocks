/**
 * Regression tests for parser hardening fixes.
 *
 * Covers:
 *  - empty boolean inputs (`<>`): valid sb3 serialization + stable round-trip
 *  - localized menu labels stored as canonical values (not display text)
 *  - custom block prototypes emitted as `procedures_prototype` with correct
 *    shadow flags and argument types
 *  - malformed projects (dangling refs, missing mutations) degrade instead
 *    of crashing the whole conversion
 *
 * Run via `npm run test:snapshot` (see package.json).
 */
import { test } from '../click.js';
import { parseScratchblocks, toSB3, toScratchblocks, toScratchblocksProject } from '../../src/index.js';

/** Wrap a parsed script list into a single-target project.json shape. */
const toProject = (scripts, { name = 'Stage' } = {}) => {
    const sb3 = toSB3(scripts, { name });
    return {
        targets: [{ name, isStage: true, blocks: sb3.blocks, comments: sb3.comments }],
        extensions: sb3.extensions,
    };
};

const findBlock = (blocks, opcode) => Object.values(blocks).find(b => b.opcode === opcode);

test('empty boolean: wait until <> serializes as [1, null] and round-trips', async t => {
    const scripts = parseScratchblocks('wait until <>');
    const project = toProject(scripts);
    const wait = findBlock(project.targets[0].blocks, 'control_wait_until');
    if (!wait) {
        t.fail('control_wait_until block missing');
        return;
    }
    if (JSON.stringify(wait.inputs.CONDITION) !== '[1,null]') {
        t.fail(`CONDITION serialized as ${JSON.stringify(wait.inputs.CONDITION)}, expected [1,null]`);
        return;
    }
    let back;
    try {
        back = await toScratchblocksProject(project);
    } catch (e) {
        t.fail(`re-parsing the generated sb3 crashed: ${e.message}`);
        return;
    }
    if (back.trim() !== 'wait until <>') {
        t.fail(`round-trip diverged: ${JSON.stringify(back)}`);
        return;
    }
    t.pass();
});

test('empty boolean: custom block argument and reporter forms', async t => {
    const scripts = parseScratchblocks('define foo (a)\na <> :: custom');
    const project = toProject(scripts);
    let back;
    try {
        back = await toScratchblocksProject(project);
    } catch (e) {
        t.fail(`re-parsing the generated sb3 crashed: ${e.message}`);
        return;
    }
    if (!back.includes('a <>::custom')) {
        t.fail(`empty boolean inside custom block lost: ${JSON.stringify(back)}`);
        return;
    }
    t.pass();
});

test('menu values: localized labels are stored as canonical values', t => {
    // "stop [all v]" — the field value must be the canonical "all", and the
    // zh-cn label "全部脚本" must map back to the same value.
    for (const [locale, text] of [['en', 'stop [all v]'], ['zh-cn', 'stop [全部脚本 v]']]) {
        const scripts = parseScratchblocks(text, { locale });
        const project = toProject(scripts);
        const stop = findBlock(project.targets[0].blocks, 'control_stop');
        if (!stop) {
            t.fail(`${locale}: control_stop block missing`);
            return;
        }
        const value = stop.fields.STOP_OPTION && stop.fields.STOP_OPTION[0];
        if (value !== 'all') {
            t.fail(`${locale}: STOP_OPTION stored as ${JSON.stringify(value)}, expected "all"`);
            return;
        }
    }
    t.pass();
});

test('custom block prototype: procedures_prototype with typed argument reporters', async t => {
    const scripts = parseScratchblocks('define jump (height) <on ground>\njump (5) <true>:: custom');
    const project = toProject(scripts);
    const blocks = project.targets[0].blocks;
    const proto = findBlock(blocks, 'procedures_prototype');
    if (!proto) {
        t.fail('no procedures_prototype block emitted (define hat is malformed)');
        return;
    }
    if (proto.shadow !== true) {
        t.fail(`prototype shadow is ${proto.shadow}, expected true`);
        return;
    }
    const reporters = Object.values(blocks).filter(b => b.opcode.startsWith('argument_reporter_'));
    const bools = reporters.filter(b => b.opcode === 'argument_reporter_boolean');
    if (reporters.length !== 2 || bools.length !== 1) {
        t.fail(
            `expected 1 string + 1 boolean argument reporter, got ${reporters
                .map(b => b.opcode)
                .join(', ')}`
        );
        return;
    }
    for (const r of reporters) {
        if (r.shadow !== true) {
            t.fail(`argument reporter ${r.opcode} shadow is ${r.shadow}, expected true`);
            return;
        }
    }
    const defaults = JSON.parse(proto.mutation.argumentdefaults);
    if (defaults.length !== 2 || defaults[1] !== false) {
        t.fail(`argumentdefaults should be ["", false], got ${JSON.stringify(defaults)}`);
        return;
    }
    t.pass();
});

test('malformed projects degrade instead of crashing', t => {
    const cases = [
        // dangling block reference in an input ([2, null])
        {
            label: '[2, null] input',
            blocks: {
                b1: {
                    opcode: 'control_wait_until',
                    next: null,
                    parent: null,
                    inputs: { CONDITION: [2, null] },
                    fields: {},
                },
            },
        },
        // dangling next reference
        {
            label: 'dangling next',
            blocks: {
                b1: {
                    opcode: 'looks_say',
                    next: 'missing',
                    parent: null,
                    inputs: { MESSAGE: [1, [10, 'hi']] },
                    fields: {},
                },
            },
        },
        // procedures_call with a broken mutation
        {
            label: 'broken procedures_call mutation',
            blocks: {
                b1: {
                    opcode: 'procedures_call',
                    next: null,
                    parent: null,
                    inputs: {},
                    fields: {},
                    mutation: { proccode: 'foo %s %b', argumentids: 'not json' },
                },
            },
        },
        // procedures_definition with malformed argumentids
        {
            label: 'broken procedures_definition mutation',
            blocks: {
                b1: {
                    opcode: 'procedures_definition',
                    next: null,
                    parent: null,
                    inputs: { custom_block: [1, 'b2'] },
                    fields: {},
                },
                b2: {
                    opcode: 'procedures_prototype',
                    next: null,
                    parent: 'b1',
                    inputs: {},
                    fields: {},
                    mutation: { proccode: 'foo', argumentids: 'not json', argumentnames: '[]' },
                },
            },
        },
    ];
    for (const { label, blocks } of cases) {
        try {
            toScratchblocks('b1', blocks, 'en', {});
        } catch (e) {
            t.fail(`${label}: threw ${e.constructor.name}: ${e.message}`);
            return;
        }
    }
    t.pass();
});
