English | **[中文](README.zh-CN.md)**

# parse-sb3-blocks

[![Build](https://img.shields.io/github/actions/workflow/status/palette-community/parse-sb3-blocks/ci.yml?branch=main)](https://github.com/palette-community/parse-sb3-blocks/actions)
[![License: BSD-3-Clause](https://img.shields.io/badge/license-BSD--3--Clause-blue.svg)](LICENSE)
[![Version](https://img.shields.io/github/v/release/palette-community/parse-sb3-blocks?label=release)](https://github.com/palette-community/parse-sb3-blocks/releases)
[![npm](https://img.shields.io/npm/v/parse-sb3-blocks?color=cb3837&logo=npm)](https://www.npmjs.com/package/parse-sb3-blocks)

**parse-sb3-blocks** parses Scratch 3.0 block formats and converts them to [scratchblocks](https://github.com/scratchblocks/scratchblocks) format.

> **Fork by palette-community developers.** This repository is a maintained fork of apple502j/parse-sb3-blocks. Our fork extends it with a **bidirectional parser**: in addition to the original SB3-JSON → scratchblocks direction, it can parse scratchblocks text back into the SB3 block graph, enabling lossless structural round trips. It is used as the parser for the [palette-community/scratch-toolchain](https://github.com/palette-community/scratch-toolchain).

## Features

- Convert SB3 block graphs to readable scratchblocks text and parse the text back into SB3
- Byte-faithful **sb3f v1** container keeping the untouched JSON of every block
- Automatic loading of extensions listed in a project's `extensions` array
- Per-target error isolation: one broken sprite never blanks the whole project
- Graceful degradation for unknown opcodes, dangling menu references and malformed projects
- Optional `onBlock` callback mapping block ids to rendered text lines, for block-level diffing
- Pure ESM, usable in Node.js and modern browsers

## Installation

```bash
npm install parse-sb3-blocks
# or
pnpm add parse-sb3-blocks
```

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
**toScratchblocks** is a function. It takes three to five arguments:

- scriptStart: The block ID to start parsing from. **This must be a block ID of Connectable** (which includes hat blocks.)
- blocks: serialized SB3 format (project.json format) of blocks.
- locale: Locale to use. `en` should always be available.
- opts: Optional. It can be an object (see below)
- comments: Optional. The target's `comments` map (keyed by comment ID). When provided, block comments are rendered as `// comment` trailing annotations.

The input block graph is read-only: parsing never writes fields back to it.

#### Options
`opts` can have these properties.

- tabs: Tab characters used by C/E blocks for indenting. **Note that while parse-sb3-blocks can use non-space/tab indent, scratchblocks only accepts tab or spaces.** Pass empty string to remove indents. Defaults to four spaces.
- variableStyle: If set to `none` (default), variables will never have `::variables` at the end. If set to `always`, it will always have `::variables`. If set to `as-needed`, it will have `::variables` if block name conflicts.
- onBlock: Optional callback `(id, renderedText, startLine, endLine)` invoked once per rendered block. Line numbers are 1-based within the text returned by this call. It is observation only and never changes the rendered output.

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

### Full-fidelity round trips (sb3f v1)

Ordinary scratchblocks text is a **projection**: it intentionally omits block
ids, shadow flags and their default values, x/y coordinates, mutation details,
field ids (variable/list/broadcast registry entries), comment metadata,
unreachable ("dead") blocks, blocks shared by several parents, and every block
whose opcode is not registered. A round trip through it preserves structure,
not bytes.

For byte-faithful storage this fork adds **sb3f v1**, a small sb-style text
format. It keeps scratchblocks' `@` directive and `//` comment style but carries
the **untouched JSON of every block**. The JSON payload is authoritative — no
block is parsed from the readable projection — so a block can never fail to
round-trip because its opcode is unknown or its syntax is exotic.

#### Syntax added by this fork

These `@` directives are **new**; they are not part of upstream scratchblocks syntax.

| Line | Meaning |
|---|---|
| `// sb3f/1` | format header; must be the first line |
| `@project <json>` | project object with every target's `blocks` emptied to `{}`. All other fields (`comments`, `variables`, `lists`, `broadcasts`, `monitors`, `extensions`, `meta`, ...) are kept verbatim |
| `@target <index>` | subsequent `@block` lines belong to `project.targets[index]` |
| `@block <keyJson> <blockJson>` | one verbatim entry of that target's `blocks` map. `<keyJson>` is the JSON-encoded map key (it may differ from `block.id`); `<blockJson>` is the original block object, key order included |
| `// ...` | ignored human-readable scratchblocks projection |
| blank line | ignored |

Every entry of every `blocks` map is emitted, including shadow blocks, dead
blocks, shared blocks and non-object placeholders. Nothing is deduplicated or
regenerated.

```js
import {
  projectToFullText, fullTextToProject,
  fullTextToScratchblocks, verifyFullText,
} from 'parse-sb3-blocks';

const text = projectToFullText(project);            // sb3f v1 text
const restored = fullTextToProject(text);           // byte-identical project
const report = verifyFullText(project);             // { ok, originalBytes, restoredBytes, path, detail }
const plain = await fullTextToScratchblocks(text);  // downgrade: ordinary scratchblocks
```

`verifyFullText` reports the first diverging JSON path when a mismatch occurs.
The full-fidelity test suite asserts byte identity on every real project
under `public/`, including `main.sb3` (5,367 blocks, 121 dead blocks, 11
extensions) and `联机枪战v1.0.6.sb3` (1,926 blocks, 15 extensions).

### Project conversion (auto extension loading)

These helpers operate on a full SB3 project object (the parsed `project.json`).
They automatically load any JS extensions listed in the project's top-level
`extensions` array (via scratch-sandbox), so no manual extraction step is
needed. Neither helper modifies the project object it receives.

#### toScratchblocksProject

Renders every target's scripts into a single concatenated scratchblocks string.
A target that cannot be rendered is skipped with a warning; other targets still
render normally.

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

## Contributing

See the [organization specification](https://github.com/palette-community/spec)
and follow the Conventional Commits + Git Flow workflow. Keep both language
versions of this README in sync when changing documentation.

## License

[BSD-3-Clause](LICENSE) © 2020 apple502j, 2026 palette-community developers
