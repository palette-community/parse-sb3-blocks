import Block from '../block-type/block.js';
import BooleanBlock from '../block-type/boolean-block.js';
import CBlock from '../block-type/c-block.js';
import EBlock from '../block-type/e-block.js';
import ReporterBlock from '../block-type/reporter-block.js';
import Variable from '../block-type/variable.js';
import Definition from '../block-type/definition.js';
import ProcedureCall from '../block-type/procedure-call.js';
import UnknownBlock from '../block-type/unknown-block.js';

import Icon from '../input/icon.js';
import Menu from '../input/menu.js';
import {
    NumberInput,
    StringInput,
    ColorPickerInput,
    BroadcastMenuInput,
    EmptyBooleanInput,
} from '../input/input.js';
import Stack from '../input/stack.js';

import allBlocks from '../block-mapping/all-blocks.js';
import {
    BLOCK,
    BOOLEAN_BLOCK,
    C_BLOCK,
    E_BLOCK,
    REPORTER_BLOCK,
} from '../block-mapping/block-enum.js';

import Sanitizer from '../sanitizer.js';

const BLOCK_INSERTED_NO_DEFAULT = 2;
const BLOCK_INSERTED_DEFAULT = 3;

// Registered in all-blocks.js; renders as scratchblocks' `...` placeholder.
const UNKNOWN_OPCODE = '__unknown__';

const opcodeToIcon = {
    event_whenflagclicked: new Icon('greenFlag'),
    motion_turnleft: new Icon('turnLeft'),
    motion_turnright: new Icon('turnRight'),
};

const inputMap = new Map([
    [9, ColorPickerInput],
    [10, StringInput],
    [11, BroadcastMenuInput],
]);

const getInputtablesForBlock = (block, blocks, asScript) => {
    const inputtables = {};
    const opcode = block.opcode;
    const blockInfo = allBlocks[opcode];
    // `defaultMessage` only exists on built-in blocks; extension-registered
    // blocks carry `text` instead. Guard before `.includes` so a project using
    // such blocks renders (with the usual unknown-opcode fallback) instead of
    // throwing — a throw here would sink the whole forward render (and, via
    // sbTextForProject's catch, blank out every .sb on import).
    if (blockInfo.defaultMessage && blockInfo.defaultMessage.includes('{ICON}')) {
        inputtables.ICON = opcodeToIcon[opcode];
    }
    Object.keys(block.fields).forEach(key => {
        // item 1 is variable ID, which we do not need.
        inputtables[key] = new Menu(null, opcode, block.fields[key][0]);
    });
    Object.keys(block.inputs).forEach(key => {
        const value = block.inputs[key];
        if (value[1] === null || value[1] === undefined) {
            // Empty input slot: `[1, null]` is the sb3 form of an empty
            // boolean (`<>`); `[2, null]` is a malformed dangling block
            // reference. Both mean "nothing plugged in here".
            inputtables[key] = new EmptyBooleanInput();
            return;
        }
        const shadowType = value[0];
        if (key.startsWith('SUBSTACK') && asScript) {
            // Blocks inside C-block
            inputtables[key] = new Stack(value[1] ? parseScript(value[1], blocks) : []);
            return;
        }
        const isInputVariable = Array.isArray(value[1]) && value[1][0] > 11;
        if (
            !isInputVariable &&
            (shadowType === BLOCK_INSERTED_DEFAULT || shadowType === BLOCK_INSERTED_NO_DEFAULT)
        ) {
            // There's a block above it. We don't care about shadows
            inputtables[key] = parseInsertedBlock(value[1], blocks);
            return;
        }
        // No block above it.
        // The input is variable, num/str or menu.
        if (typeof value[1] === 'string') {
            // value[1] is string, so it's menu
            const menuBlockId = value[1];
            const menu = blocks[menuBlockId];
            // A malformed/truncated project can reference a menu block that is
            // missing or has no `fields`. That used to throw a TypeError and
            // sink the whole target (an empty .sb). Degrade to a visible
            // placeholder menu so the parent block keeps its structure.
            if (!menu || !menu.fields) {
                console.warn('Dangling or fieldless menu reference:', menuBlockId);
                inputtables[key] = new Menu(menuBlockId, null, '?');
            } else if (menu.opcode === 'note') {
                // Note is not a menu.
                if (menu.fields.NOTE) {
                    inputtables[key] = new NumberInput(menu.fields.NOTE[0]);
                } else {
                    inputtables[key] = new Menu(menuBlockId, null, '?');
                }
            } else {
                const fieldKey = Object.prototype.hasOwnProperty.call(blockInfo.remap || {}, key)
                    ? blockInfo.remap[key]
                    : key;
                if (!Object.prototype.hasOwnProperty.call(menu.fields, fieldKey)) {
                    // Missing field: keep the parent block instead of throwing.
                    // The old throw blanked out every .sb of the target.
                    console.warn(
                        `Non-existent key ${fieldKey}/${key} for menu opcode ${opcode}, known: ${Object.keys(
                            menu.fields
                        )}`
                    );
                    inputtables[key] = new Menu(menuBlockId, null, '?');
                } else {
                    inputtables[key] = new Menu(menuBlockId, opcode, menu.fields[fieldKey][0]);
                }
            }
        } else {
            // value[1] is probably array
            const inputDetails = value[1];
            const inputType = inputDetails[0];
            if (inputType === 12) {
                // normal variable block
                inputtables[key] = new Variable(null, inputDetails[1]);
                return;
            }
            if (inputType === 13) {
                // normal list block
                inputtables[key] = new Variable(null, inputDetails[1], 'list');
                return;
            }
            const inputConstructor = inputMap.get(inputType) || NumberInput;
            inputtables[key] = new inputConstructor(inputDetails[1]);
        }
    });
    if (asScript && !Object.prototype.hasOwnProperty.call(inputtables, 'SUBSTACK')) {
        inputtables.SUBSTACK = new Stack();
    }
    if (
        blockInfo.type === E_BLOCK &&
        !Object.prototype.hasOwnProperty.call(inputtables, 'SUBSTACK2')
    ) {
        inputtables.SUBSTACK2 = new Stack();
    }
    if (blockInfo.boolArg) {
        blockInfo.boolArg.forEach(boolArg => {
            if (!Object.prototype.hasOwnProperty.call(inputtables, boolArg)) {
                inputtables[boolArg] = new EmptyBooleanInput();
            }
        });
    }
    return inputtables;
};

const parseInsertedBlock = (blockId, blocks) => {
    // Handles inserted blocks. NOTE: no variable/list, no stack
    const block = blocks[blockId];
    if (!block) {
        // Dangling block reference in a malformed project: degrade to an
        // empty boolean instead of crashing the whole conversion.
        return new EmptyBooleanInput();
    }
    const opcode = block.opcode;
    if (opcode === 'argument_reporter_string_number') {
        return new Variable(blockId, block.fields.VALUE[0], 'custom', REPORTER_BLOCK);
    }
    if (opcode === 'argument_reporter_boolean') {
        return new Variable(blockId, block.fields.VALUE[0], 'custom', BOOLEAN_BLOCK);
    }
    const blockInfo = allBlocks[opcode];
    if (!blockInfo) {
        // Consistent with parseScript's handling of unknown statement blocks
        // (warn + skip): an unknown *inserted* block — e.g. an input fed by an
        // extension opcode whose extension isn't registered — must NOT crash
        // the whole conversion. In the scratch-git import path such a throw is
        // swallowed by sbTextForProject and blanks out every .sb (data loss).
        // Degrade to an empty slot and keep the surrounding block's structure.
        console.warn('Unknown opcode (inserted): ', opcode);
        return new EmptyBooleanInput();
    }
    let blockConstructor = Block;
    switch (blockInfo.type) {
        case BOOLEAN_BLOCK:
            blockConstructor = BooleanBlock;
            break;
        case REPORTER_BLOCK:
            blockConstructor = ReporterBlock;
            break;
    }
    return new blockConstructor(blockId, opcode, getInputtablesForBlock(block, blocks));
};

const getDefinition = (block, blocks, id) => {
    const customBlock = block.inputs && block.inputs.custom_block;
    if (!customBlock || !customBlock[1]) {
        // Malformed/edge-case procedures_definition without a custom_block
        // input; don't crash the whole parse — emit a placeholder definition.
        return new Definition(
            id,
            Sanitizer.labelSanitize(
                (block.mutation && block.mutation.proccode) || '???',
            ),
        );
    }
    const definitionId = customBlock[1];
    const definition = blocks[definitionId];
    if (!definition || !definition.mutation) {
        return new Definition(id, '???');
    }
    // Arguments render positionally: the proccode's placeholders (%n / %s /
    // %b) appear in the same order as argumentids. In real SB3 both string
    // and number arguments use the `argument_reporter_string_number`
    // reporter, so the placeholder letter (not the opcode) decides the
    // rendering shape. Replacing only %s/%b used to leak literal `%n` into
    // the define line for custom blocks with number arguments.
    const rendered = [];
    let argIds = [];
    try {
        argIds = JSON.parse(definition.mutation.argumentids);
    } catch {
        // Malformed argumentids: treat as a definition with no arguments
        // instead of crashing the whole parse.
        argIds = [];
    }
    argIds.forEach(argId => {
        // For Scratch 2.0-ish definitions
        const inRef = definition.inputs[argId];
        if (!inRef || !inRef[1]) {
            rendered.push('()');
            return;
        }
        argId = inRef[1];
        const argBlock = blocks[argId];
        if (!argBlock || !argBlock.fields || !argBlock.fields.VALUE) {
            rendered.push('()');
            return;
        }
        const arg = argBlock.fields.VALUE[0];
        if (argBlock.opcode === 'argument_reporter_string_number') {
            rendered.push(`(${arg})`);
        } else {
            rendered.push(`<${arg}>`);
        }
    });
    let argIdx = 0;
    // The definition's BODY hangs off the prototype: `procedures_prototype.next`
    // starts the stack of blocks that make up the custom block. It is not in
    // `procedures_definition.inputs` (that only holds `custom_block`), which is
    // why the body used to be dropped entirely — a project with custom blocks
    // lost every block inside every define.
    const bodyId = definition.next;
    const body = bodyId && blocks[bodyId] ? parseScript(bodyId, blocks) : [];
    return new Definition(
        id,
        Sanitizer.labelSanitize(definition.mutation.proccode).replace(/%([nsb])/g, () => {
            return argIdx < rendered.length ? rendered[argIdx++] : '';
        }),
        { SUBSTACK: new Stack(body) },
    );
};

const getProcCallArgs = (block, blocks) => {
    let argIDs = [];
    const proccode = (block.mutation && block.mutation.proccode) || '';
    if (block.mutation && block.mutation.argumentids) {
        try {
            argIDs = JSON.parse(block.mutation.argumentids);
        } catch {
            // Malformed mutation: fall through with no argument ids; the
            // proccode placeholders degrade to empty inputs below.
            argIDs = [];
        }
    }
    const argObjs = [];
    let i = 0;
    // %n / %s / %b all consume one argument, in proccode order.
    Array.from(proccode.matchAll(/%([nsb])/g)).forEach(() => {
        const id = argIDs[i++];
        let argObj;
        const input = block.inputs[id];
        if (!input || input[1] === null || input[1] === undefined) {
            // Missing or empty argument slot (malformed procedures_call):
            // degrade to an empty input instead of crashing.
            argObj = new EmptyBooleanInput();
        } else {
            const shadowType = input[0];
            const isInputVariable = Array.isArray(input[1]) && input[1][0] > 11;
            if (
                !isInputVariable &&
                (shadowType === BLOCK_INSERTED_DEFAULT || shadowType === BLOCK_INSERTED_NO_DEFAULT)
            ) {
                argObj = parseInsertedBlock(input[1], blocks);
            } else {
                const inputDetails = input[1];
                const inputType = inputDetails[0];
                if (inputType === 12) {
                    // normal variable block
                    argObj = new Variable(null, inputDetails[1]);
                } else if (inputType === 13) {
                    // normal list block
                    argObj = new Variable(null, inputDetails[1], 'list');
                } else {
                    // Same type mapping as regular block inputs: 4 (math
                    // number primitive) must become NumberInput so a numeric
                    // custom-block argument renders as "(10)" and round-trips
                    // back to a number instead of degrading to "[10]".
                    const inputConstructor = inputMap.get(inputType) || NumberInput;
                    argObj = new inputConstructor(inputDetails[1]);
                }
            }
        }
        argObjs.push(argObj);
    });
    return argObjs;
};

const parseScript = (scriptStart, blocks, comments) => {
    let blockId = scriptStart;
    const parsedBlocks = [];
    do {
        const block = blocks[blockId];
        if (!block) {
            // Dangling `next`/scriptStart reference in a malformed project:
            // stop this script instead of crashing the whole conversion.
            break;
        }
        // Never write back to the caller's SB3 object: the id is passed to the
        // model via its constructor instead. `projectToSnippets` and
        // `toScratchblocksProject` hand us the live project graph, so mutating
        // it here leaked `id` fields into the caller's input.
        let parsedBlock;
        const opcode = block.opcode;
        const blockInfo = allBlocks[opcode];
        if (!blockInfo) {
            console.warn('Unknown opcode: ', opcode);
            // Emit a visible `...` placeholder and recurse into SUBSTACK*
            // inputs: the old code skipped the whole block, silently dropping
            // every child nested in its belly. Continue down `next` below.
            const inputtables = {};
            const inputs = block.inputs || {};
            Object.keys(inputs).forEach(key => {
                if (!key.startsWith('SUBSTACK')) return;
                const ref = inputs[key];
                if (!Array.isArray(ref) || typeof ref[1] !== 'string') return;
                if (!blocks[ref[1]]) return;
                inputtables[key] = new Stack(parseScript(ref[1], blocks, comments));
            });
            if (!inputtables.SUBSTACK) inputtables.SUBSTACK = new Stack([]);
            parsedBlock = new UnknownBlock(blockId, UNKNOWN_OPCODE, inputtables);
        } else if (opcode === 'procedures_definition') {
            parsedBlock = getDefinition(block, blocks, blockId);
        } else if (opcode === 'procedures_call') {
            parsedBlock = new ProcedureCall(
                blockId,
                (block.mutation && block.mutation.proccode) || '???',
                getProcCallArgs(block, blocks)
            );
        } else {
            const blockType = blockInfo.type || BLOCK;
            switch (blockType) {
                case BLOCK:
                    parsedBlock = new Block(
                        blockId,
                        opcode,
                        getInputtablesForBlock(block, blocks)
                    );
                    break;
                case C_BLOCK:
                    parsedBlock = new CBlock(
                        blockId,
                        opcode,
                        getInputtablesForBlock(block, blocks, true)
                    );
                    break;
                case E_BLOCK:
                    parsedBlock = new EBlock(
                        blockId,
                        opcode,
                        getInputtablesForBlock(block, blocks, true)
                    );
                    break;
                case REPORTER_BLOCK:
                    parsedBlock = new ReporterBlock(
                        blockId,
                        opcode,
                        getInputtablesForBlock(block, blocks)
                    );
                    break;
                case BOOLEAN_BLOCK:
                    parsedBlock = new BooleanBlock(
                        blockId,
                        opcode,
                        getInputtablesForBlock(block, blocks)
                    );
                    break;
            }
        }
        if (comments && block.comment && comments[block.comment]) {
            parsedBlock.comment = comments[block.comment].text;
        }
        parsedBlocks.push(parsedBlock);
        blockId = block.next;
    } while (blockId);
    return parsedBlocks;
};

export default parseScript;
