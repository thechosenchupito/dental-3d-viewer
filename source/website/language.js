import { SetLanguageCode, SetLocalizedStrings } from '../engine/core/localization.js';
import { CookieGetStringVal, CookieSetStringVal } from './cookiehandler.js';
import { ItalianStrings } from './locales/it.js';
import { SpanishStrings } from './locales/es.js';
import { FrenchStrings } from './locales/fr.js';
import { GermanStrings } from './locales/de.js';
import { RussianStrings } from './locales/ru.js';

// Flags shown next to the language selector, as inline SVG so no image has to be loaded. A native select cannot show
// images in its options, so only the flag of the current language is shown (changing the language reloads the page).
const ukFlag =
    '<svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice">' +
    '<clipPath id="ov_flag_uk_clip"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z"/></clipPath>' +
    '<rect width="60" height="30" fill="#012169"/>' +
    '<path d="M0,0 L60,30 M60,0 L0,30" stroke="#ffffff" stroke-width="6"/>' +
    '<path d="M0,0 L60,30 M60,0 L0,30" clip-path="url(#ov_flag_uk_clip)" stroke="#c8102e" stroke-width="4"/>' +
    '<path d="M30,0 v30 M0,15 h60" stroke="#ffffff" stroke-width="10"/>' +
    '<path d="M30,0 v30 M0,15 h60" stroke="#c8102e" stroke-width="6"/>' +
    '</svg>';

// Flag with vertical (or horizontal) stripes of equal width, in the order given.
function StripedFlag (colors, vertical)
{
    let count = colors.length;
    let stripes = colors.map ((color, index) => {
        if (vertical) {
            return '<rect x="' + index + '" y="0" width="1" height="' + count + '" fill="' + color + '"/>';
        }
        return '<rect x="0" y="' + index + '" width="' + count + '" height="1" fill="' + color + '"/>';
    });
    return '<svg viewBox="0 0 ' + count + ' ' + count + '" preserveAspectRatio="none">' + stripes.join ('') + '</svg>';
}

// Spain: red, yellow twice as wide, red (without the coat of arms, too small to be seen at this size).
const spainFlag = StripedFlag (['#aa151b', '#f1bf00', '#f1bf00', '#aa151b'], false);

// Languages of the interface, each one with its name written in that language and its flag. The texts in the code are
// English (they are the keys of the translations), so English has no translation file.
export const Languages = [
    { code : 'it', name : 'Italiano', strings : ItalianStrings, flag : StripedFlag (['#009246', '#ffffff', '#ce2b37'], true) },
    { code : 'en', name : 'English', strings : null, flag : ukFlag },
    { code : 'es', name : 'Español', strings : SpanishStrings, flag : spainFlag },
    { code : 'fr', name : 'Français', strings : FrenchStrings, flag : StripedFlag (['#0055a4', '#ffffff', '#ef4135'], true) },
    { code : 'de', name : 'Deutsch', strings : GermanStrings, flag : StripedFlag (['#000000', '#dd0000', '#ffce00'], false) },
    { code : 'ru', name : 'Русский', strings : RussianStrings, flag : StripedFlag (['#ffffff', '#0039a6', '#d52b1e'], false) }
];

export const DefaultLanguageCode = 'it';

const languageCookieKey = 'ov_language';

let gLanguageCode = DefaultLanguageCode;

function FindLanguage (code)
{
    return Languages.find ((language) => language.code === code) || null;
}

// Selects the language saved in the cookie (Italian the first time) for every Loc call. It must run before the
// interface is built, because the texts are translated when the elements are created.
export function InitLanguage ()
{
    let code = CookieGetStringVal (languageCookieKey, DefaultLanguageCode);
    if (FindLanguage (code) === null) {
        code = DefaultLanguageCode;
    }
    gLanguageCode = code;

    // Loc reads the translations as { english text : { language code : translation } }
    let localizedStrings = {};
    for (let language of Languages) {
        if (language.strings === null) {
            continue;
        }
        for (let key of Object.keys (language.strings)) {
            if (localizedStrings[key] === undefined) {
                localizedStrings[key] = {};
            }
            localizedStrings[key][language.code] = language.strings[key];
        }
    }
    SetLocalizedStrings (localizedStrings);
    SetLanguageCode (code);
    document.documentElement.setAttribute ('lang', code);
}

export function GetLanguageCode ()
{
    return gLanguageCode;
}

// Saves the language and reloads the page, so the whole interface is built again in the new language.
export function ChangeLanguage (code)
{
    if (FindLanguage (code) === null || code === gLanguageCode) {
        return;
    }
    CookieSetStringVal (languageCookieKey, code);
    window.location.reload ();
}
