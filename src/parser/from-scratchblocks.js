import Block from '../block-type/block.js';
import BooleanBlock from '../block-type/boolean-block.js';
import CBlock from '../block-type/c-block.js';
import EBlock from '../block-type/e-block.js';
import ReporterBlock from '../block-type/reporter-block.js';
import Variable from '../block-type/variable.js';
import Definition from '../block-type/definition.js';
import ProcedureCall from '../block-type/procedure-call.js';

import Icon from '../input/icon.js';
import Menu from '../input/menu.js';
import {
    NumberInput,
    StringInput,
    ColorPickerInput,
    EmptyBooleanInput,
} from '../input/input.js';
import Stack from '../input/stack.js';

import allBlocks from '../block-mapping/all-blocks.js';
import Sanitizer from '../sanitizer.js';
import { getMessageForLocale, getOptsForLocale } from '../block-mapping/block-mapping.js';
import { BLOCK, BOOLEAN_BLOCK, C_BLOCK, E_BLOCK, REPORTER_BLOCK } from '../block-mapping/block-enum.js';

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;

const classForType = type => {
    switch (type) {
        case C_BLOCK:
            return CBlock;
        case E_BLOCK:
            return EBlock;
        case REPORTER_BLOCK:
            return ReporterBlock;
        case BOOLEAN_BLOCK:
            return BooleanBlock;
        default:
            return Block;
    }
};

// Split a message into text/placeholder tokens.
const tokenizeTemplate = msg => {
    const tokens = [];
    let last = 0;
    // Argument names are NOT always upper-snake-case. TurboWarp extensions
    // routinely use lowerCamelCase (`databaseName`, `getValue`, `storeValue`),
    // and an upper-case-only class silently turned those placeholders into
    // literal text — the template then matched nothing and every block of such
    // an extension was dropped as an "Unknown scratchblocks statement".
    // (Empty `{}` still does not match: it needs at least one character.)
    const re = /\{([A-Za-z0-9_-]+)\}/g;
    let m;
    while ((m = re.exec(msg))) {
        if (m.index > last) tokens.push({ type: 'text', value: msg.slice(last, m.index) });
        tokens.push({ type: 'placeholder', key: m[1] });
        last = re.lastIndex;
    }
    if (last < msg.length) tokens.push({ type: 'text', value: msg.slice(last) });
    return tokens;
};

// Reverse scratchblocks escaping: \X -> X for X in ()[]<>@/
const unescape = s => {
    let out = '';
    let i = 0;
    while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) {
            out += s[i + 1];
            i += 2;
        } else {
            out += s[i];
            i++;
        }
    }
    return out;
};

// Split a trailing ` // comment` off a statement line. The separator only
// counts when it appears OUTSIDE any []/<> bracket pair and is not escaped —
// otherwise a string input such as `say [a // b]` would be truncated mid-value.
// Returns { code, comment } with comment === null when there is no comment.
const splitTrailingComment = line => {
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '\\') {
            i++; // skip the escaped character
            continue;
        }
        if (ch === '[' || ch === '<') {
            depth++;
        } else if (ch === ']' || ch === '>') {
            if (depth > 0) depth--;
        } else if (depth === 0 && ch === ' ' && line.startsWith(' // ', i)) {
            return { code: line.slice(0, i).trim(), comment: line.slice(i + 4).trim() };
        }
    }
    return { code: line, comment: null };
};

// Tokenize a scratchblocks line. Each (...), <...>, [...] or @icon becomes one token.
const tokenizeLine = line => {
    const tokens = [];
    let i = 0;
    let text = '';
    const pushText = () => {
        if (text) {
            tokens.push({ type: 'text', value: text });
            text = '';
        }
    };
    while (i < line.length) {
        const c = line[i];
        if (c === '\\' && i + 1 < line.length && '()[]<>@/'.includes(line[i + 1])) {
            text += line[i + 1];
            i += 2;
            continue;
        }
        if (c === '/' && line[i + 1] === '/') {
            pushText();
            tokens.push({ type: 'comment', value: line.slice(i + 2).trim() });
            break;
        }
        if (c === '(' || c === '<' || c === '[' || c === '@') {
            pushText();
            if (c === '@') {
                let j = i + 1;
                while (j < line.length && /[A-Za-z]/.test(line[j])) j++;
                tokens.push({ type: 'icon', value: line.slice(i + 1, j), kind: 'icon' });
                i = j;
                continue;
            }
            const open = c;
            const close = c === '(' ? ')' : c === '<' ? '>' : ']';
            let depth = 0;
            let j = i;
            for (; j < line.length; j++) {
                if (line[j] === '\\' && j + 1 < line.length) {
                    j++;
                    continue;
                }
                if (line[j] === open) depth++;
                else if (line[j] === close) {
                    depth--;
                    if (depth === 0) {
                        j++;
                        break;
                    }
                }
            }
            const inner = line.slice(i, j);
            const kind = c === '(' ? 'reporter' : c === '<' ? 'boolean' : 'menu';
            tokens.push({ type: 'expr', value: inner, kind });
            i = j;
            continue;
        }
        text += c;
        i++;
    }
    pushText();
    return tokens;
};

const matchTokens = (lineTokens, template) => {
    const lt = lineTokens.filter(t => t.type !== 'comment');
    if (lt.length !== template.length) return null;
    const map = {};
    for (let i = 0; i < lt.length; i++) {
        const l = lt[i];
        const t = template[i];
        if (t.type === 'text') {
            if (l.type !== 'text') return null;
            // Templates may escape comparison operators (e.g. `\<`), while the
            // rendered line has them unescaped. Compare the unescaped forms.
            if (unescape(l.value).trim() !== unescape(t.value).trim()) return null;
        } else {
            if (l.type === 'text') return null;
            map[t.key] = l;
        }
    }
    return map;
};

// Build candidate templates once per locale. The candidate set derives purely
// from allBlocks + translations, which only change when extensions are
// registered — so cache per locale and let extension registration invalidate
// it (see invalidateCandidateCache).
const candidatesCache = new Map();

const buildCandidates = locale => {
    const cached = candidatesCache.get(locale);
    if (cached) return cached;
    const stmt = [];
    const expr = [];
    Object.keys(allBlocks).forEach(opcode => {
        const info = allBlocks[opcode];
        if (info.noTranslation) return;
        const msg = getMessageForLocale(locale, opcode);
        let template = tokenizeTemplate(msg);
        // Some English translations drop their placeholders (e.g. CONTROL_STOP
        // => "stop"). Fall back to the canonical defaultMessage so the reverse
        // parser can still capture inputs. Forward emits placeholder-shaped
        // syntax, so this keeps round-trips lossless.
        if (!template.some(t => t.type === 'placeholder') && info.defaultMessage) {
            const dmTpl = tokenizeTemplate(Sanitizer.labelSanitize(info.defaultMessage));
            if (dmTpl.some(t => t.type === 'placeholder')) template = dmTpl;
        }
        const type = info.type || BLOCK;
        const cand = { opcode, type, template };
        if (type === REPORTER_BLOCK || type === BOOLEAN_BLOCK) expr.push(cand);
        else stmt.push(cand);
    });
    const result = { stmt, expr };
    candidatesCache.set(locale, result);
    return result;
};

/**
 * Drop the per-locale candidate caches. Must be called whenever new blocks or
 * translations are registered (extension registration, locale changes), so the
 * next parse rebuilds candidates with the latest definitions.
 */
export const invalidateCandidateCache = () => {
    candidatesCache.clear();
};

class Parser {
    constructor(text, opts) {
        this.opts = Object.assign({ locale: 'en', tab: ' '.repeat(4) }, opts);
        this.lines = text.split('\n');
        this.pos = 0;
        this.candidates = buildCandidates(this.opts.locale);
    }

    indentOf(line) {
        const unit = this.opts.tab;
        let count = 0;
        let i = 0;
        while (line.startsWith(unit, i)) {
            count++;
            i += unit.length;
        }
        return count;
    }

    nextNonBlank() {
        while (this.pos < this.lines.length) {
            const line = this.lines[this.pos];
            if (line.trim() === '') {
                this.pos++;
                continue;
            }
            return line;
        }
        return null;
    }

    // Parse the inline value of an expression token into an Inputtable.
    parseExpr(token) {
        if (token.type === 'icon') return new Icon(token.value);
        const raw = token.value;
        const inner = raw.slice(1, -1);
        if (token.kind === 'menu') {
            // [value v] -> menu; [value] -> string/color input
            const m = /^([\s\S]*?)\s+v$/.exec(inner);
            if (m) return new Menu(null, null, unescape(m[1]));
            if (COLOR_RE.test(inner)) return new ColorPickerInput(unescape(inner));
            return new StringInput(unescape(inner));
        }
        if (token.kind === 'boolean') {
            if (inner.trim() === '') return new EmptyBooleanInput();
            const varMatch = /(.+?)::\s*variables$/.exec(inner);
            if (varMatch) return new Variable(null, unescape(varMatch[1]), 'variables', BOOLEAN_BLOCK);
            let work = inner;
            let options = null;
            const optTail = /^(.*?)::\s*([\w-]+)(?:\s+([\w-]+))?$/.exec(inner);
            if (optTail && optTail[2] !== 'variables' && optTail[2] !== 'list') {
                work = optTail[1];
                options = { category: optTail[2], type: optTail[3] };
            }
            const block = this.matchBlock(work, this.candidates.expr, options);
            if (block) {
                if (options) block._options = options;
                return block;
            }
            return new Variable(null, unescape(work), null, BOOLEAN_BLOCK);
        }
        // reporter
        const listMatch = /(.+?)::\s*list$/.exec(inner);
        if (listMatch) return new Variable(null, unescape(listMatch[1]), 'list', REPORTER_BLOCK);
        const varMatch = /(.+?)::\s*variables$/.exec(inner);
        if (varMatch) return new Variable(null, unescape(varMatch[1]), 'variables', REPORTER_BLOCK);
        // Strip a trailing ::category / ::type option (e.g. `length of [x v]::data`)
        // without consuming the `::variables` / `::list` variable forms above.
        let work = inner;
        let options = null;
        const optTail = /^(.*?)::\s*([\w-]+)(?:\s+([\w-]+))?$/.exec(inner);
        if (optTail && optTail[2] !== 'variables' && optTail[2] !== 'list') {
            work = optTail[1];
            options = { category: optTail[2], type: optTail[3] };
        }
        if (NUMBER_RE.test(work)) return new NumberInput(work);
        const block = this.matchBlock(work, this.candidates.expr, options);
        if (block) {
            if (options) block._options = options;
            return block;
        }
        return new Variable(null, unescape(inner), null, REPORTER_BLOCK);
    }

    // Match an inner string against reporter/boolean block templates.
    matchBlock(inner, candidates, options) {
        const tokens = tokenizeLine(inner).filter(t => t.type !== 'comment');
        let matches = [];
        for (const cand of candidates) {
            const map = matchTokens(tokens, cand.template);
            if (!map) continue;
            matches.push({ cand, map });
        }
        if (!matches.length) {
            // Fallback for custom-block arguments. `argument_reporter_*` is
            // marked noTranslation, so it never enters the candidate list —
            // which meant every `(name::custom)` argument reporter failed to
            // match and was silently dropped, gutting any project whose custom
            // blocks take arguments. By the time we get here parseExpr has
            // already stripped the `::custom` suffix, so `inner` is the bare
            // argument name and `options.category` is 'custom'. Only used when
            // nothing else matched, so it cannot steal a match from a real block.
            if (options && options.category === 'custom' && String(inner).trim()) {
                return new Variable(null, unescape(inner), 'custom', REPORTER_BLOCK);
            }
        }
        if (!matches.length) return null;
        // Use a trailing ::category hint to disambiguate identical-looking templates
        // (e.g. `length of [x v]::data` vs `length of [x v]::operators`).
        if (options && options.category) {
            const filtered = matches.filter(m => {
                const o = getOptsForLocale(this.opts.locale, m.cand.opcode);
                return o && o.category === options.category;
            });
            if (filtered.length) matches = filtered;
        }
        const { cand, map } = matches[0];
        const inputtables = {};
        Object.keys(map).forEach(key => {
            inputtables[key] = this.parseExpr(map[key]);
        });
        const Cls = classForType(cand.type);
        const block = new Cls(null, cand.opcode, inputtables);
        // Let any menus learn their parent opcode for static/dynamic
        // disambiguation (and label -> canonical value rewriting).
        Object.keys(inputtables).forEach(k => {
            if (inputtables[k] instanceof Menu) inputtables[k].setOpcode(cand.opcode, this.opts.locale);
        });
        return block;
    }

    // Match a statement-level line; returns {cand, map} or null.
    matchStatement(lineTokens) {
        const matches = [];
        for (const cand of this.candidates.stmt) {
            const map = matchTokens(lineTokens, cand.template);
            if (map) matches.push({ cand, map });
        }
        if (!matches.length) return null;
        if (matches.length === 1) return matches[0];
        // Ambiguous: prefer a C/E block when structure indicates else.
        const hasElse = this.looksLikeE();
        for (const m of matches) {
            if (m.cand.type === E_BLOCK && hasElse) return m;
        }
        for (const m of matches) {
            if (m.cand.type !== E_BLOCK) return m;
        }
        return matches[0];
    }

    looksLikeE() {
        // Peek following lines (within this script) for an `else` separator.
        let p = this.pos + 1;
        const base = this.indentOf(this.lines[this.pos]);
        while (p < this.lines.length) {
            const line = this.lines[p];
            if (line.trim() === '') {
                p++;
                continue;
            }
            const lvl = this.indentOf(line);
            if (lvl < base) break;
            if (lvl === base && line.trim() === 'else') return true;
            if (lvl === base) break;
            p++;
        }
        return false;
    }

    parseStatement(baseIndent) {
        const rawLine = this.lines[this.pos];
        let line = rawLine.trim();
        // Trailing comment handling. The separator must be OUTSIDE any
        // []/<> brackets and not escaped, otherwise a string input like
        // `say [a // b]` would be truncated at the in-string " // ".
        let comment = null;
        const split = splitTrailingComment(line);
        if (split.comment !== null) {
            comment = split.comment;
            line = split.code;
        }
        // Procedure definition.
        if (line.startsWith('define ')) {
            const proc = line.slice(6).trim();
            const block = new Definition(null, proc);
            block.comment = comment;
            this.pos++;
            // The body is an indented stack terminated by `end`, exactly like
            // a C block. Parsing only the `define` line dropped every block
            // inside every custom block — the single biggest source of
            // round-trip loss for any project that uses custom blocks.
            // An empty body renders without `end`, and expectLine tolerates
            // its absence.
            //
            // Only consume when a body is actually there: consumeSubstack
            // skips blank lines unconditionally, so calling it for an
            // empty-bodied define would eat the blank line that separates it
            // from the next script and merge the two.
            if (this.hasIndentedBody(baseIndent)) {
                this.consumeSubstack(block, 'SUBSTACK', baseIndent);
                this.expectLine('end');
            }
            return block;
        }
        // Procedure call (identified by trailing ::custom).
        if (/::\s*custom$/.test(line)) {
            const procPart = line.replace(/::\s*custom$/, '').trim();
            const { proc, args } = this.parseProcCall(procPart);
            const block = new ProcedureCall(null, proc, args);
            block.comment = comment;
            this.pos++;
            return block;
        }
        // Generic statement.
        let tokens = tokenizeLine(line);
        // Strip trailing block options (::category / ::type). These may be glued
        // to the final word (e.g. "key pressed::event") or a separate token.
        let options = {};
        const last = tokens[tokens.length - 1];
        if (last && last.type === 'text') {
            const optMatch = /^::\s*([\w-]+)(?:\s+([\w-]+))?$/.exec(last.value.trim());
            if (optMatch) {
                options = { category: optMatch[1], type: optMatch[2] };
                tokens = tokens.slice(0, -1);
            } else {
                const tailMatch = /^(.*?)::\s*([\w-]+)(?:\s+([\w-]+))?$/.exec(last.value.trim());
                if (tailMatch) {
                    options = { category: tailMatch[2], type: tailMatch[3] };
                    last.value = tailMatch[1];
                }
            }
        }
        // A lone reporter/boolean expression on its own line (a floating reporter,
        // e.g. a top-level extension reporter) isn't a statement, so match it via
        // the expression candidates instead of the statement ones.
        if (tokens.length === 1) {
            const t = tokens[0];
            if (t.kind === 'reporter' || t.kind === 'boolean') {
                const block = this.parseExpr(t);
                block.comment = comment;
                this.pos++;
                return block;
            }
        }
        const matched = this.matchStatement(tokens);
        if (!matched) {
            // Unknown statement: warn and skip its whole subtree (mirrors parseScript,
            // which drops the unknown block and everything parented to it).
            console.warn('Unknown scratchblocks statement:', line);
            this.pos++;
            while (this.pos < this.lines.length) {
                const l = this.lines[this.pos];
                if (l.trim() === '') {
                    this.pos++;
                    continue;
                }
                if (this.indentOf(l) > baseIndent) {
                    this.pos++;
                    continue;
                }
                break;
            }
            return null;
        }
        const { cand, map } = matched;
        const inputtables = {};
        Object.keys(map).forEach(key => {
            inputtables[key] = this.parseExpr(map[key]);
        });
        Object.keys(inputtables).forEach(k => {
            if (inputtables[k] instanceof Menu) inputtables[k].setOpcode(cand.opcode, this.opts.locale);
        });
        const Cls = classForType(cand.type);
        const block = new Cls(null, cand.opcode, inputtables);
        block.comment = comment;
        if (options.category) block._options = options;
        this.pos++;
        if (cand.type === C_BLOCK) {
            this.consumeSubstack(block, 'SUBSTACK', baseIndent);
            this.expectLine('end');
        } else if (cand.type === E_BLOCK) {
            this.consumeSubstack(block, 'SUBSTACK', baseIndent);
            this.expectLine('else');
            this.consumeSubstack(block, 'SUBSTACK2', baseIndent);
            this.expectLine('end');
        }
        return block;
    }

    expectLine(text) {
        const line = this.lines[this.pos];
        if (line && line.trim() === text) {
            this.pos++;
            return true;
        }
        return false;
    }

    hasIndentedBody(baseIndent) {
        for (let p = this.pos; p < this.lines.length; p++) {
            const line = this.lines[p];
            if (line.trim() === '') continue;
            return this.indentOf(line) > baseIndent;
        }
        return false;
    }

    consumeSubstack(block, key, baseIndent) {
        const blocks = [];
        while (this.pos < this.lines.length) {
            const rawLine = this.lines[this.pos];
            if (rawLine.trim() === '') {
                this.pos++;
                continue;
            }
            const lvl = this.indentOf(rawLine);
            if (lvl <= baseIndent) break;
            const stmt = this.parseStatement(baseIndent + 1);
            if (stmt) blocks.push(stmt);
        }
        block.inputtables = block.inputtables || {};
        block.inputtables[key] = new Stack(blocks);
    }

    parseStack(baseIndent) {
        const blocks = [];
        while (this.pos < this.lines.length) {
            const rawLine = this.lines[this.pos];
            if (rawLine.trim() === '') break;
            const lvl = this.indentOf(rawLine);
            if (lvl < baseIndent) break;
            if (lvl > baseIndent) break;
            const stmt = this.parseStatement(baseIndent);
            if (stmt) blocks.push(stmt);
        }
        return blocks;
    }

    parseProcCall(procPart) {
        const tokens = tokenizeLine(procPart).filter(t => t.type !== 'comment');
        const argObj = [];
        let proc = '';
        tokens.forEach(t => {
            if (t.type === 'text') {
                proc += t.value;
            } else if (t.kind === 'boolean') {
                proc += '%b';
                argObj.push(this.parseExpr(t));
            } else {
                proc += '%s';
                argObj.push(this.parseExpr(t));
            }
        });
        return { proc, args: argObj };
    }

    parse() {
        const scripts = [];
        while (this.pos < this.lines.length) {
            const line = this.nextNonBlank();
            if (line === null) break;
            const base = this.indentOf(line);
            const stack = this.parseStack(base);
            if (stack.length) scripts.push(stack);
        }
        return scripts;
    }
}

const parseScratchblocks = (text, opts) => {
    const parser = new Parser(text, opts);
    return parser.parse();
};

export default parseScratchblocks;
