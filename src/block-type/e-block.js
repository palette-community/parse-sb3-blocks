import Block from './block.js';

export default class EBlock extends Block {
    constructor(id, opcode, inputtables, block_key, else_key) {
        super(id, opcode, inputtables);
        this.block_key = block_key || 'SUBSTACK';
        this.else_key = else_key || 'SUBSTACK2';
    }

    toScratchblocks(locale, opts) {
        const blockLabel = this.blockSyntax(locale, opts);
        const firstBlocks = this.inputtables[this.block_key].toScratchblocks(locale, opts);
        // `else` and `end` are STRUCTURAL keywords of the scratchblocks text
        // format, not translatable labels: the reverse parser matches the
        // literal English words (from-scratchblocks.js looksLikeE/expectLine).
        // Localizing them (some locales have a CONTROL_ELSE translation) made
        // SB3 → text → SB3 round-trips diverge for E-blocks.
        const elseLabel = 'else';
        const elseBlocks = this.inputtables[this.else_key].toScratchblocks(locale, opts);
        const end = 'end';
        const tab = (opts.tab || '').repeat((opts._stackNum || 1) - 1);
        return `${blockLabel}${this.useOptions(locale, opts)}
${firstBlocks}
${tab}${elseLabel}
${elseBlocks}
${tab}${end}`;
    }
}
