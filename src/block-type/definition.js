import Stack from '../input/stack.js';
import { getMessageForLocale } from '../block-mapping/block-mapping.js';

export default class Definition {
    constructor(id, proc, inputtables) {
        this.id = id;
        this.proc = proc;
        // A custom block's body lives in a SUBSTACK, exactly like a C block.
        // Without it every block inside a `define` was silently dropped: the
        // definition rendered as a bare `define ...` line followed by nothing.
        this.inputtables = inputtables || {};
        if (!this.inputtables.SUBSTACK) this.inputtables.SUBSTACK = new Stack([]);
    }

    toScratchblocks(locale, opts) {
        // Functional replacement: a string replacement would interpret `$&`,
        // `$$`, `$1`... inside the (user-controlled) proc spec, corrupting the
        // rendered `define` line for custom blocks whose names contain `$`.
        const label = getMessageForLocale(locale, 'procedures_definition').replace(
            '{PROC}',
            () => this.proc,
        );
        const body = this.inputtables.SUBSTACK.toScratchblocks(locale, opts);
        if (!body.trim()) return label;
        const tab = (opts.tab || '').repeat((opts._stackNum || 1) - 1);
        return `${label}\n${body}\n${tab}end`;
    }
}
