import { getMessageForLocale } from '../block-mapping/block-mapping.js';

export default class Definition {
    constructor(id, proc) {
        this.id = id;
        this.proc = proc;
    }

    toScratchblocks(locale) {
        // Functional replacement: a string replacement would interpret `$&`,
        // `$$`, `$1`... inside the (user-controlled) proc spec, corrupting the
        // rendered `define` line for custom blocks whose names contain `$`.
        return getMessageForLocale(locale, 'procedures_definition').replace('{PROC}', () => this.proc);
    }
}
