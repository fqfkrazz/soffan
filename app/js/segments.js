/*
 * Parts of an episode that can be skipped. Jellyfin knows them when a plugin such as Intro Skipper
 * has looked for them. Otherwise chapters with telling names are used, when the file has any.
 */
'use strict';

S.segments = (function () {
  var CHAPTERS = {
    Recap: /^(recap|previously|tidigare i)\b/i,
    Intro: /^(intro|opening|title sequence)\b/i,
    Outro: /^((end|closing) credits|credits|outro|ending)\b/i
  };
  var SHORTEST = 5000;
  var LONGEST = 5 * 60 * 1000; // anything longer is a mistake, and skipping it would lose part of the story

  function part(type, startTicks, endTicks) {
    return { type: type, from: startTicks / 10000, to: endTicks / 10000 };
  }

  function fromChapters(item) {
    var chapters = item.Chapters || [];
    return chapters.map(function (chapter, i) {
      var type = Object.keys(CHAPTERS).filter(function (t) { return CHAPTERS[t].test(chapter.Name || ''); })[0];
      return part(type, chapter.StartPositionTicks, chapters[i + 1] ? chapters[i + 1].StartPositionTicks : item.RunTimeTicks);
    });
  }

  function find(id) {
    return Promise.all([
      S.jf.segments(id).catch(function () { return []; }), // Jellyfin 10.9 has no segments
      S.jf.item(id).catch(function () { return {}; })
    ]).then(function (found) {
      var half = (found[1].RunTimeTicks || 0) / 20000;
      function usable(p) {
        if (p.type === 'Outro') return p.from > half;
        return (p.type === 'Intro' || p.type === 'Recap') && p.to - p.from >= SHORTEST && p.to - p.from <= LONGEST;
      }
      var marked = found[0].map(function (s) { return part(s.Type, s.StartTicks, s.EndTicks); }).filter(usable);
      var named = fromChapters(found[1]).filter(usable).filter(function (p) {
        return !marked.some(function (m) { return m.type === p.type; });
      });
      return marked.concat(named).sort(function (a, b) { return a.from - b.from; });
    });
  }

  /* find(itemId) gives a promise of [{ type: 'Recap' | 'Intro' | 'Outro', from, to }] in milliseconds. */
  return { find: find };
})();
