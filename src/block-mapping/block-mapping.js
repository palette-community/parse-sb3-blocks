import { default as allBlocks, allMenus } from './all-blocks.js';
import translations from './translations.js';
import localeOptions from './options.js';
import { specialMessageMap } from './special-messages.js';
import Sanitizer from '../sanitizer.js';

const _translationKeyToOpcode = {};
Object.keys(allBlocks).forEach(opcode => {
    const entry = allBlocks[opcode];
    if (entry.noTranslation) return;
    const translationKey = entry.translationKey || opcode.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(_translationKeyToOpcode, translationKey)) return;
    _translationKeyToOpcode[translationKey] = opcode;
});

const getOpcodeFromTranslationKey = translationKey => _translationKeyToOpcode[translationKey];

const getTranslationKeyFromValue = (locale, value) => {
    const localeTranslation = translations[locale];
    let candidates = [];
    if (localeTranslation) {
        candidates = Object.keys(localeTranslation).filter(key => localeTranslation[key] === value);
    } else {
        candidates = Object.values(allBlocks).filter(item => item.defaultMessage === value);
    }
    return candidates.length ? candidates[0] : null;
};

const getMessageForLocale = (locale, opcode) => {
    const translationKey = allBlocks[opcode].translationKey || opcode.toUpperCase();
    if (translations[locale] && translations[locale][translationKey]) {
        return Sanitizer.labelSanitize(translations[locale][translationKey]);
    }
    return Sanitizer.labelSanitize(allBlocks[opcode].defaultMessage);
};

const getOptsForLocale = (locale, opcode) => {
    const translationKey = allBlocks[opcode].translationKey || opcode.toUpperCase();
    if (translations[locale] && translations[locale][translationKey]) {
        if (localeOptions[locale] && localeOptions[locale][translationKey]) {
            return {
                category: localeOptions[locale][translationKey],
            };
        }
        return {};
    }
    return allBlocks[opcode].defaultOptions || {};
};

const getSpecialMessage = (locale, key) => {
    if (Object.prototype.hasOwnProperty.call(specialMessageMap, key))
        return getMessageForLocale(locale, specialMessageMap[key]);
};

const isSpecialMenuValue = (opcode, value) =>
    Object.prototype.hasOwnProperty.call(allMenus[opcode] || {}, value);

const getMenuItemForLocale = (locale, opcode, value) => {
    const translationKey = allMenus[opcode][value].translationKey;
    if (translations[locale] && translations[locale][translationKey]) {
        return Sanitizer.sanitize(translations[locale][translationKey]);
    }
    return Sanitizer.sanitize(allMenus[opcode][value].defaultMessage);
};

// Reverse of getMenuItemForLocale: find the canonical menu VALUE whose
// label (rendered in `locale`) equals `label`. Used by the text->sb3
// direction so a localized label like "全部" is stored as the value "all".
// Returns null for dynamic menus (runtime item lists are not in allMenus).
const _labelToValueCache = {};
const getMenuValueForLabel = (locale, opcode, label) => {
    const menu = allMenus[opcode];
    if (!menu || !label) return null;
    if (!_labelToValueCache[locale]) _labelToValueCache[locale] = {};
    let index = _labelToValueCache[locale][opcode];
    if (!index) {
        index = {};
        for (const value of Object.keys(menu)) {
            index[getMenuItemForLocale(locale, opcode, value)] = value;
        }
        _labelToValueCache[locale][opcode] = index;
    }
    if (Object.prototype.hasOwnProperty.call(index, label)) return index[label];
    // Parsed text is unescaped; also try the sanitized rendering for labels
    // containing scratchblocks-special characters.
    const sanitized = Sanitizer.sanitize(label);
    return Object.prototype.hasOwnProperty.call(index, sanitized) ? index[sanitized] : null;
};

export {
    getMessageForLocale,
    getOptsForLocale,
    getSpecialMessage,
    isSpecialMenuValue,
    getMenuItemForLocale,
    getMenuValueForLabel,
    getOpcodeFromTranslationKey,
    getTranslationKeyFromValue,
};
