import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { ItalianStrings } from '../../source/website/locales/it.js';
import { SpanishStrings } from '../../source/website/locales/es.js';
import { FrenchStrings } from '../../source/website/locales/fr.js';
import { GermanStrings } from '../../source/website/locales/de.js';
import { RussianStrings } from '../../source/website/locales/ru.js';

const locales = {
    it : ItalianStrings,
    es : SpanishStrings,
    fr : FrenchStrings,
    de : GermanStrings,
    ru : RussianStrings
};

// The English texts passed to Loc ('...') and FLoc ('...', ...) with a literal in the source files. Texts passed
// through a variable (e.g. the button lists of the Details panel) can not be found here.
function GetSourceTexts ()
{
    let files = [];
    let Walk = (dir) => {
        for (let entry of fs.readdirSync (dir, { withFileTypes : true })) {
            let fullPath = path.join (dir, entry.name);
            if (entry.isDirectory ()) {
                Walk (fullPath);
            } else if (entry.name.endsWith ('.js')) {
                files.push (fullPath);
            }
        }
    };
    Walk (path.join (path.resolve (), 'source'));
    let texts = new Set ();
    for (let file of files) {
        if (file.includes (path.join ('website', 'locales'))) {
            continue;
        }
        let content = fs.readFileSync (file, 'utf8');
        for (let match of content.matchAll (/\bF?Loc\s?\('((?:[^'\\]|\\.)*)'\s*[,)]/g)) {
            texts.add (match[1].replace (/\\'/g, '\''));
        }
    }
    return texts;
}

function GetPlaceholders (text)
{
    return (text.match (/\{\d+\}/g) || []).sort ().join (',');
}

export default function suite ()
{

describe ('Localization', function () {
    it ('Every language has the same texts', function () {
        let italianKeys = Object.keys (ItalianStrings).sort ();
        for (let code of Object.keys (locales)) {
            assert.deepStrictEqual (Object.keys (locales[code]).sort (), italianKeys, code);
        }
    });

    it ('Translations are not empty and keep the placeholders', function () {
        for (let code of Object.keys (locales)) {
            for (let [key, value] of Object.entries (locales[code])) {
                assert.ok (value.length > 0, code + ': ' + key);
                assert.strictEqual (GetPlaceholders (value), GetPlaceholders (key), code + ': ' + key);
            }
        }
    });

    it ('Every text of the source is translated', function () {
        let missing = [...GetSourceTexts ()].filter ((text) => ItalianStrings[text] === undefined);
        assert.deepStrictEqual (missing, []);
    });
});

}
