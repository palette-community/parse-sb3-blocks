import Sanitizer from '../sanitizer.js';
import { getMenuItemForLocale, getMenuValueForLabel, isSpecialMenuValue } from '../block-mapping/block-mapping.js';

export default class Menu {
    constructor(id, opcode, content) {
        this.id = id;
        // note: opcode is the opcode of the PARENT block.
        this.opcode = opcode;
        this.content = content;
        this.isSpecial = isSpecialMenuValue(opcode, content);
    }

    // Learn the parent opcode after matching (the parser builds menus
    // before it knows which block they belong to). Recomputes isSpecial and
    // rewrites a localized label back to its canonical value, so the sb3 we
    // generate stores menu VALUES (e.g. "all") rather than display text
    // (e.g. "全部").
    setOpcode(opcode, locale) {
        this.opcode = opcode;
        this.isSpecial = isSpecialMenuValue(opcode, this.content);
        if (!this.isSpecial && locale) {
            const value = getMenuValueForLabel(locale, opcode, this.content);
            if (value !== null) {
                this.content = value;
                this.isSpecial = true;
            }
        }
    }

    blockSyntax(locale) {
        return getMenuItemForLocale(locale, this.opcode, this.content);
    }

    toScratchblocks(locale) {
        if (!this.isSpecial) return `[${Sanitizer.sanitize(this.content)} v]`;
        // blockSyntax() already returns a sanitized label (getMenuItemForLocale
        // sanitizes); sanitizing again would double-escape `)`, `]`, `\`, `@`
        // (e.g. `\)` → `\\)`) and leave stray backslashes after a round-trip.
        return `[${this.blockSyntax(locale)} v]`;
    }
}
