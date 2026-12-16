// This module runs in Node and in the optional browser helper. Only public
// player settings and literal links are read. Page scripts are never evaluated.
function videoLinks(text, base) {
  const links = new Map();
  const media = /\.(?:mp4|m4v|mov|webm|og[gv]|m3u8|mpd)(?:[?#]|$)|\/hls\/[^?#]*\/(?:master|index|playlist)\.txt(?:[?#]|$)/i;
  const clean = str => str.replace(/\\\//g, "/").replace(/\\(?:u00|x)(2f|3a|3d|3f|26)/gi,
    (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/&(?:amp|#38|#x26);/gi, "&");
  function add(raw, score, hint = "") {
    if (!raw || raw.length > 2000 || links.size >= 128) return;
    try {
      const url = new URL(clean(raw), base);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href === base.href) return;
      if (!media.test(url.href)) {
        if (!/^(?:\/|https?:)/i.test(raw)) return;
        if (/hls|loadSource/i.test(hint)) url.hash = "perde-hls";
        else if (/dash/i.test(hint)) url.hash = "perde-dash";
        else return;
      }
      if (url.href.length > 2000) return;
      if (/^master\.m3u8$/i.test(url.pathname.split("/").pop())) score += 3;
      links.set(url.href, Math.max(score, links.get(url.href) || 0));
    } catch {}
  }
  const html = clean(text).replace(/&quot;|&#34;/gi, '"').replace(/&#39;/g, "'");
  for (const match of html.matchAll(/(?:\bloadSource\s*\(|\b(?:data-)?(?:hls|dash|source|stream|playback|video|manifest|content|file|src)(?:[-_]?url|[-_]?src)?["']?\s*[:=])\s*["']([^"'<>\s]{1,2000})["']/gi)) {
    add(match[1], 20, match[0].split(/[(:=]/, 1)[0]);
  }
  for (const match of html.matchAll(/["']([^"'<>\s]{1,1900}\.(?:mp4|m4v|mov|webm|og[gv]|m3u8|mpd|txt)(?:[?#][^"'<>\s]{0,1900})?)["']/gi)) {
    if (media.test(match[1])) add(match[1], 5);
  }
  return rankVideoLinks([...links.keys()].sort((a,b) => links.get(b) - links.get(a)));
}

function rankVideoLinks(links) {
  // Keep secondary clips as alternatives, never choose them ahead of an episode.
  function secondary(link) {
    const path = new URL(link).pathname;
    return /(?:^|[\/_.-])(?:intro|outro|preview|teaser|trailer|preroll|advert|ads?|promo|bumper)(?:[\/_.-]|$)/i.test(path);
  }
  return [...new Set(links)].sort((a,b) => Number(secondary(a)) - Number(secondary(b)));
}

if (typeof module !== "undefined") module.exports = {videoLinks, rankVideoLinks};
