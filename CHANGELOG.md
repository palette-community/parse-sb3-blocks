# Changelog
## 0.6.0 (2026-12-10)
- (feat) add optional `opts.onBlock` render callback for mapping block ids to text lines
- (bug) stop mutating the caller's SB3 project when parsing scripts
- (bug) isolate `toScratchblocksProject` rendering errors per target
- (bug) render a visible `...` placeholder for unknown opcodes without dropping their sub-stacks
- (bug) degrade dangling or fieldless menu references instead of throwing
- (chore) update package metadata to palette-community

## 0.5.2 (2022-10-03)
- (bug) fix escaping of double slashes
- (refactor) update dependencies
- (refactor) run prettier

## 0.5.1 (2022-09-28)
- (bug) fix custom block parameter over-escaping
- (bug) remove unnecessary escaping for single colon
- (refactor) update dependencies

## 0.5.0 (2022-09-06)
- (feat) add support for Translate, Text-to-Speech, LEGO Boost, LEGO EV3, Vernier GoDirect, MakeyMakey, micro:bit, and WeDo2 extensions
- (feat) update translations
- (bug) `pen.setColorParam` block no longer crashes
- (bug) escape translated messages
- (refactor) build with node 16
- (refactor) update dependencies

## 0.4.1 (2021-02-01)
- (bug) escape block input

## 0.4.0 (2020-07-09)
- (feat) add support for Music and Video Sensing extensions
- (bug) node-fetch is no longer an dependency

## 0.3.0 (2020-07-08)
- (feat) update translations
- (bug) "else" is now reliably translated

## 0.2.0 (2020-07-08)
- (feat) add support for Pen extension
- (bug) `motion_turnleft` block no longer crashes
- (bug) parser now ignores unknown opcode

## 0.1.1 (2020-07-08)
- Initial release
