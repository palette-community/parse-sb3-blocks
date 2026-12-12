import parseScript from './parser/parse.js';
import toScratchblocks from './parser/to-scratchblocks.js';
import parseScratchblocks, { invalidateCandidateCache } from './parser/from-scratchblocks.js';
import toSB3 from './parser/to-sb3.js';
import {
    SB3F_VERSION,
    projectToFullText,
    fullTextToProject,
    fullTextToScratchblocks,
    verifyFullText,
} from './full-fidelity.js';

import Block from './block-type/block.js';
import BooleanBlock from './block-type/boolean-block.js';
import CBlock from './block-type/c-block.js';
import EBlock from './block-type/e-block.js';
import ReporterBlock from './block-type/reporter-block.js';
import Variable from './block-type/variable.js';
import Definition from './block-type/definition.js';
import ProcedureCall from './block-type/procedure-call.js';

import Icon from './input/icon.js';
import Menu from './input/menu.js';
import {
    default as Input,
    NumberInput,
    StringInput,
    ColorPickerInput,
    BroadcastMenuInput,
    EmptyBooleanInput,
} from './input/input.js';
import Stack from './input/stack.js';

import allBlocks, { allMenus } from './block-mapping/all-blocks.js';
import {
    BLOCK,
    BOOLEAN_BLOCK,
    C_BLOCK,
    E_BLOCK,
    REPORTER_BLOCK,
} from './block-mapping/block-enum.js';
import {
    compileExtensionInfo,
    registerExtensionMeta,
    registerExtensionInfo,
    registerExtensions,
    registerExtensionFromSource,
    registerExtensionFromUrl,
    registerExtensionsFromProject,
    registerBuiltinExtensions,
    registerBundledExtensions,
} from './extension-registry.js';

// Convert a full SB3 project object to scratchblocks text. Extensions listed in
// the project's top-level `extensions` array are fetched and registered
// automatically (via scratch-sandbox), so no manual extraction step is needed.
// `opts` is forwarded to the extension loader (e.g. `opts.fetch` for offline
// caches) and to the renderer. Returns the concatenated text for all targets.
export const toScratchblocksProject = async (project, opts = {}) => {
    // Best-effort: never let extension registration abort the whole render.
    try {
        await registerExtensionsFromProject(project, opts);
    } catch (err) {
        console.warn('Failed to register extensions:', err.message);
    }
    const locale = opts.locale || 'en';
    const renderOpts = { tab: '    ', ...opts };
    const targetTexts = [];
    for (const target of project.targets || []) {
        // Per-target error isolation, mirroring projectToSnippets: one
        // un-renderable target must not reject the whole Promise and blank out
        // every other target's text.
        let text = '';
        try {
            const blocks = target.blocks || {};
            const comments = target.comments || {};
            const top = Object.keys(blocks).filter(id => blocks[id] && blocks[id].topLevel);
            for (const id of top) {
                text += toScratchblocks(id, blocks, locale, renderOpts, comments) + '\n\n';
            }
        } catch (err) {
            console.warn(`Failed to render target "${target.name || 'target'}":`, err.message);
        }
        targetTexts.push(text.trim());
    }
    return targetTexts.filter(Boolean).join('\n\n');
};

// Convert a full SB3 project into a structured JSON: blocks are grouped by
// target (角色), and within each target split into `scripts` (connected stacks
// starting at a top-level block that has a `next`) and `orphans` (isolated
// top-level blocks with no `next` — floating reporters, single detached
// commands, empty hats). Extensions listed in the project's `extensions` array
// are fetched and registered automatically.
export const projectToSnippets = async (project, opts = {}) => {
    // Registering extensions is best-effort: a fetch/parse failure must NOT
    // abort the render. Without them blocks still render (unknown opcode /
    // hex placeholder), which is strictly better than throwing and blanking
    // out the whole project (see the per-target isolation below).
    try {
        await registerExtensionsFromProject(project, opts);
    } catch (err) {
        console.warn('Failed to register extensions:', err.message);
    }
    const locale = opts.locale || 'en';
    const renderOpts = { tab: '    ', ...opts };
    // Index-aligned to `project.targets` (same order). Keying by target NAME
    // collided for identically-named sprites (a real, allowed Scratch case),
    // silently dropping one sprite's blocks from disk. An array can't collide.
    //
    // `positions` is index-aligned too: per target, `{ pos, order }` where both
    // are in TEXT order (scripts first, then orphans) —
    //   - `pos`   : top-level (x, y) so the reverse path can restore coordinates;
    //   - `order` : the ORIGINAL top-level block id at each text position, so the
    //               reverse path can zip rebuilt blocks back onto their originals
    //               and reuse the original ids (a plain synthetic-id rebuild is
    //               NOT equivalent to the source and would lose the round-trip).
    const targets = [];
    const positions = [];
    (project.targets || []).forEach((target, index) => {
        const name = target.name || `target${index}`;
        // Per-target error isolation. One un-renderable target used to throw
        // out of the whole call, and scratch-git's sbTextForProject turned
        // that into `{ targets: {} }` — blanking EVERY .sb on import (silent
        // data loss). Degrade just this target to empty text and keep the rest.
        try {
            const blocks = target.blocks || {};
            const comments = target.comments || {};
            const scripts = [];
            const orphans = [];
            const scriptPos = [];
            const orphanPos = [];
            const scriptOrder = [];
            const orphanOrder = [];
            const top = Object.keys(blocks).filter(id => blocks[id] && blocks[id].topLevel);
            for (const id of top) {
                const block = blocks[id];
                const opcode = block.opcode;
                const text = toScratchblocks(id, blocks, locale, renderOpts, comments);
                if (!text || !text.trim()) continue; // unknown opcode: skip, don't emit empty
                const info = allBlocks[opcode] || {};
                const isHat = opcode.startsWith('event_') || info.isHat || opcode === 'procedures_definition';
                const isReporter = info.type === REPORTER_BLOCK || info.type === BOOLEAN_BLOCK;
                const isControl = info.type === C_BLOCK || info.type === E_BLOCK;
                const isOrphan = isReporter || (!isHat && !isControl && (block.next === null || block.next === undefined));
                const pos = [Number(block.x) || 0, Number(block.y) || 0];
                if (isOrphan) {
                    orphans.push(text);
                    orphanPos.push(pos);
                    orphanOrder.push(id);
                } else {
                    scripts.push(text);
                    scriptPos.push(pos);
                    scriptOrder.push(id);
                }
            }
            targets.push({ name, isStage: !!target.isStage, scripts, orphans });
            positions.push({
                pos: [...scriptPos, ...orphanPos],
                order: [...scriptOrder, ...orphanOrder],
            });
        } catch (err) {
            console.warn(`Failed to render target "${name}":`, err.message);
            targets.push({ name, isStage: !!target.isStage, scripts: [], orphans: [] });
            positions.push({ pos: [], order: [] });
        }
    });
    return { targets, positions };
};

export {
    SB3F_VERSION,
    projectToFullText,
    fullTextToProject,
    fullTextToScratchblocks,
    verifyFullText,
    toScratchblocks,
    parseScratchblocks,
    invalidateCandidateCache,
    toSB3,
    parseScript,
    Block,
    BooleanBlock,
    CBlock,
    Definition,
    EBlock,
    ProcedureCall,
    ReporterBlock,
    Variable,
    Icon,
    Input,
    NumberInput,
    StringInput,
    ColorPickerInput,
    BroadcastMenuInput,
    EmptyBooleanInput,
    Menu,
    Stack,
    allBlocks,
    allMenus,
    BLOCK,
    BOOLEAN_BLOCK,
    C_BLOCK,
    E_BLOCK,
    REPORTER_BLOCK,
    compileExtensionInfo,
    registerExtensionMeta,
    registerExtensionInfo,
    registerExtensions,
    registerExtensionFromSource,
    registerExtensionFromUrl,
    registerExtensionsFromProject,
    registerBuiltinExtensions,
    registerBundledExtensions,
};
