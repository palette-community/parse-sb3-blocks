import parseScript from './parse.js';

const toScratchblocks = (scriptStart, blocks, locale, opts, comments) => {
    if (!opts) opts = {};
    opts = Object.assign(
        {
            tab: ' '.repeat(4),
            variableStyle: 'none',
            _stackNum: 0,
        },
        opts
    );
    const parsed = parseScript(scriptStart, blocks, comments);
    // Optional observation hook for higher layers (e.g. block-level diff
    // engines) that need to map a payload block id to its rendered text lines.
    // It is read-only: rendered text and the final output are unchanged.
    const onBlock = typeof opts.onBlock === 'function' ? opts.onBlock : null;
    // Line numbers are 1-based within the text returned by THIS call.
    let line = 1;
    return parsed
        .map(block => {
            let rendered = block.toScratchblocks(locale, opts);
            if (block.comment) {
                // SB3 comments may contain newlines, but the scratchblocks text
                // format is line-based — a raw \n would split the comment across
                // lines and corrupt the following block's indentation. Flatten
                // to spaces (control characters are already stripped by sanitize).
                const comment = String(block.comment).replace(/\s+/g, ' ').trim();
                if (comment) {
                    const nl = rendered.indexOf('\n');
                    if (nl === -1) rendered = `${rendered} // ${comment}`;
                    else rendered = `${rendered.slice(0, nl)} // ${comment}${rendered.slice(nl)}`;
                }
            }
            if (onBlock) {
                const lineCount = rendered.split('\n').length;
                onBlock(block.id, rendered, line, line + lineCount - 1);
                line += lineCount; // join()'s '\n' starts the next block on this line
            }
            return rendered;
        })
        .join('\n');
};

export default toScratchblocks;
