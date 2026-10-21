English | **[中文](README.zh-CN.md)**

# parse-sb3-blocks

**parse-sb3-blocks** parses Scratch 3.0 block formats, and convert it to [scratchblocks](https://github.com/scratchblocks/scratchblocks) format.

English | **[中文](README.zh-CN.md)**

> **Fork by palette-community developers.** This repository is a maintained fork of apple502j/parse-sb3-blocks. Our fork extends it with a **bidirectional parser**: in addition to the original SB3-JSON → scratchblocks direction, it can parse scratchblocks text back into the SB3 block graph, enabling lossless structural round trips. It is used as the parser for the [palette-community/scratch-toolchain](https://github.com/palette-community/scratch-toolchain).

## Usage
### Example
```js
import {toScratchblocks} from 'parse-sb3-blocks';

const sb3blocks = {
    'ND,(]G?KLIy(IZrd2sl.': {
        opcode: 'event_whenflagclicked',
        ...
    }
};

console.log(toScratchblocks('ND,(]G?KLIy(IZrd2sl.', sb3blocks, 'en', {tabs: ' '.repeat(4)}));
```

### toScratchblocks
**toScratchblocks** is a function. This can take three to four arguments:

- scriptStart: The block ID to start parsing from. **This must be a block ID of Connectable** (which includes hat blocks.)
- blocks: serialized SB3 format (project.json format) of blocks.
- locale: Locale to use. `en` should always be available.
- opts: Optional. It can be an object (see below)
- comments: Optional. The target's `comments` map (keyed by comment ID). When provided, block comments are rendered as `// comment` trailing annotations.

#### Options
`opts` can have these properties.

- tabs: Tab characters used by C/E blocks for indenting. **Note that while parse-sb3-blocks can use non-space/tab indent, scratchblocks only accepts tab or spaces.** Pass empty string to remove indents. Defaults to four spaces.
- variableStyle: If set to `none` (default), variables will never have `::variables` at the end. If set to `always`, it will always have `::variables`. If set to `as-needed`, it will have `::variables` if block name conflicts.

### Bidirectional conversion
The library supports a lossless round trip between the SB3 block graph and the scratchblocks text format.

#### parseScratchblocks
**parseScratchblocks** parses scratchblocks text back into the internal block model. It accepts the text and an optional `opts` object (`locale` and `tab`). It returns an array of scripts, where each script is an array of `Connectable` instances. Comments written as `// comment` are attached to the following block.

```js
import { parseScratchblocks } from 'parse-sb3-blocks';

const scripts = parseScratchblocks('when @greenFlag clicked\nmove (10) steps', { locale: 'en' });
```

#### toSB3
**toSB3** serializes the internal model (the same shape returned by `parseScratchblocks`) back into an SB3 block dictionary. It returns `{ blocks, comments, scriptStarts }`. Block and variable IDs are regenerated, and `comments` is a map keyed by comment ID (suitable for merging into a target's `comments`).

```js
import { toSB3 } from 'parse-sb3-blocks';

const { blocks, comments, scriptStarts } = toSB3(scripts);
```

### Project conversion (auto extension loading)

These helpers operate on a full SB3 project object (the parsed `project.json`).
They automatically load any JS extensions listed in the project's top-level
`extensions` array (via scratch-sandbox), so no manual extraction step is
needed.

#### toScratchblocksProject

Renders every target's scripts into a single concatenated scratchblocks string.

```js
import { toScratchblocksProject } from 'parse-sb3-blocks';

const text = await toScratchblocksProject(project, { locale: 'en' });
```

#### projectToSnippets

Returns a structured JSON grouped by target (角色). Within each target, blocks
are split into `scripts` (connected stacks starting at a top-level block that
has a `next`, or any hat/event block) and `orphans` (isolated top-level blocks
with no `next` — floating reporters, single detached commands). The result is
plain JSON; pass it to `JSON.stringify` for the final output.

```js
import { projectToSnippets } from 'parse-sb3-blocks';

const { targets } = await projectToSnippets(project, { locale: 'en' });
// {
//   "Stage":   { "isStage": true,  "scripts": ["when @greenFlag clicked\nmove (10) steps"], "orphans": [] },
//   "Sprite1": { "isStage": false, "scripts": ["when X::myext"], "orphans": ["say [hi]::myext", "((1) + (2))"] }
// }
```

Round trip: `SB3 -> toScratchblocks -> parseScratchblocks -> toSB3 -> toScratchblocks` reproduces the original text, and `text -> parseScratchblocks -> toSB3 -> toScratchblocks` is stable. Block-level metadata such as coordinates, shadow flags, and the stage-level variables/lists/broadcasts registries are regenerated and not preserved (this is structural, not byte-level, losslessness).

### Internal Functions and Parsers
It also exports several classes used internally by the parsers. These are not APIs and is subject to changes at any time.

#### Inputtable and Connectable
Connectable is an instance that can be connected to a stack block via next-parent, including:
- Block (stack, hat, cap)
- CBlock
- EBlock (if-else)
- Definition
- ProcedureCall

Inputtable can be used as an argument. Note that `Icon` is not technically an argument, but is Inputtable.
- Stack (for arguments to C/E blocks)
- Menu (includes fields menu and menu block)
- Variable (variable reporters and custom block arguments)
- Icon (greenFlag, turnLeft, turnRight icon)
- BooleanBlock
- ReporterBlock
- Input and its subclasses NumberInput, StringInput, ColorPickerInput, BroadcastMenuInput, EmptyBooleanInput

Both Connectable and Inputtable implement `toScratchblocks` method. It accepts `locale` and `opts`, similar to the exported `toScratchblocks`.

Instances with class name ending with "Block" have these attributes:
- `id` for block ID
- `opcode` for block opcode
- `inputtables` for object of input key to Inputtable

### Block Mapping
`block-enum.js` provides an enum for block types.

`translations.js` is an auto-generated file which includes all translations. `options.js` is also auto-generated, and contains which block needs options (because of conflicting names).

**Only blocks and menu items in all-blocks.js are supported.**

#### all-blocks.js
all-blocks.js default-exports allBlocks, which is an object with opcode as key and the object (see below) as value.

The object has these keys and values:
- noTranslation: If set to `true`, it will be ignored from the translation generator.
- defaultMessage: Message in default language (English).
- type: The block type. Defaults to `BlockEnum.BLOCK`.
- defaultOptions: The block option for the block when using defaultMessage, in case duplicates exist. It can have category key and the category as a value.
- translationKey: Translation key for scratch-l10n. Defaults to the block opcode, upper-cased.
- boolArg: Array of arguments which must be boolean. Used to fill empty arguments with `EmptyBooleanInput`. If omitted, empty array is used.

## Building
Node 16+ is required for building. Type `npm run build`, which generates locale files.

### env
- `mode`: Unless set to `dev`, the result is minified. Add `docs` to update the JS file used in demo.
