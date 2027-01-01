// Tidies lang/*.json after a download from Crowdin: the same order as en.json, no empty texts, and nothing that
// would stop the build. What was left out is told, as the text of the pull request.
//
//   node tools/tidy.js
'use strict';
const fs = require('fs');
const path = require('path');
const { flatten, problem } = require('./build');

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];

/* Changes the files in folder. Returns { shares: [[file, percent]], problems: [text] }. */
function tidy(folder) {
  const read = (file) => flatten(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')));
  const base = read('en.json');
  const plural = (key) => FORMS.map((form) => '_' + form).find((end) => key.endsWith(end) && base[key.slice(0, -end.length) + '_other']);
  const names = [...new Set(Object.keys(base).map((key) => (plural(key) ? key.slice(0, -plural(key).length) : key)))];
  const result = { shares: [], problems: [] };

  for (const file of fs.readdirSync(folder).filter((f) => f.endsWith('.json') && f !== 'en.json').sort()) {
    const texts = read(file);
    const tree = {};
    let done = 0;
    for (const name of names) {
      const many = base[name + '_other'];
      const good = (base[name] ? [name] : FORMS.map((form) => `${name}_${form}`)).filter((key) => {
        if (!texts[key]) return false;
        const wrong = problem(texts[key], base[key] || many, !base[name]);
        if (wrong) result.problems.push(`${file}: ${key} ${wrong}`);
        return !wrong;
      });
      if (good.length) done++;
      for (const key of good) {
        const steps = key.split('.');
        const last = steps.pop();
        steps.reduce((place, step) => place[step] || (place[step] = {}), tree)[last] = texts[key];
      }
    }
    if (done) fs.writeFileSync(path.join(folder, file), JSON.stringify(tree, null, 2) + '\n');
    else fs.unlinkSync(path.join(folder, file));
    if (done) result.shares.push([file, Math.floor((done / names.length) * 100)]);
  }
  return result;
}

module.exports = { tidy };

if (require.main === module) {
  const { shares, problems } = tidy(path.join(path.dirname(__dirname), 'lang'));
  console.log('The latest translations from Crowdin.\n');
  shares.forEach(([file, percent]) => console.log(`- \`${file}\`: ${percent} %`));
  if (problems.length) console.log('\nLeft out, because something is wrong:\n\n```\n' + problems.join('\n') + '\n```');
}
