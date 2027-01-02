// Minimal fake Jellyfin (8096) and Seerr (5055) for exercising the app.
const http = require('http');
const fs = require('fs');
const path = require('path');
const VIDEO = fs.readFileSync(path.join(__dirname, 'clip.webm'));
const log = [];
let requests = [];

const svg = (label, hue) => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="hsl(${hue},45%,32%)"/><circle cx="150" cy="170" r="70" fill="hsl(${(hue + 60) % 360},60%,55%)"/><text x="150" y="340" font-size="30" fill="#fff" text-anchor="middle" font-family="Arial">${label}</text></svg>`;

const names = ['Nordljuset', 'Sista färjan', 'Vinterhamn', 'Glasberget', 'Tysta skogen', 'Röda cykeln', 'Ön', 'Kartritaren', 'Midsommarnatt', 'Fyren'];
const movies = names.map((n, i) => ({ Id: 'm' + i, Name: n, Type: 'Movie', ProductionYear: 2010 + i, ImageTags: { Primary: 't' }, BackdropImageTags: ['b'], ProviderIds: { Tmdb: String(100 + i) }, Overview: 'En påhittad film för test. '.repeat(4), RunTimeTicks: 60000000000 + i * 3000000000, CommunityRating: 7.2, Genres: i % 2 ? ['Drama'] : ['Drama', 'Äventyr'], UserData: i === 0 ? { PlaybackPositionTicks: 30000000, PlayedPercentage: 30 } : {}, RemoteTrailers: i === 1 ? [{ Url: 'https://example.com/film' }, { Url: 'https://www.youtube.com/watch?v=jellyfin001' }] : [] }));
const series = { Id: 's1', Name: 'Stationen', Type: 'Series', ProductionYear: 2021, ImageTags: { Primary: 't' }, BackdropImageTags: ['b'], ProviderIds: { Tmdb: '500' }, Overview: 'En påhittad serie.', UserData: {} };
// What has been watched, updated when playback stops.
const seen = {};
let started = ['m0'];
const options = { episodes: 3, arrived: [], seerrQuickConnect: true, sameJellyfin: true }; // changed by the tests
let approved = false; // the Quick Connect code that Seerr asked for
const ticks = (seconds) => seconds * 10000000;
// Episode 1 has parts marked by a plugin, episode 2 has chapters and episode 3 has nothing usable.
const segments = { e1: [['Recap', 0, 10], ['Intro', 12, 30], ['Outro', 70, 88], ['Commercial', 40, 50]].map((s) => ({ Type: s[0], StartTicks: ticks(s[1]), EndTicks: ticks(s[2]) })), e2: [] };
const chapters = { 2: [['Chapter 1', 0], ['Intro', 20], ['Chapter 2', 40]], 3: [['Introduction', 0], ['Credits', 10], ['Chapter 1', 20]] };
const episode = (i) => ({ Id: 'e' + i, Name: 'Avsnitt ' + i, Type: 'Episode', SeriesId: 's1', SeasonId: 'se1', SeriesName: 'Stationen', SeriesPrimaryImageTag: 't', ParentIndexNumber: 1, IndexNumber: i, ImageTags: { Primary: 't' }, Overview: 'Något händer.', UserData: seen['e' + i] || {}, RunTimeTicks: ticks(90), Chapters: (chapters[i] || []).map((c) => ({ Name: c[0], StartPositionTicks: ticks(c[1]) })) });
const allEpisodes = () => Array.from({ length: options.episodes }, (_, i) => episode(i + 1));
// As in Jellyfin, a series counts whole episodes only.
const seriesNow = () => {
  const left = allEpisodes().filter((e) => !e.UserData.Played).length;
  return Object.assign({}, series, { RecursiveItemCount: options.episodes, UserData: { UnplayedItemCount: left, PlayedPercentage: 100 - left / options.episodes * 100, Played: !left } });
};
// What is only in the answer about one title.
const more = {
  m0: { Taglines: ['När mörkret ljusnar.'], OriginalTitle: 'Aurora', OfficialRating: '11', CriticRating: 93, PremiereDate: '2010-02-12T00:00:00.0000000Z', ProductionLocations: ['Sweden'], Studios: [{ Name: 'Bolaget', Id: 'b1' }],
    People: [{ Name: 'Ada Påhittad', Type: 'Actor', Role: 'Kapten' }, { Name: 'Bo Påhittad', Type: 'Actor' }, { Name: 'Ida Skrivare', Type: 'Writer' }, { Name: 'Rut Regissör', Type: 'Director' }] },
  s1: { Taglines: ['Sista tåget har gått.'], Status: 'Ended', EndDate: '2023-05-01T00:00:00.0000000Z', CommunityRating: 8.1, OfficialRating: '15', Studios: [{ Name: 'Kanal Ett' }], People: [{ Name: 'Cia Påhittad', Type: 'Actor' }] },
  e1: { CommunityRating: 7.7, PremiereDate: '2021-01-08T00:00:00.0000000Z', People: [{ Name: 'Dan Påhittad', Type: 'GuestStar' }, { Name: 'Ulla Upphov', Type: 'Director' }] }
};
const favorites = new Set();
const plainById = (id) => (id === 's1' ? seriesNow() : id[0] === 'e' ? episode(+id.slice(1)) : movies[+id.slice(1)]);
const byId = (id) => { const item = plainById(id); return favorites.has(id) ? Object.assign({}, item, { UserData: Object.assign({}, item.UserData, { IsFavorite: true }) }) : item; };
function mark(id, state) {
  if (id[0] === 'e') seen[id] = state; else movies[+id.slice(1)].UserData = state;
  started = started.filter((x) => x !== id);
}
/* The filters and sorting of /Items that the app uses. */
function select(items, q) {
  const is = (name, test) => { if (q.get(name)) items = items.filter((i) => test(i) === (q.get(name) === 'true')); };
  is('isPlayed', (i) => !!i.UserData.Played);
  is('isFavorite', (i) => favorites.has(i.Id));
  if (q.get('filters') === 'IsResumable') items = items.filter((i) => i.UserData.PlaybackPositionTicks);
  if (q.get('genreIds')) items = items.filter((i) => i.Genres && i.Genres.includes(q.get('genreIds') === 'g1' ? 'Drama' : 'Äventyr'));
  if (q.get('sortBy') === 'Runtime') items = items.slice().sort((a, b) => (a.RunTimeTicks - b.RunTimeTicks) * (q.get('sortOrder') === 'Descending' ? -1 : 1));
  return items;
}
function stopped(data) {
  const item = byId(data.ItemId);
  const share = data.PositionTicks / item.RunTimeTicks * 100;
  const state = share > 90 ? { Played: true, PlaybackPositionTicks: 0 } : { PlaybackPositionTicks: data.PositionTicks, PlayedPercentage: share };
  if (item.Type === 'Episode') seen[item.Id] = state; else item.UserData = state;
  started = started.filter((id) => id !== item.Id);
  if (share <= 90) started.unshift(item.Id);
}
const source = {
  Id: 'src', SupportsDirectPlay: true, DefaultAudioStreamIndex: 1, DefaultSubtitleStreamIndex: 3, Container: 'mkv', Size: 24600000000, Bitrate: 24800000,
  MediaStreams: [
    { Type: 'Video', Index: 0, Codec: 'hevc', Profile: 'Main 10', Width: 3840, Height: 1600, RealFrameRate: 23.976, BitDepth: 10, VideoRangeType: 'HDR10', BitRate: 23500000 },
    { Type: 'Audio', Index: 1, DisplayTitle: 'Engelska - AAC', SampleRate: 48000, BitRate: 192000 },
    { Type: 'Audio', Index: 2, DisplayTitle: 'Svenska - AC3' },
    { Type: 'Subtitle', Index: 3, DisplayTitle: 'Svenska - SRT', IsTextSubtitleStream: true },
    { Type: 'Subtitle', Index: 4, DisplayTitle: 'Engelska - PGS', IsTextSubtitleStream: false }
  ]
};

const tmdbMovie = (id, title, extra) => Object.assign({ id, mediaType: 'movie', title, releaseDate: '2025-03-01', posterPath: '/p' + id + '.jpg', backdropPath: '/b.jpg', overview: 'Påhittad titel från Seerr.', voteAverage: 6.8 }, extra);
const video = (key, type, site) => ({ key, type, site: site || 'YouTube', name: type });
// Genre 28 has three pages, with one title repeated on the second page and a last page of its own.
const genrePage = (n) => ({ page: n, totalPages: 3, results: Array.from({ length: n === 3 ? 5 : 20 }, (_, i) => tmdbMovie(2000 + (n === 2 && i === 0 ? 19 : (n - 1) * 20 + i), 'Action ' + ((n - 1) * 20 + i), n === 1 && i === 5 ? { mediaInfo: { status: 5 } } : {})) });
const service = (name, id) => ({ id: id || 1, name, logoPath: '/logo.png', displayPriority: 1 });
const SHOPS = ['Butik A', 'Butik B', 'Butik C', 'Butik D', 'Butik E', 'Butik F', 'Butik G'].map((name) => service(name));
const seerrMovies = [tmdbMovie(900, 'Kometen', { watchProviders: [{ iso_3166_1: 'US', flatrate: [service('Stars')], buy: [] }, { iso_3166_1: 'SE', link: 'https://example.com', flatrate: [service('Strömmen'), service('Kanalen med ett riktigt långt namn')], buy: SHOPS }],
  runtime: 123, tagline: 'Den kommer närmare.', genres: [{ name: 'Drama' }, { name: 'Rymd' }], originalTitle: 'The Comet', budget: 12000000, revenue: 7,
  credits: { cast: ['Ada', 'Bo', 'Cia', 'Dan', 'Eva', 'Finn', 'Gun'].map((name) => ({ name: name + ' Påhittad', character: 'Någon' })), crew: [{ job: 'Writer', name: 'Ida Skrivare' }, { job: 'Director', name: 'Rut Regissör' }] },
  productionCompanies: [{ name: 'Bolaget' }], productionCountries: [{ iso_3166_1: 'SE', name: 'Sweden' }, { iso_3166_1: 'DK', name: 'Denmark' }], collection: { name: 'Himlen-samlingen' },
  releases: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 3, certification: 'PG-13', release_date: '2025-02-01T00:00:00.000Z' }] }, { iso_3166_1: 'SE', release_dates: [{ type: 1, certification: '', release_date: '2025-01-01T00:00:00.000Z' }, { type: 3, certification: '11', release_date: '2025-04-05T00:00:00.000Z' }] }] },
  relatedVideos: [video('vimeo123', 'Trailer', 'Vimeo'), video('teaser00001', 'Teaser'), video('blocked0001', 'Trailer')] }), tmdbMovie(901, 'Saltvind', { watchProviders: [{ iso_3166_1: 'US', flatrate: [service('Stars')], buy: [] }] }), tmdbMovie(100, 'Nordljuset', { mediaInfo: { status: 5, jellyfinMediaId: 'm0' } }), tmdbMovie(902, 'Lyktan', { mediaInfo: { status: 3 } })];
// What is not known is 0, empty or null, not left out.
const notOutYet = tmdbMovie(950, 'Inte klar', { releaseDate: '2027-12-17', backdropPath: null, overview: '', voteAverage: 0, voteCount: 0, runtime: 0, budget: 0, revenue: 0, tagline: '', homepage: '',
  originalTitle: 'Inte klar', genres: [], credits: { cast: [], crew: [] }, productionCompanies: [], productionCountries: [], releases: { results: [] }, collection: null, keywords: [], relatedVideos: [], watchProviders: [] });
const seriesNotOutYet = { id: 951, mediaType: 'tv', name: 'Serien som dröjer', firstAirDate: '', overview: '', voteAverage: 0, seasons: [], genres: [], createdBy: [], networks: [], relatedVideos: [], watchProviders: [],
  nextEpisodeToAir: null, credits: { cast: [], crew: [] }, contentRatings: { results: [] }, episodeRunTime: [], inProduction: true };
const seerrTv = { id: 500, mediaType: 'tv', name: 'Stationen', firstAirDate: '2021-01-01', posterPath: '/s.jpg', overview: 'En påhittad serie.', relatedVideos: [video('stationen01', 'Trailer')],
  watchProviders: [{ iso_3166_1: 'SE', flatrate: [service('Strömmen')], buy: [] }],
  createdBy: [{ name: 'Ulla Upphov' }], networks: [{ name: 'Kanal Ett' }], inProduction: false, lastAirDate: '2023-05-01', originalName: 'Stationen',
  nextEpisodeToAir: { seasonNumber: 4, episodeNumber: 1, airDate: '2027-02-03' }, contentRatings: { results: [{ iso_3166_1: 'SE', rating: '15' }] },
  seasons: [{ seasonNumber: 0, episodeCount: 1 }, { seasonNumber: 1, episodeCount: 3 }, { seasonNumber: 2, episodeCount: 8 }, { seasonNumber: 3, episodeCount: 8 }],
  mediaInfo: { status: 4, jellyfinMediaId: 's1', seasons: [{ seasonNumber: 1, status: 5 }], requests: [] } };

function body(req) {
  return new Promise((resolve) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => resolve(d ? JSON.parse(d) : null)); });
}
function send(res, status, data, headers) {
  const isString = typeof data === 'string';
  res.writeHead(status, Object.assign({ 'Content-Type': isString ? 'text/plain' : 'application/json' }, headers));
  res.end(data === undefined ? '' : isString ? data : JSON.stringify(data));
}

const jellyfin = http.createServer(async (req, res) => {
  // Jellyfin lets any page ask, as long as it has the key. Seerr does not.
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE' });
    return res.end();
  }
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const data = await body(req);
  log.push({ server: 'jf', method: req.method, path: p, query: url.search, data, auth: req.headers.authorization });
  let m;
  if (p.includes('/Images/')) return res.writeHead(200, { 'Content-Type': 'image/svg+xml' }), res.end(svg('', (p.charCodeAt(8) * 47 + p.charCodeAt(7)) % 360));
  if (p.endsWith('/stream')) {
    if (url.searchParams.get('ApiKey') !== 'tok') return send(res, 401);
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const from = range ? +range[1] : 0;
    const to = range && range[2] ? +range[2] : VIDEO.length - 1;
    res.writeHead(range ? 206 : 200, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, 'Content-Range': `bytes ${from}-${to}/${VIDEO.length}` });
    return res.end(VIDEO.subarray(from, to + 1));
  }
  if (p === '/Users/AuthenticateByName') return data.Pw === 'hemligt' ? send(res, 200, { AccessToken: 'tok', User: { Id: 'u1', Name: data.Username } }) : send(res, 401, '');
  if (p === '/System/Info/Public') return send(res, 200, { ServerName: 'mediaburken', ProductName: 'Jellyfin Server', Version: '12.4.0' });
  if (p === '/QuickConnect/Initiate') return send(res, 200, { Code: '123456', Secret: 'sek' });
  if (p === '/QuickConnect/Connect') return send(res, 200, { Authenticated: true });
  if (p === '/Users/AuthenticateWithQuickConnect') return send(res, 200, { AccessToken: 'tok', User: { Id: 'u1', Name: 'testare' } });
  if (!/Token="tok"/.test(req.headers.authorization || '')) return send(res, 401, '');
  if (p === '/QuickConnect/Authorize' && req.method === 'POST') {
    if (!options.sameJellyfin || url.searchParams.get('code') !== '654321') return send(res, 404, '');
    approved = true;
    return send(res, 200, true);
  }
  if (p === '/UserViews') return send(res, 200, { Items: [{ Id: 'lm', Name: 'Filmer', CollectionType: 'movies' }, { Id: 'ls', Name: 'Serier', CollectionType: 'tvshows' }] });
  if (p === '/UserItems/Resume') return send(res, 200, { Items: started.map(byId) });
  if (p === '/Shows/NextUp') return send(res, 200, { Items: allEpisodes().slice(1).filter((e) => !e.UserData.Played).slice(0, 1) });
  if (p === '/Items/Latest') return send(res, 200, url.searchParams.get('parentId') === 'lm' ? movies : [seriesNow()]);
  if (p === '/Items' && url.searchParams.get('ids')) return send(res, 200, { Items: url.searchParams.get('ids').split(',').map(byId) });
  if (p === '/Items') {
    const q = url.searchParams;
    const term = q.get('searchTerm');
    const types = (q.get('includeItemTypes') || '').split(',');
    const films = movies.map((m) => byId(m.Id));
    const all = select(term ? films.concat(seriesNow()).filter((i) => i.Name.toLowerCase().includes(term.toLowerCase())) : types.includes('Episode') ? films.concat(allEpisodes()) : q.get('isFavorite') ? films.concat(byId('s1')) : films, q);
    return send(res, 200, { Items: all.slice(+q.get('startIndex') || 0).slice(0, +q.get('limit') || 1000), TotalRecordCount: all.length });
  }
  if (p === '/Genres') return send(res, 200, { Items: [{ Id: 'g1', Name: 'Drama' }, { Id: 'g2', Name: 'Äventyr' }] });
  if (p === '/Items/Counts') return send(res, 200, { MovieCount: movies.length, SeriesCount: 1, EpisodeCount: options.episodes });
  if ((m = p.match(/^\/UserFavoriteItems\/(\w+)$/))) { if (req.method === 'POST') favorites.add(m[1]); else favorites.delete(m[1]); return send(res, 200, {}); }
  if ((m = p.match(/^\/UserPlayedItems\/(\w+)$/))) { mark(m[1], req.method === 'POST' ? { Played: true, PlaybackPositionTicks: 0 } : {}); return send(res, 200, {}); }
  if ((m = p.match(/^\/Items\/(\w+)\/PlaybackInfo$/))) {
    const src = data.EnableDirectPlay ? source : Object.assign({}, source, { SupportsDirectPlay: false, TranscodingUrl: '/Videos/' + m[1] + '/stream?ApiKey=tok&transcode=1&TranscodeReasons=AudioCodecNotSupported,SubtitleCodecNotSupported' });
    return send(res, 200, { MediaSources: [src], PlaySessionId: 'ps1' });
  }
  if ((m = p.match(/^\/Items\/(\w+)\/Similar$/))) return send(res, 200, { Items: movies.slice(5, 9) });
  if ((m = p.match(/^\/Items\/(\w+)$/))) return send(res, 200, Object.assign({}, byId(m[1]), more[m[1]]));
  if ((m = p.match(/^\/MediaSegments\/(\w+)$/))) return segments[m[1]] ? send(res, 200, { Items: segments[m[1]] }) : send(res, 404, '');
  if (p === '/Shows/s1/Seasons') return send(res, 200, { Items: [{ Id: 'se1', Name: 'Säsong 1', IndexNumber: 1, UserData: { UnplayedItemCount: 3 } }] });
  if (p === '/Shows/s1/Episodes') {
    const start = url.searchParams.get('startItemId');
    const list = allEpisodes();
    return send(res, 200, { Items: start ? list.slice(list.findIndex((e) => e.Id === start)).slice(0, 2) : list });
  }
  if (p.endsWith('/Stream.vtt')) return send(res, 200, 'WEBVTT\n\n00:00:00.000 --> 00:10:00.000\n<i>Det här är en svensk undertext.</i>\n\n');
  if (p === '/Sessions') return send(res, 200, [{ TranscodingInfo: { VideoCodec: 'h264', AudioCodec: 'aac', Width: 1920, Height: 800, Bitrate: 8200000, IsVideoDirect: false, IsAudioDirect: false } }]);
  if (p === '/Sessions/Playing/Stopped') stopped(data);
  if (p.startsWith('/Sessions/') || p === '/Videos/ActiveEncodings') return send(res, 204);
  send(res, 404, '');
});

const seerr = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname.replace('/api/v1', '');
  const data = await body(req);
  log.push({ server: 'seerr', method: req.method, path: p, query: url.search, data, cookie: req.headers.cookie });
  if (p === '/status') return send(res, 200, { version: '3.5.2', commitTag: 'local' });
  if (options.seerrQuickConnect && req.method === 'POST' && p === '/auth/jellyfin/quickconnect/initiate') {
    approved = false;
    return send(res, 200, { code: '654321', secret: 'abcdef0123456789' });
  }
  if (options.seerrQuickConnect && req.method === 'POST' && p === '/auth/jellyfin/quickconnect/authenticate') {
    return approved && data.secret === 'abcdef0123456789' ? send(res, 200, { id: 7 }, { 'Set-Cookie': 'connect.sid=abc; Path=/; HttpOnly; SameSite=Lax' }) : send(res, 401, { message: 'INVALID_CREDENTIALS' });
  }
  if (p.startsWith('/auth/jellyfin/')) return send(res, 404, { message: 'not found' });
  if (p === '/auth/jellyfin') {
    return data.password === 'hemligt' ? send(res, 200, { id: 7 }, { 'Set-Cookie': 'connect.sid=abc; Path=/; HttpOnly; SameSite=Lax' }) : send(res, 403, { message: 'Fel uppgifter' });
  }
  if (!/connect\.sid=abc/.test(req.headers.cookie || '')) return send(res, 403, { message: 'Ingen behörighet' });
  if (p === '/auth/me') return send(res, 200, { id: 7, displayName: 'testare', settings: { streamingRegion: options.region || null } });
  if (p === '/auth/logout') return send(res, 200, {});
  if (p === '/genres/movie') return send(res, 200, [{ id: 28, name: 'Action' }, { id: 18, name: 'Drama' }]);
  if (p === '/genres/tv') return send(res, 200, [{ id: 35, name: 'Komedi' }]);
  // As in Seerr, language means the original language of the film.
  if (p === '/discover/movies' && url.searchParams.get('language') === 'sv') return send(res, 200, { results: [tmdbMovie(490, 'Det sjunde inseglet', { releaseDate: '1957-02-16' })] });
  if (p === '/discover/movies' && url.searchParams.get('genre') === '28') return send(res, 200, genrePage(+url.searchParams.get('page')));
  if (p === '/discover/trending' || p === '/discover/movies') return send(res, 200, { results: seerrMovies });
  if (p === '/discover/tv') return send(res, 200, { results: [seerrTv] });
  if (p === '/search') return send(res, 200, { results: seerrMovies.concat([{ id: 1, mediaType: 'person', name: 'Någon' }]) });
  let m;
  if ((m = p.match(/^\/movie\/(\d+)$/))) {
    let found = seerrMovies.concat(notOutYet).find((x) => x.id === +m[1]) || tmdbMovie(+m[1], 'Action ' + (m[1] - 2000));
    // This one has an English trailer only.
    if (found.id === 901 && url.searchParams.get('language') === 'en') found = Object.assign({ relatedVideos: [video('english0001', 'Trailer')] }, found);
    const asked = requests.some((r) => r.media.tmdbId === +m[1]);
    return send(res, 200, asked ? Object.assign({}, found, { mediaInfo: { status: 2 } }) : found);
  }
  if (p === '/movie/900/ratingscombined') return send(res, 200, { imdb: { criticsScore: 7.4 }, rt: { criticsScore: 93, audienceScore: 88 } });
  if (p === '/movie/901/ratingscombined') return send(res, 200, { rt: { criticsScore: 35, criticsRating: 'Rotten' } });
  if (p === '/movie/100/ratingscombined') return send(res, 200, { imdb: { criticsScore: 7.9 }, rt: null });
  if (p === '/movie/100/recommendations') return send(res, 200, { results: seerrMovies.slice(0, 2) });
  if (p === '/tv/500/ratings') return send(res, 200, { criticsScore: 81 });
  if (p === '/movie/900/recommendations') return url.searchParams.get('page') === '1' ? send(res, 200, { results: seerrMovies.slice(1).map((x) => Object.assign({}, x, { mediaType: undefined })) }) : send(res, 500, {});
  if (p === '/tv/500') return send(res, 200, seerrTv);
  if (p === '/tv/951') return send(res, 200, seriesNotOutYet);
  if (p === '/request' && req.method === 'POST') {
    requests.push({ id: requests.length + 1, status: 1, media: { tmdbId: data.mediaId, mediaType: data.mediaType } });
    if (data.mediaType === 'tv') seerrTv.mediaInfo.requests.push({ status: 1, seasons: data.seasons.map((n) => ({ seasonNumber: n })) });
    return send(res, 201, {});
  }
  if (p === '/request') return send(res, 200, { results: requests.concat(options.arrived) });
  send(res, 404, {});
});

jellyfin.listen(8096);
seerr.listen(5055);
// How the browser on a Samsung TV from 2022 presents itself. The bridge on a server wants to see it.
const TV = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36';

module.exports = { TV, log, options, seen, start: (id) => started.unshift(id), close: () => { jellyfin.close(); seerr.close(); } };
