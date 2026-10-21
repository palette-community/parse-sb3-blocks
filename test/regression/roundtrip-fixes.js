// Regression tests for round-trip correctness fixes.
// Each case pins a bug that used to corrupt or lose data on the
// SB3 -> text -> SB3 (or text -> SB3) path.

import parseScript from '../../src/parser/parse.js';
import toScratchblocks from '../../src/parser/to-scratchblocks.js';
import parseScratchblocks from '../../src/parser/from-scratchblocks.js';
import { test } from '../click.js';

const mkProject = blocks => ({
    targets: [{ name: 'Stage', isStage: true, blocks, comments: {} }],
    extensions: [],
    meta: {},
});

// H1: number input 0 must not collapse to an empty input.
test('number 0 input renders as (0), not ()', () => {
    const blocks = {
        hat: { opcode: 'event_whenflagclicked', next: 'mv', parent: null, inputs: {}, fields: {}, topLevel: true },
        mv: {
            opcode: 'motion_movesteps', next: null, parent: 'hat', topLevel: false,
            inputs: { STEPS: [1, [4, 0]] }, fields: {},
        },
    };
    const text = toScratchblocks('hat', blocks, 'en', {});
    if (!text.includes('move (0) steps')) throw new Error(`got: ${text}`);
});

// M4: a string input containing " // " must not be truncated as a comment.
test('input containing " // " is preserved', () => {
    const doc = parseScratchblocks('say [a // b]');
    const block = doc[0][0];
    const input = Object.values(block.inputtables)[0];
    if (!input || input.content !== 'a // b') {
        throw new Error(`got: ${JSON.stringify(block.inputtables)}`);
    }
});

// M4: ordinary trailing comments still work.
test('trailing comment still splits correctly', () => {
    const doc = parseScratchblocks('say [hi] // note');
    const block = doc[0][0];
    const input = Object.values(block.inputtables)[0];
    if (block.comment !== 'note') throw new Error(`comment: ${block.comment}`);
    if (!input || input.content !== 'hi') throw new Error(`input: ${input && input.content}`);
});

// M3: E-blocks must emit the literal structural keyword "else" (the reverse
// parser only recognizes English); previously some locales localized it.
test('E-block emits literal else and round-trips', () => {
    const blocks = {
        hat: { opcode: 'event_whenflagclicked', next: 'if', parent: null, inputs: {}, fields: {}, topLevel: true },
        if: {
            opcode: 'control_if_else', next: null, parent: 'hat', topLevel: false,
            inputs: { CONDITION: [1, [4, 'true']], SUBSTACK: [2, 'say1'], SUBSTACK2: [2, 'say2'] },
            fields: {},
        },
        say1: { opcode: 'looks_say', next: null, parent: 'if', topLevel: false, inputs: { MESSAGE: [1, [10, 'a']] }, fields: {} },
        say2: { opcode: 'looks_say', next: null, parent: 'if', topLevel: false, inputs: { MESSAGE: [1, [10, 'b']] }, fields: {} },
    };
    const text = toScratchblocks('hat', blocks, 'en', {});
    if (!/(^|\n)\s*else(\s|\n)/.test(text)) throw new Error(`no else in: ${text}`);
    const back = parseScratchblocks(text);
    if (!back[0].some(b => b.opcode === 'control_if_else')) throw new Error(`round-trip lost E-block: ${text}`);
});

// Custom-block define lines: %n placeholders used to leak through literally,
// and numeric procedure-call arguments used to degrade to string inputs.
test('define line replaces %n; numeric call args stay numbers', () => {
    const proccode = 'add %n to %s';
    const blocks = {
        def: {
            opcode: 'procedures_definition', next: null, parent: null, topLevel: true,
            inputs: { custom_block: [1, 'proto'] }, fields: {},
        },
        proto: {
            opcode: 'procedures_prototype', next: null, parent: 'def', topLevel: false,
            inputs: { a1: [1, 'arg1'], a2: [1, 'arg2'] }, fields: {},
            mutation: { proccode, argumentids: '["a1","a2"]', warp: 'false' },
        },
        arg1: { opcode: 'argument_reporter_string_number', next: null, parent: 'proto', topLevel: false, inputs: {}, fields: { VALUE: ['num', null] } },
        arg2: { opcode: 'argument_reporter_string_number', next: null, parent: 'proto', topLevel: false, inputs: {}, fields: { VALUE: ['txt', null] } },
        call: {
            opcode: 'procedures_call', next: null, parent: null, topLevel: true,
            inputs: { a1: [1, [4, '10']], a2: [1, [10, 'hi']] }, fields: {},
            mutation: { proccode, argumentids: '["a1","a2"]' },
        },
    };
    const defText = toScratchblocks('def', blocks, 'en', {});
    if (!defText.includes('define add (num) to (txt)')) throw new Error(`define: ${defText}`);
    if (defText.includes('%n')) throw new Error(`literal %n leaked: ${defText}`);

    // The call renders "add (10) to [hi]" — the number stays a number input.
    const callText = toScratchblocks('call', blocks, 'en', {});
    if (!callText.includes('add (10) to [hi]')) throw new Error(`call: ${callText}`);
});

// L8: comments containing newlines must be flattened to one line.
test('multiline comment is flattened to a single line', () => {
    const blocks = {
        hat: { opcode: 'event_whenflagclicked', next: 'say', parent: null, inputs: {}, fields: {}, topLevel: true },
        say: {
            opcode: 'looks_say', next: null, parent: 'hat', topLevel: false,
            inputs: { MESSAGE: [1, [10, 'hi']] }, fields: {}, comment: 'c1',
        },
    };
    // parse.js links blocks to comments via the block's `comment` id field.
    const comments = { c1: { text: 'line one\nline two', x: 0, y: 0, minimized: false } };
    const text = toScratchblocks('hat', blocks, 'en', {}, comments);
    // The comment must stay on the block's line: 2 blocks => 2 lines total.
    const lines = text.split('\n');
    if (lines.length !== 2) throw new Error(`newline not flattened (${lines.length} lines): ${JSON.stringify(lines)}`);
    if (!lines[1].includes('say [hi] // line one line two')) throw new Error(`comment mangled: ${text}`);
});

// M2: a custom block name containing "$&" must not be reinterpreted as a
// replacement pattern.
test('define line with $ in proc spec is not mangled', () => {
    const blocks = {
        def: {
            opcode: 'procedures_definition', next: null, parent: null, topLevel: true,
            inputs: { custom_block: [1, 'proto'] }, fields: {},
        },
        proto: {
            opcode: 'procedures_prototype', next: null, parent: 'def', topLevel: false,
            inputs: {}, fields: {},
            mutation: { proccode: 'price $& tax', argumentids: '[]', warp: 'false' },
        },
    };
    const text = toScratchblocks('def', blocks, 'en', {});
    if (!text.includes('price $& tax')) throw new Error(`mangled: ${text}`);
});
