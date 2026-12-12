// Robustness regressions: forward parsing must never mutate its input, must
// keep unknown-opcode sub-stacks visible, survive dangling menu references,
// and expose an observation-only block -> line callback.

import assert from 'node:assert/strict';
import { toScratchblocks, projectToSnippets, toScratchblocksProject } from '../../src/index.js';

const clone = value => JSON.parse(JSON.stringify(value));

const check = async (name, fn) => {
    try {
        await fn();
        console.log('PASS:', name);
    } catch (err) {
        console.error('FAIL:', name, err && err.message ? err.message : err);
        process.exitCode = 1;
    }
};

const makeProject = () => ({
    extensions: [],
    targets: [{
        isStage: false,
        name: 'Sprite1',
        blocks: {
            hat: {
                opcode: 'event_whenflagclicked', next: 'mv', parent: null, topLevel: true,
                inputs: {}, fields: {}, x: 0, y: 0,
            },
            mv: {
                opcode: 'motion_movesteps', next: null, parent: 'hat', topLevel: false,
                inputs: { STEPS: [1, [4, 10]] }, fields: {},
            },
        },
        comments: {},
    }],
});

await check('projectToSnippets / toScratchblocksProject never mutate the input project', async () => {
    const project = makeProject();
    const before = clone(project);
    const snippets = await projectToSnippets(project, { locale: 'en' });
    assert.ok(snippets.targets[0].scripts.length > 0, 'expected a rendered script');
    assert.deepStrictEqual(project, before);
    const text = await toScratchblocksProject(project, { locale: 'en' });
    assert.ok(text.includes('when @greenFlag clicked'), text);
    assert.deepStrictEqual(project, before);
});

await check('toScratchblocks does not write id fields into caller blocks', () => {
    const { blocks } = makeProject().targets[0];
    const before = clone(blocks);
    toScratchblocks('hat', blocks, 'en', {});
    assert.deepStrictEqual(blocks, before);
});

await check('unknown opcode keeps SUBSTACK children and the next chain', () => {
    const blocks = {
        unknown: {
            opcode: 'fake_unknown', next: 'tail', parent: null, topLevel: true,
            inputs: { SUBSTACK: [2, 'sayA'], SUBSTACK2: [2, 'sayB'] }, fields: {},
        },
        sayA: {
            opcode: 'looks_say', next: null, parent: 'unknown',
            inputs: { MESSAGE: [1, [10, 'a']] }, fields: {},
        },
        sayB: {
            opcode: 'looks_say', next: null, parent: 'unknown',
            inputs: { MESSAGE: [1, [10, 'b']] }, fields: {},
        },
        tail: {
            opcode: 'looks_say', next: null, parent: 'unknown',
            inputs: { MESSAGE: [1, [10, 'tail']] }, fields: {},
        },
    };
    const text = toScratchblocks('unknown', blocks, 'en', {});
    assert.strictEqual(text.split('\n')[0].trim(), '...', `no visible placeholder: ${text}`);
    assert.ok(text.includes('say [a]'), `SUBSTACK lost: ${text}`);
    assert.ok(text.includes('say [b]'), `SUBSTACK2 lost: ${text}`);
    assert.ok(text.includes('say [tail]'), `next chain lost: ${text}`);
});

await check('dangling / fieldless menu reference degrades instead of throwing', () => {
    const blocks = {
        say: {
            opcode: 'looks_say', next: null, parent: null, topLevel: true,
            inputs: { MESSAGE: [11, 'missing'] }, fields: {},
        },
    };
    let text = toScratchblocks('say', blocks, 'en', {});
    assert.ok(text.includes('[? v]'), `no placeholder menu: ${text}`);
    blocks.missing = {
        opcode: 'looks_say_menu', next: null, parent: 'say', inputs: {}, fields: {},
    };
    text = toScratchblocks('say', blocks, 'en', {});
    assert.ok(text.includes('say [? v]'), `fieldless menu not degraded: ${text}`);
});

await check('onBlock reports block id and 1-based line range without changing output', () => {
    const blocks = {
        hat: {
            opcode: 'event_whenflagclicked', next: 'iff', parent: null, topLevel: true,
            inputs: {}, fields: {},
        },
        iff: {
            opcode: 'control_if', next: null, parent: 'hat', topLevel: false,
            inputs: { CONDITION: [2, 'cond'], SUBSTACK: [2, 'say'] }, fields: {},
        },
        cond: {
            opcode: 'operator_equals', next: null, parent: 'iff',
            inputs: { OPERAND1: [1, [10, 'x']], OPERAND2: [1, [10, 'x']] }, fields: {},
        },
        say: {
            opcode: 'looks_say', next: null, parent: 'iff',
            inputs: { MESSAGE: [1, [10, 'hi']] }, fields: {},
        },
    };
    const events = [];
    const withHook = toScratchblocks('hat', blocks, 'en', {
        onBlock: (id, rendered, startLine, endLine) => events.push({ id, rendered, startLine, endLine }),
    });
    const plain = toScratchblocks('hat', blocks, 'en', {});
    assert.strictEqual(withHook, plain, 'onBlock changed the rendered output');
    assert.deepStrictEqual(events.map(e => e.id), ['hat', 'iff']);
    assert.deepStrictEqual(events.map(e => [e.startLine, e.endLine]), [[1, 1], [2, 4]]);
    assert.strictEqual(events[1].rendered.split('\n').length, 3, 'rendered text should cover the whole block');
});

await check('toScratchblocksProject survives a target that throws', async () => {
    const broken = { name: 'Broken' };
    Object.defineProperty(broken, 'blocks', {
        get() { throw new Error('boom'); },
    });
    const project = { targets: [broken, makeProject().targets[0]] };
    const text = await toScratchblocksProject(project, { locale: 'en' });
    assert.ok(text.includes('when @greenFlag clicked'), `healthy target lost: ${text}`);
});
