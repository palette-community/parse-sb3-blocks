// sb3f v1 — full-fidelity SB3 text format.
//
// The regular scratchblocks representation is intentionally lossy: it is a
// human-facing projection of a Scratch project. It drops block ids, shadow
// flags and their default values, x/y coordinates, mutation details, field
// ids, comments' metadata, unreachable ("dead") blocks, blocks shared by more
// than one parent, and every block whose opcode the renderer does not know
// (unregistered extensions). A round trip through it is therefore structural,
// not byte-faithful.
//
// sb3f keeps the scratchblocks *style* (@ directives, // comments) while
// carrying the untouched JSON of every single block. The JSON payload is the
// authority: nothing is parsed from the human-readable projection, so a block
// can never fail to round-trip because its opcode is unknown or its syntax is
// exotic.
//
// Grammar (one directive per line):
//
//   // sb3f/1                       format header (must be the first line)
//   @project <json>                 project object with every target's
//                                   `blocks` emptied to {}; all other fields
//                                   (comments, variables, lists, broadcasts,
//                                   monitors, extensions, meta, ...) intact
//   @target <index>                 switch to project.targets[index]
//   @block <keyJson> <blockJson>    one verbatim entry of that target's blocks
//                                   map. <keyJson> is the JSON-encoded map key
//                                   (it need not equal block.id)
//   // <anything>                   ignored: human-readable scratchblocks
//                                   projection for the block(s) below
//   <blank>                         ignored
//
// See README.md / README.zh-CN.md ("sb3f v1") for the full specification.

import toScratchblocks from './parser/to-scratchblocks.js';
import { registerExtensionsFromProject } from './extension-registry.js';

export const SB3F_VERSION = 1;

const HEADER = '// sb3f/1';
const PROJECT_PREFIX = '@project ';
const TARGET_PREFIX = '@target ';
const BLOCK_PREFIX = '@block ';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Serialize a complete SB3 project object into sb3f text.
 *
 * Every block is emitted verbatim, in the original key order of each target's
 * `blocks` map. No block is skipped, deduplicated, normalized or regenerated.
 * As a result `JSON.stringify(fullTextToProject(projectToFullText(project)))`
 * is byte-identical to `JSON.stringify(project)`.
 *
 * @param {object} project parsed project.json
 * @param {object} [opts] reserved for future use
 * @returns {string} sb3f v1 text
 */
export const projectToFullText = (project, opts = {}) => {
    void opts; // reserved for future use; kept in the signature for API stability
    if (!isObject(project)) throw new TypeError('projectToFullText: project must be an object');
    const skeleton = Object.assign({}, project);
    skeleton.targets = (project.targets || []).map(target => {
        const copy = Object.assign({}, target);
        copy.blocks = {};
        return copy;
    });

    const lines = [HEADER, `${PROJECT_PREFIX}${JSON.stringify(skeleton)}`];
    (project.targets || []).forEach((target, index) => {
        lines.push(`${TARGET_PREFIX}${index}`);
        const blocks = target && target.blocks ? target.blocks : {};
        for (const key of Object.keys(blocks)) {
            lines.push(`${BLOCK_PREFIX}${JSON.stringify(key)} ${JSON.stringify(blocks[key])}`);
        }
    });
    return lines.join('\n');
};

/**
 * Parse sb3f text back into a complete SB3 project object.
 *
 * The readable `//` projection lines are deliberately ignored. Every block is
 * restored from its JSON payload, so unknown opcodes, shadow blocks, dead
 * blocks and shared blocks survive untouched.
 *
 * @param {string} text sb3f v1 text
 * @param {object} [opts] reserved for future use
 * @returns {object} parsed project.json object
 */
export const fullTextToProject = (text, opts = {}) => {
    void opts; // reserved for future use; kept in the signature for API stability
    if (typeof text !== 'string') throw new TypeError('fullTextToProject: text must be a string');
    const lines = text.split('\n');
    if (lines[0] !== HEADER) {
        throw new Error(`fullTextToProject: expected "${HEADER}" header, got ${JSON.stringify(lines[0])}`);
    }

    let project = null;
    let targetIndex = -1;
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith(PROJECT_PREFIX)) {
            project = JSON.parse(line.slice(PROJECT_PREFIX.length));
            if (!isObject(project) || !Array.isArray(project.targets)) {
                throw new Error('fullTextToProject: @project payload has no targets array');
            }
            continue;
        }
        if (line.startsWith(TARGET_PREFIX)) {
            targetIndex = Number(line.slice(TARGET_PREFIX.length).trim());
            if (!Number.isInteger(targetIndex) || !project || !project.targets[targetIndex]) {
                throw new Error(`fullTextToProject: invalid @target ${line}`);
            }
            continue;
        }
        if (line.startsWith(BLOCK_PREFIX)) {
            if (!project || targetIndex < 0) {
                throw new Error('fullTextToProject: @block before @project/@target');
            }
            const payload = line.slice(BLOCK_PREFIX.length);
            // The key and the value are two JSON values separated by a space.
            // Find the boundary by decoding the key first, then the remainder.
            const keyEnd = findJsonBoundary(payload);
            if (keyEnd < 0) throw new Error('fullTextToProject: malformed @block line');
            const key = JSON.parse(payload.slice(0, keyEnd));
            const block = JSON.parse(payload.slice(keyEnd + 1));
            if (typeof key !== 'string') throw new Error('fullTextToProject: @block key must be a string');
            project.targets[targetIndex].blocks[key] = block;
            continue;
        }
        // Human-readable projection / blank lines are not authoritative.
        if (line.trim() === '' || line.startsWith('//')) continue;
        throw new Error(`fullTextToProject: unrecognized line ${i + 1}: ${line.slice(0, 80)}`);
    }
    if (!project) throw new Error('fullTextToProject: missing @project line');
    return project;
};

// Locate the space that separates two consecutive JSON values on an @block
// line. Braces/brackets and strings (including escapes) must be balanced.
const findJsonBoundary = payload => {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < payload.length; i++) {
        const ch = payload[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{' || ch === '[') depth++;
        else if (ch === '}' || ch === ']') depth--;
        else if (ch === ' ' && depth === 0) return i;
    }
    return -1;
};

/**
 * Round-trip check: `JSON.stringify(fullTextToProject(projectToFullText(p)))`
 * must equal `JSON.stringify(p)`. Returns a diagnostic object instead of
 * throwing, so callers can report the exact first divergence.
 *
 * @param {object} project parsed project.json
 * @returns {{ok: boolean, originalBytes: number, restoredBytes: number, path: string|null, detail: string|null}}
 */
export const verifyFullText = project => {
    let restored = null;
    let error = null;
    try {
        restored = fullTextToProject(projectToFullText(project));
    } catch (err) {
        error = err.message;
    }
    const a = JSON.stringify(project);
    const b = error ? null : JSON.stringify(restored);
    const bytes = value => new TextEncoder().encode(value).length;
    if (error || a !== b) {
        const diff = error ? null : firstDifference(project, restored);
        return {
            ok: false,
            originalBytes: bytes(a),
            restoredBytes: b === null ? 0 : bytes(b),
            path: diff && diff.path,
            detail: error || (diff && diff.detail) || 'byte mismatch',
        };
    }
    return { ok: true, originalBytes: bytes(a), restoredBytes: bytes(b), path: null, detail: null };
};

// Recursively find the first differing JSON path, for actionable diagnostics.
const firstDifference = (a, b, path = '$') => {
    if (a === b) return null;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
        return { path, detail: `${JSON.stringify(a)} !== ${JSON.stringify(b)}` };
    }
    const keys = Array.isArray(a) ? a.map((_, i) => String(i)) : Object.keys(a);
    const otherKeys = Array.isArray(b) ? b.map((_, i) => String(i)) : Object.keys(b);
    if (keys.length !== otherKeys.length || keys.some((k, i) => k !== otherKeys[i])) {
        return { path, detail: `keys ${JSON.stringify(keys)} !== ${JSON.stringify(otherKeys)}` };
    }
    for (const key of keys) {
        const nested = firstDifference(a[key], b[key], Array.isArray(a) ? `${path}[${key}]` : `${path}.${key}`);
        if (nested) return nested;
    }
    return null;
};

/**
 * Produce ordinary scratchblocks text from sb3f (the "downgrade" tool).
 *
 * The rendered projection is taken from the payload JSON, not from the `//`
 * readable lines, so it is always in sync with the authoritative data.
 * Extension registration is best-effort (same policy as the rest of the
 * library); unknown opcodes are rendered as a hex-free `opcode` placeholder
 * rather than dropped.
 *
 * @param {string} text sb3f v1 text
 * @param {object} [opts] forwarded to toScratchblocks (locale, tab, ...)
 * @returns {Promise<string>} ordinary scratchblocks text
 */
export const fullTextToScratchblocks = async (text, opts = {}) => {
    const project = fullTextToProject(text, opts);
    try {
        await registerExtensionsFromProject(project, opts);
    } catch (err) {
        console.warn('Failed to register extensions:', err.message);
    }
    const locale = opts.locale || 'en';
    const renderOpts = { tab: '    ', ...opts };
    const parts = [];
    for (const target of project.targets || []) {
        const blocks = target && target.blocks ? target.blocks : {};
        const comments = target && target.comments ? target.comments : {};
        const rendered = [];
        for (const id of Object.keys(blocks)) {
            const block = blocks[id];
            if (!isObject(block) || !block.topLevel) continue;
            try {
                const text = toScratchblocks(id, blocks, locale, renderOpts, comments);
                if (text && text.trim()) rendered.push(text);
                else rendered.push(`// [sb3f: unrenderable block ${block.opcode || '<unknown>'} @ ${id}]`);
            } catch (err) {
                // Never lose a block: fall back to an explicit placeholder.
                rendered.push(`// [sb3f: ${block.opcode || '<unknown>'} @ ${id} — ${err.message}]`);
            }
        }
        parts.push(rendered.join('\n\n'));
    }
    return parts.filter(Boolean).join('\n\n');
};
