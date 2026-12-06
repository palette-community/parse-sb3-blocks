import Sanitizer from '../sanitizer.js';

class Input {
    constructor(content) {
        // `content == null ? '' : content` — NOT `content || ''`, which would
        // swallow the number 0 (and false): SB3 stores number inputs as
        // `[1, [4, 0]]`, and "move 0 steps" must not render as "move () steps".
        this.content = Sanitizer.sanitize(String(content === null || content === undefined ? '' : content));
    }

    toScratchblocks() {
        return this.content;
    }
}

class NumberInput extends Input {
    toScratchblocks() {
        return `(${this.content})`;
    }
}

class StringInput extends Input {
    toScratchblocks() {
        return `[${this.content}]`;
    }
}

class ColorPickerInput extends Input {
    toScratchblocks() {
        return `[${this.content}]`;
    }
}

class BroadcastMenuInput extends Input {
    toScratchblocks() {
        return `[${this.content} v]`;
    }
}

class EmptyBooleanInput extends Input {
    toScratchblocks() {
        return '<>';
    }
}

export {
    Input as default,
    NumberInput,
    StringInput,
    ColorPickerInput,
    BroadcastMenuInput,
    EmptyBooleanInput,
};
