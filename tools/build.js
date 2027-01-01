// Checks the translations, puts them in the app and packages it. Needs Node 18 or newer and nothing else.
//
//   node tools/build.js          makes app/js/languages.js and Soffan.wgt
//   node tools/build.js --texts  makes only app/js/languages.js, which the app needs to run from the folder
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.dirname(__dirname);
const BASE = 'en';
const MIN_SHARE = 0.5; // a language with less than this translated is not offered in the app yet
const PLURAL = /^(.+)_(zero|one|two|few|many|other)$/;

/* { player: { play: 'Play' } } becomes { 'player.play': 'Play' }. */
function flatten(tree, prefix = '') {
  const texts = {};
  for (const [name, value] of Object.entries(tree)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(texts, flatten(value, `${prefix}${name}.`));
    else if (typeof value === 'string') texts[prefix + name] = value;
    else throw new Error(`${prefix}${name} is not a text`);
  }
  return texts;
}

const placeholders = (text) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort();
const stem = (key) => (PLURAL.test(key) ? key.match(PLURAL)[1] : key);

/*
 * What is wrong with one translated text, or null. original is the English one. In a plural the count may be
 * there even if English has none: in some languages the singular is also used for 21 and 31.
 */
function problem(text, original, plural) {
  const wanted = placeholders(original);
  const got = placeholders(text);
  const extra = got.filter((name) => !wanted.includes(name) && !(plural && name === 'count'));
  // "One episode" is as good as "{{count}} episode".
  const missing = wanted.filter((name) => name !== 'count' && !got.includes(name));
  if (extra.length) return `has {{${extra.join('}}, {{')}}}, which the English text does not`;
  if (missing.length) return `lacks {{${missing.join('}}, {{')}}}`;
  if (/[{}]/.test(text.replace(/\{\{\w+\}\}/g, ''))) return 'has a stray { or }';
  return null;
}

function nameOf(code) {
  const name = new Intl.DisplayNames([code], { type: 'language', languageDisplay: 'standard' }).of(code);
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}

/* Reads every language: { languages: { code: { name, texts } }, problems: [text], notes: [text] }. */
function readLanguages(folder) {
  const read = (file) => flatten(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')));
  const base = read(BASE + '.json');
  const all = new Set(Object.keys(base).map(stem));
  const result = { languages: {}, problems: [], notes: [] };

  for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) {
    const code = file.slice(0, -5).replace(/_/g, '-');
    const source = file === BASE + '.json' ? base : read(file);
    const texts = {};
    for (const [key, text] of Object.entries(source)) {
      const original = base[key] || (PLURAL.test(key) && base[stem(key) + '_other']);
      if (!original) { result.notes.push(`${file}: ${key} is not used any more`); continue; }
      if (!text) continue; // not translated yet
      const wrong = problem(text, original, PLURAL.test(key));
      if (wrong) result.problems.push(`${file}: ${key} ${wrong}`);
      else texts[key] = text;
    }
    const share = new Set(Object.keys(texts).map(stem)).size / all.size;
    result.notes.push(`${file}: ${Math.floor(share * 100)} % translated${share < MIN_SHARE ? ', too little to be offered in the app' : ''}`);
    if (share >= MIN_SHARE) result.languages[code] = { name: nameOf(code), texts };
  }
  return result;
}

/* The languages as a script. U+2028 and U+2029 would end the line in an old TV's JavaScript. */
function languageScript(languages) {
  const json = JSON.stringify(languages, null, 1).replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
  return `/* Made by tools/build.js from lang/*.json. Changes here are lost. */\n'use strict';\n\nS.LANGUAGES = ${json};\n`;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/* A zip file, which is what a wgt is. files is [[name, data]]. The same files always give the same bytes. */
function zip(files) {
  const DATE = ((2027 - 1980) << 9) | (1 << 5) | 1;
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of files) {
    const title = Buffer.from(name, 'utf8');
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x0800, 2); // the name is UTF-8
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(title.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, title, packed);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, place, title);
    at += 4 + common.length + title.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

function filesIn(folder, prefix = '') {
  return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? filesIn(full, `${prefix}${entry.name}/`) : [[prefix + entry.name, fs.readFileSync(full)]];
  });
}

module.exports = { flatten, problem, readLanguages, languageScript, zip };

if (require.main === module) {
  const { languages, problems, notes } = readLanguages(path.join(root, 'lang'));
  notes.forEach((note) => console.log(note));
  if (problems.length) {
    console.error('\nThese translations have to be corrected first:\n' + problems.join('\n'));
    process.exit(1);
  }
  fs.writeFileSync(path.join(root, 'app', 'js', 'languages.js'), languageScript(languages));
  if (!process.argv.includes('--texts')) {
    const files = filesIn(path.join(root, 'app'));
    fs.writeFileSync(path.join(root, 'Soffan.wgt'), zip(files));
    console.log(`Soffan.wgt: ${files.length} files`);
  }
}
