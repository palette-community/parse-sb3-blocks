import Sanitizer from '../sanitizer.js';
export default class ProcedureCall {
    constructor(id, proc, argObj) {
        this.id = id;
        this.proc = proc;
        this.argObj = argObj;
    }

    toScratchblocks(locale, opts) {
        let i = 0;
        // %n (number) must be substituted too — it used to leak through as a
        // literal "%n" for custom blocks with numeric arguments. Guard the
        // index so a malformed proccode (more placeholders than args) degrades
        // to an empty slot instead of crashing.
        const procCode = Sanitizer.labelSanitize(this.proc).replace(/%([nsb])/g, () => {
            const arg = this.argObj[i++];
            return arg ? arg.toScratchblocks(locale, opts) : '';
        });
        return `${procCode}::custom`;
    }
}
