// The translations: that the files are right, that every text in the code exists, and the app in English.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const mock = require('./mock');
const build = require('../tools/build');
const { tidy } = require('../tools/tidy');
const ROOT = path.join(__dirname, '..');
const bridge = require('child_process').spawn('node', [path.join(ROOT, 'app', 'service', 'bridge.js')], { env: Object.assign({}, process.env, { SEERR_URL: 'http://localhost:5055', PORT: '5056' }), stdio: 'ignore' });
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'soffan-lang-'));
process.on('exit', () => { bridge.kill(); fs.rmSync(folder, { recursive: true, force: true }); });
const step = (s) => console.log('ok  ' + s);

// Keys put together while the app runs: the start of each, and where the rest comes from.
const DYNAMIC = ['sort.', 'filter.', 'language.', 'reason.', 'list.', 'homeScreen.', 'request.', 'about.news', 'network.', 'desktop.'];

function files() {
  const { problems } = build.readLanguages(path.join(ROOT, 'lang'));
  assert.deepStrictEqual(problems, []);

  const base = build.flatten(JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8')));
  const stems = new Set(Object.keys(base).map((key) => key.replace(/_(one|other)$/, '')));
  Object.keys(base).filter((key) => /_one$/.test(key)).forEach((key) => assert(base[key.replace(/_one$/, '_other')], key + ' has no plural'));
  const js = path.join(ROOT, 'app', 'js');
  const code = fs.readdirSync(js).filter((f) => f.endsWith('.js') && f !== 'languages.js').map((f) => fs.readFileSync(path.join(js, f), 'utf8')).join('\n');

  const used = new Set([...code.matchAll(/'([a-z][A-Za-z]*\.[A-Za-z0-9]+)'/g)].map((m) => m[1]).filter((key) => stems.has(key)));
  for (const call of code.matchAll(/S\.t\(([^;]*?)[,)]/g)) {
    for (const m of call[1].matchAll(/'([a-zA-Z]+\.[A-Za-z0-9]+)'/g)) assert(stems.has(m[1]), `${m[1]} is used but has no text`);
  }
  const unused = [...stems].filter((key) => !used.has(key) && !DYNAMIC.some((start) => key.startsWith(start)));
  assert.deepStrictEqual(unused, [], 'texts that nothing uses');
  assert(!/[åäöÅÄÖ]/.test(code), 'there are Swedish texts left in the code');
  step('the language files are right, and every text in the code exists');
}

function broken() {
  const write = (name, texts) => fs.writeFileSync(path.join(folder, name), JSON.stringify(texts));
  write('en.json', { a: { hi: 'Hi {{name}}', left_one: '{{count}} left', left_other: '{{count}} left', day_one: 'One day', day_other: '{{count}} days' } });
  write('ru.json', { a: { hi: '\u041f\u0440\u0438\u0432\u0435\u0442, {{name}}', day_one: '{{count}} \u0434\u0435\u043d\u044c', day_few: '{{count}} \u0434\u043d\u044f' } });
  write('pl.json', { a: { hi: 'Cześć {{name}}', left_one: 'jeden', left_few: '{{count}} zostały', left_many: '{{count}} zostało', left_other: '{{count}} zostało' } });
  write('pt_BR.json', { a: { hi: 'Oi {{name}}', day_other: '{{count}} dias' } });
  write('de.json', { a: { hi: '', gone: 'weg' } });
  let read = build.readLanguages(folder);
  assert.deepStrictEqual(read.problems, []);
  assert.deepStrictEqual(Object.keys(read.languages), ['en', 'pl', 'pt-BR', 'ru']);
  assert.strictEqual(read.languages.pl.name, 'Polski');
  assert.strictEqual(read.languages.pl.texts['a.left_few'], '{{count}} zostały');
  assert(read.notes.some((n) => n.includes('a.gone')) && read.notes.some((n) => n.startsWith('de.json: 0 %')), read.notes.join());

  write('fr.json', { a: { hi: 'Salut {{nom}}', left_one: '{{count} reste', left_other: '{{count}} restent' } });
  write('es.json', { a: { hi: 'Hola' } });
  read = build.readLanguages(folder);
  assert.strictEqual(read.problems.length, 3, read.problems.join('\n'));
  assert(build.languageScript({ en: { texts: { a: 'x\u2028y' } } }).includes('x\\u2028y'));
  step('wrong placeholders are found, and a language that is hardly started is left out');
}

// What Crowdin sends: every language, with empty texts where nothing is translated.
function fromCrowdin() {
  const lang = path.join(folder, 'crowdin');
  fs.cpSync(path.join(ROOT, 'lang'), lang, { recursive: true });
  const read = (name) => fs.readFileSync(path.join(lang, name), 'utf8');
  const swedish = read('sv.json');
  const write = (name, change) => {
    const texts = JSON.parse(read('en.json'), (key, value) => (typeof value === 'string' ? '' : value));
    change(texts);
    fs.writeFileSync(path.join(lang, name), JSON.stringify(texts));
  };
  write('fi.json', () => {});
  write('pl.json', (texts) => {
    Object.assign(texts.details, { episodes_many: '{{count}} odcinków', episodes_few: '{{count}} odcinki', episodes_one: '{{count}} odcinek' });
    Object.assign(texts.common, { gone: 'nie ma', back: 'Wstecz', episodeCode: 'S{{sezon}}' });
  });
  const { shares, problems } = tidy(lang);
  assert.strictEqual(read('sv.json'), swedish, 'a tidy file must stay as it is');
  assert(!fs.existsSync(path.join(lang, 'fi.json')), 'a language nobody has started is left out');
  const polish = { common: { back: 'Wstecz' }, details: { episodes_one: '{{count}} odcinek', episodes_few: '{{count}} odcinki', episodes_many: '{{count}} odcinków' } };
  assert.strictEqual(read('pl.json'), JSON.stringify(polish, null, 2) + '\n');
  assert.deepStrictEqual(shares.map((share) => share[0]), ['pl.json', 'sv.json']);
  assert.deepStrictEqual(problems, ['pl.json: common.episodeCode has {{sezon}}, which the English text does not']);
  assert.deepStrictEqual(build.readLanguages(lang).problems, []);
  step('what comes from Crowdin is tidied, and a faulty text does not stop the rest');
}

(async () => {
  files();
  broken();
  fromCrowdin();

  const browser = await chromium.launch({ args: ['--disable-web-security', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (locale) => {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale, userAgent: mock.TV })).newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.route('https://image.tmdb.org/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b5d6e"/></svg>' }));
    return page;
  };
  const APP = require('url').pathToFileURL(path.join(ROOT, 'app', 'index.html')).href;

  // The sign-in, in a language that is not there.
  let page = await open('xx-XX');
  await page.goto(APP); await page.waitForTimeout(1500);
  assert((await page.textContent('#screens')).includes('Sign in with Quick Connect'));
  const closest = await page.evaluate(() => {
    const tag = (t) => { Object.defineProperty(navigator, 'language', { value: t, configurable: true }); S.i18n.choose(''); return S.i18n.code(); };
    return ['sv', 'sv-FI', 'SV_se', 'en-US', 'xx-YY', ''].map(tag);
  });
  assert.deepStrictEqual(closest, ['sv', 'sv', 'sv', 'en', 'en', 'en']);
  await page.context().close();
  step('the language closest to that of the TV is used, otherwise English');

  page = await open('en-GB');
  await page.addInitScript(() => {
    localStorage.setItem('soffan.jellyfin', JSON.stringify({ url: 'http://localhost:8096', token: 'tok', userId: 'u1', userName: 'Tester' }));
    localStorage.setItem('soffan.seerr', JSON.stringify({ url: 'http://localhost:5056', userId: 7, name: 't', token: 'abc' }));
  });
  const wait = (ms) => page.waitForTimeout(ms || 400);
  const shot = (name) => page.screenshot({ path: path.join(__dirname, 'shots', name + '.png') });
  const press = async (text) => {
    await page.evaluate((t) => S.nav.focus([...document.querySelectorAll('.focusable')].find((n) => n.offsetWidth > 0 && n.textContent.includes(t))), text);
    await page.keyboard.press('Enter'); await wait(600);
  };
  const back = async () => { await page.keyboard.press('Escape'); await wait(300); };
  const swedish = build.flatten(JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'sv.json'), 'utf8')));
  const english = new Set(Object.values(build.flatten(JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8')))));
  const words = Object.values(swedish).filter((text) => !english.has(text) && !text.includes('{{'));
  // Looks for Swedish and for keys without a text, and that nothing is wider than its place.
  const check = async (name) => {
    await shot('50-' + name);
    const texts = await page.$$eval('#screens *, #toast', (n) => n.filter((x) => !x.children.length && x.offsetWidth > 0).map((x) => x.textContent.replace(/^[▶+✓●○☐☑] /, '').trim()));
    assert.deepStrictEqual(texts.filter((t) => words.includes(t)), [], name);
    assert.deepStrictEqual(texts.filter((t) => /^[a-z]+[A-Za-z]*\.[a-z][A-Za-z]+$/.test(t) || t.includes('{{')), [], name);
    assert.deepStrictEqual(await page.$$eval('.button', (n) => n.filter((x) => x.offsetWidth > 0 && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent)), [], name + ' has a button that is too small');
  };

  await page.goto(APP); await wait(1800);
  await check('home');
  const home = await page.textContent('#screens');
  for (const text of ['Continue watching', '1 h 40 min left', 'Recently added in', 'Trending now', 'Settings']) assert(home.includes(text), text);
  await press('Discover'); await check('discover');
  await press('Popular movies'.slice(0, 7)).catch(() => {}); await back(); await wait();
  while (await page.evaluate(() => S.app.depth()) > 1) await back();
  await press('My requests'); await check('requests'); await back();
  await page.evaluate(() => S.screens.media('tv', 500)); await wait(900); await check('request-series'); await back();
  await page.evaluate(() => S.screens.media('movie', 900)); await wait(900); await check('film-in-seerr'); await back();
  await page.evaluate(() => S.screens.media('movie', 901)); await wait(900); await check('where'); await back();
  await page.evaluate(() => S.screens.item('m0')); await wait(900); await check('movie');
  assert(/Ends at \d\d:\d\d/.test(await page.textContent('.meta')));
  await back();
  await page.evaluate(() => S.screens.item('s1')); await wait(900); await check('series'); await back();
  await press('Filmer'); await check('library'); await press('Sorting:'); await check('sorting'); await back(); await back();
  await page.evaluate(() => S.jf.item('e1').then((e) => S.player.open(e, 0))); await wait(900);
  await page.keyboard.press('ArrowDown'); await wait(); await check('player');
  assert((await page.textContent('.osd-title')).includes('S1:E1'));
  await press('Information'); await check('information');
  while (await page.evaluate(() => S.app.depth()) > 1) await back();
  await press('Settings'); await check('settings');
  await press('Arrange the home page'); await check('arrange'); await back();
  await press('Background: '); await check('background');
  await press('Blended colors'); await check('background-colors');
  await press('Your own picture'); await check('background-own');
  await press('Pictures from your library'); await back();
  await page.evaluate(() => S.game.open()); await wait(); await check('game'); await back();
  await press('About Soffan'); await wait(500); await check('about');
  assert((await page.textContent('.about')).includes('not endorsed or certified by TMDB'));
  assert(await page.evaluate(() => { const b = document.querySelector('.about .body'); return b.scrollHeight <= b.clientHeight; }), 'everything should fit');
  await back();
  assert(mock.log.filter((l) => l.server === 'seerr' && /language=/.test(l.query)).every((l) => /language=en\b/.test(l.query)));
  step('everything is in English when the TV is');

  await press('Language: English'); await shot('51-languages');
  const options = await page.$$eval('.option', (n) => n.map((x) => x.textContent));
  assert.strictEqual(options[0], '● Automatic (English)');
  assert(options.includes('○ Svenska'), options.join());
  await press('Svenska'); await wait(600);
  const settings = await page.textContent('.screen:not(.hidden)');
  assert(settings.includes('Inställningar') && settings.includes('Språk: Svenska'), settings);
  await back(); await wait(600);
  assert((await page.textContent('#screens')).includes('Fortsätt titta'));
  await page.reload(); await wait(1800);
  assert((await page.textContent('#screens')).includes('Fortsätt titta'));
  await press('Inställningar'); await press('Språk: Svenska'); await press('Automatiskt'); await wait(600);
  assert((await page.textContent('.screen:not(.hidden)')).includes('Language: English'));
  assert.deepStrictEqual(page.errors, []);
  step('another language can be chosen, and is remembered');

  console.log('ALL PASSED');
  bridge.kill(); await browser.close(); mock.close();
})().catch((e) => { console.error('FAIL', e.stack.split('\n').slice(0, 12).join('\n')); process.exit(1); });
