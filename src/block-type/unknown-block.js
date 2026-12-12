import Block from './block.js';

// Placeholder for a statement block whose opcode is not registered. Scratchblocks
// renders `...` as its built-in grey ellipsis block. Any SUBSTACK(SUBSTACK2, ...)
// carried by the unknown block is still emitted beneath it, so blocks in its
// "belly" never silently disappear from the readable projection.
export default class UnknownBlock extends Block {
    toScratchblocks(locale, opts) {
        const label = super.toScratchblocks(locale, opts);
        const stacks = Object.keys(this.inputtables)
            .filter(key => key.startsWith('SUBSTACK'))
            .sort()
            .map(key => this.inputtables[key].toScratchblocks(locale, opts))
            .filter(text => text.trim());
        if (!stacks.length) return label;
        const endTab = (opts.tab || '').repeat((opts._stackNum || 1) - 1);
        return `${label}\n${stacks.join('\n')}\n${endTab}end`;
    }
}
