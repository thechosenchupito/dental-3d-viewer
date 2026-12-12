import { SetLanguageCode, SetLocalizedStrings } from '../engine/core/localization.js';
import { CookieGetStringVal, CookieSetStringVal } from './cookiehandler.js';
import { ItalianStrings } from './locales/it.js';
import { SpanishStrings } from './locales/es.js';
import { FrenchStrings } from './locales/fr.js';
import { GermanStrings } from './locales/de.js';
import { RussianStrings } from './locales/ru.js';

// Languages of the interface, each one with its name written in that language. The texts in the code are English
// (they are the keys of the translations), so English has no translation file.
export const Languages = [
    { code : 'it', name : 'Italiano', strings : ItalianStrings },
    { code : 'en', name : 'English', strings : null },
    { code : 'es', name : 'Español', strings : SpanishStrings },
    { code : 'fr', name : 'Français', strings : FrenchStrings },
    { code : 'de', name : 'Deutsch', strings : GermanStrings },
    { code : 'ru', name : 'Русский', strings : RussianStrings }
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
