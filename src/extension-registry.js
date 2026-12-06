import allBlocks, { allMenus } from './block-mapping/all-blocks.js';
import Sanitizer from './sanitizer.js';
import {
    BLOCK,
    BOOLEAN_BLOCK,
    C_BLOCK,
    REPORTER_BLOCK,
} from './block-mapping/block-enum.js';
import { parseExtension } from 'scratch-sandbox';
import { invalidateCandidateCache } from './parser/from-scratchblocks.js';

// extensionId -> source URL, populated when an extension is registered with a
// known URL. Used to re-emit a project's `extensions` array on serialization so
// a generated SB3 can be re-parsed (and its extensions auto-loaded) later.
const extensionUrls = Object.create(null);
// URLs already fetched+registered this session, so a repeated project load
// (e.g. both halves of a round-trip) doesn't re-register and spam warnings.
const loadedExtensionUrls = new Set();

// Argument types that surface as a (static or dynamic) menu dropdown.
const MENU_ARG_TYPES = new Set([
    'broadcast',
    'costume',
    'backdrop',
    'sprite',
    'stage',
    'target',
    'variable',
    'list',
    'content',
    'menu',
]);

// Convert a Scratch extension block text into a scratchblocks template.
// Placeholders may appear as `[ARG]`, `%1`, or legacy `%s/%n/%b/%m.x/%d.x`.
// Arg names come from `info.arguments` (insertion order) so the resulting
// `{NAME}` placeholders line up with the SB3 `inputs` keys.
const convertTemplate = (raw, argNames) => {
    let t = raw === null || raw === undefined ? '' : String(raw);
    if (t === '') return '';
    if (/\[[^\]]+]/.test(t)) {
        t = t.replace(/\[(.+?)]/g, (_m, name) => `{${name}}`);
    } else if (/%\d+/.test(t)) {
        t = t.replace(/%(\d+)/g, (_m, n) => `{${argNames[Number(n) - 1] || `ARG${n}`}}`);
    } else if (/%[snbmd]|%m\.|%d\./.test(t)) {
        let i = 0;
        t = t.replace(/%[snbmd]\.?\w*/g, () => `{${argNames[i++] || `ARG${i}`}}`);
    }
    return Sanitizer.labelSanitize(t);
};

const mapBlockType = bt => {
    switch (bt) {
        case 'reporter':
            return REPORTER_BLOCK;
        case 'boolean':
            return BOOLEAN_BLOCK;
        case 'conditional':
        case 'loop':
            return C_BLOCK;
        case 'command':
        case 'hat':
        case 'event':
        default:
            return BLOCK;
    }
};

// Turn a raw `getInfo()` descriptor into a serializable extension meta object.
// `opts.url` records the source URL so the reverse path can re-emit it.
export const compileExtensionInfo = (info, opts = {}) => {
    const id = info.id;
    const url = opts.url || null;
    const blocks = [];
    for (const b of info.blocks || []) {
        if (b.blockType === 'label' || b.blockType === 'button') continue;
        // Some extensions ship entries without an opcode (menus, spacers,
        // malformed blocks). They cannot be referenced from a project, and
        // keeping them would poison the opcode tables with an `undefined` key.
        if (!b.opcode) continue;
        const argEntries = Object.entries(b.arguments || {});
        const argNames = argEntries.map(([name]) => name);
        const template = convertTemplate(b.text || b.blockText || b.opcode, argNames);
        const args = argEntries.map(([name, a]) => {
            const isMenu = !!(a && (a.menu || MENU_ARG_TYPES.has(a.type) || a.type === 'menu'));
            return {
                name,
                type: a ? a.type : '',
                menu: a && a.menu ? a.menu : isMenu ? name : undefined,
            };
        });
        // Scratch stores an extension menu's selected value in the shadow
        // block under the MENU's name (e.g. `mouseButton`), not under the
        // block's argument name (e.g. `MOUSE_BUTTON`). Without this remap the
        // reverse parser looks up the wrong field key and throws
        // "Non-existent key ...", which used to take down the whole target.
        const remap = {};
        for (const a of args) {
            if (a.menu && a.menu !== a.name) remap[a.name] = a.menu;
        }
        const type = mapBlockType(b.blockType);
        const block = {
            opcode: b.opcode,
            extensionId: id,
            isHat: b.blockType === 'hat' || b.blockType === 'event',
            type,
            template,
            args,
            remap,
        };
        if (type === C_BLOCK) block.branchCount = b.branchCount || 1;
        blocks.push(block);
    }
    return {
        id,
        name: info.name,
        url,
        color1: info.color1 || null,
        menus: info.menus || {},
        blocks,
    };
};

// Register a compiled meta into the global allBlocks / allMenus tables so both
// the forward (SB3 -> text) and reverse (text -> SB3) parsers pick it up.
export const registerExtensionMeta = meta => {
    // New opcodes/menus change the reverse parser's candidate set, so drop
    // its per-locale cache (it rebuilds lazily on the next parse).
    invalidateCandidateCache();
    if (meta.url) extensionUrls[meta.id] = meta.url;
    for (const b of meta.blocks) {
        // Scratch namespaces extension block opcodes as `<extensionId>_<opcode>`
        // in SB3 (e.g. `lmscomments_commentHat`), while getInfo() declares them
        // bare (`commentHat`). Register exactly ONE canonical key — the
        // namespaced form, unless the declaration already carries the prefix
        // (fixtures do: `myext_hello`).
        //
        // Registering the bare form as well looked harmless but was not: the
        // reverse parser builds its candidate list from every key in allBlocks,
        // so the duplicate produced two candidates with identical templates AND
        // identical categories (both report the extension id). The `::extId`
        // hint in the .sb text therefore cannot tell them apart, and the first
        // match won — the bare opcode. Every extension block then came back
        // from the reverse path WITHOUT its prefix, silently changing opcodes
        // (e.g. `lmscomments_commentHat` -> `commentHat`).
        //
        // Registering only the bare form was equally wrong in the other
        // direction: real projects reference the namespaced opcode, so forward
        // rendering saw an unknown opcode and dropped the block — and a dropped
        // C-block takes its whole substack with it.
        //
        // Three shapes exist in the wild:
        //   1. TurboWarp "core" extensions use the opcode AS the extension id
        //      (`id: 'control_while'`, `opcode: 'control_while'`) and projects
        //      reference them bare — prefixing would produce the never-used
        //      `control_while_control_while`.
        //   2. Fixtures pre-namespace (`id: 'myext'`, `opcode: 'myext_hello'`).
        //   3. Real extensions declare bare (`opcode: 'commentHat'`) and
        //      projects reference `lmscomments_commentHat`.
        const opcode =
            b.opcode === meta.id || b.opcode.startsWith(`${meta.id}_`)
                ? b.opcode
                : `${meta.id}_${b.opcode}`;
        {
            if (Object.prototype.hasOwnProperty.call(allBlocks, opcode)) {
                console.warn(`registerExtension: opcode already defined, skipping ${opcode}`);
                continue;
            }
            allBlocks[opcode] = {
                defaultMessage: b.template,
                type: b.type,
                extensionId: meta.id,
                isHat: b.isHat,
                // Maps a menu argument name to the shadow block's field key.
                remap: b.remap || {},
                defaultOptions: { category: meta.id },
            };
        }
        for (const a of b.args) {
            if (!a.menu) continue;
            const menuDef = meta.menus[a.menu];
            if (!menuDef) continue;
            const items = Array.isArray(menuDef)
                ? menuDef
                : menuDef.items || [];
            allMenus[opcode] = allMenus[opcode] || {};
            for (const item of items) {
                const val =
                    typeof item === 'string' ? item : item && (item.value !== null && item.value !== undefined ? item.value : item.text);
                if (val === null || val === undefined) continue;
                allMenus[opcode][val] = { defaultMessage: String(val) };
            }
        }
    }
};

// Compile + register directly from a raw getInfo() descriptor.
// `opts.url` records the source URL for later re-emission.
export const registerExtensionInfo = (info, opts = {}) => {
    registerExtensionMeta(compileExtensionInfo(info, opts));
};

// Register several descriptors at once.
export const registerExtensions = infos => {
    for (const info of infos) registerExtensionInfo(info);
};

// Parse extension JS source via scratch-sandbox and register the result.
// `opts` is forwarded to scratch-sandbox's parseExtension (url, fetch, ...).
export const registerExtensionFromSource = async (source, opts = {}) => {
    const result = await parseExtension(source, opts);
    if (!result.ok) {
        throw new Error(
            `registerExtensionFromSource failed for ${result.extensionId || '?'}:\n` +
                JSON.stringify(result.errors)
        );
    }
    registerExtensionInfo(result.info, { url: opts.url });
    return result;
};

// Fetch an extension JS source by URL and register it.
// `opts.fetch` supplies a fetch implementation (handy for tests/offline caches);
// otherwise the global fetch is used when available.
export const registerExtensionFromUrl = async (url, opts = {}) => {
    if (loadedExtensionUrls.has(url)) return null;
    const fetchImpl = opts.fetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!fetchImpl) {
        throw new Error('registerExtensionFromUrl: no fetch implementation available (pass opts.fetch)');
    }
    const res = await fetchImpl(url);
    if (!res.ok) {
        throw new Error(`Failed to fetch extension ${url}: ${res.status} ${res.statusText}`);
    }
    const source = await res.text();
    const result = await registerExtensionFromSource(source, { url, fetch: fetchImpl, ...opts });
    loadedExtensionUrls.add(url);
    return result;
};

// Register TurboWarp "core" extensions (control_while, etc.) that are injected
// by TurboWarp and may not appear in a project's `extensions` array, so they
// cannot be auto-fetched. Idempotent: only runs once per process.
let builtinsRegistered = false;
export const registerBuiltinExtensions = async () => {
    if (builtinsRegistered) return;
    try {
        const mod = await import('./extensions/turbowarp-core.js');
        const infos = mod.default || [];
        for (const info of infos) registerExtensionInfo(info);
    } finally {
        builtinsRegistered = true;
    }
};

// Auto-load every extension referenced by a project's top-level `extensions`
// array. Entries that are http(s) URLs are fetched and registered; bare IDs
// (e.g. "pen", "music") are built-in/core extensions resolved from the bundled
// block metadata (all-blocks.js / registerBuiltinExtensions) and must NOT be
// treated as URLs. A fetch failure is warned and skipped so a missing/failed
// extension does not abort conversion of the rest of the project.
export const registerExtensionsFromProject = async (project, opts = {}) => {
    await registerBuiltinExtensions();
    // Bundled extensions (src/extensions/) ship with the package and need no
    // network; register them too so projects referencing them render with real
    // labels instead of hex placeholders.
    await registerBundledExtensions();
    const entries = (project && Array.isArray(project.extensions)) ? project.extensions : [];
    for (const entry of entries) {
        if (typeof entry !== 'string' || !/^https?:\/\//i.test(entry)) continue;
        try {
            await registerExtensionFromUrl(entry, opts);
        } catch (e) {
            console.warn(`Could not load extension ${entry}: ${e.message}`);
        }
    }
};

// Collect the source URLs for the extensions used by the given block opcodes,
// for re-emitting a project's `extensions` array on serialization.
export const projectExtensionsForOpcodes = opcodes => {
    const urls = [];
    const seen = new Set();
    for (const op of opcodes) {
        const info = allBlocks[op];
        const id = info && info.extensionId;
        const url = id && extensionUrls[id];
        if (url && !seen.has(url)) {
            seen.add(url);
            urls.push(url);
        }
    }
    return urls;
};

// Register all extensions bundled under ./extensions (generated by the
// extractor script). Safe to call even when no extensions are bundled.
export const registerBundledExtensions = async () => {
    try {
        const mod = await import('./extensions/index.js');
        const infos = mod.default || [];
        for (const info of infos) registerExtensionInfo(info);
    } catch (e) {
        if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    }
};
