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
            return rendered;
        })
        .join('\n');
};

export default toScratchblocks;
