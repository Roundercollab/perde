const {episodeInfo, tauInfo, episodePlayer, tauSources} = require("./episode");
const dns = require("node:dns").promises;
const http = require("node:http");
const https = require("node:https");
const ipaddr = require("ipaddr.js");
const { Parser } = require("htmlparser2");

// Inspect public pages only. Pin each connection to the address we checked,
// including after redirects. Never forward browser cookies or credentials.
async function readPage(url, signal, json = false) {
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password) throw Error();
  const { address } = await dns.lookup(url.hostname, { family: 4 });
  if (ipaddr.parse(address).range() !== "unicast" || address === "168.63.129.16") throw Error();
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.get(url, {
      signal, agent: false, family: 4, autoSelectFamily: false,
      lookup: (_host, _options, done) => done(null, address, 4),
      headers: { Accept: json ? "application/json" : "text/html,video/*;q=0.8,*/*;q=0.5", "Accept-Encoding": "identity" }
    }, res => {
      const type = (res.headers["content-type"] || "").toLowerCase();
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        try { resolve({ redirect: new URL(res.headers.location, url) }); }
        catch (error) { reject(error); }
        res.destroy();
      } else if (res.statusCode === 200 && (json ? type.includes("application/json") : type.includes("html"))) {
        const chunks = [];
        let size = 0;
        res.on("data", chunk => {
          size += chunk.length;
          if (size > 1500000) { reject(Error()); res.destroy(); }
          else chunks.push(chunk);
        });
        res.on("end", () => resolve({ [json ? "json" : "html"]: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      } else if (res.statusCode === 200 && /^(text\/plain|application\/octet-stream)/.test(type)) {
        // Inspect a bounded prefix; signed manifest URLs often lack an extension.
        let prefix = Buffer.alloc(0);
        const finish = () => {
          const header = prefix.toString("utf8").trimStart();
          const hls = header.startsWith("#EXTM3U");
          const dash = /^(?:<\?xml[^>]*>\s*)?<MPD[\s>]/i.test(header);
          resolve({hls, dash, media: hls || dash || prefix.subarray(4, 8).toString() === "ftyp"});
          res.destroy();
        };
        res.on("data", part => {
          prefix = Buffer.concat([prefix, part.subarray(0, 512 - prefix.length)]);
          if (prefix.length === 512) finish();
        });
        res.on("end", finish);
        res.on("error", reject);
      } else {
        const hls = type.includes("mpegurl"), dash = type.includes("dash+xml");
        resolve({hls, dash, media: res.statusCode < 300 && (/^(video|audio)\//.test(type) || hls || dash)});
        res.destroy();
      }
    });
    req.on("error", reject);
  });
}

const mediaPath = /\.(?:mp4|m3u8|mpd|webm|ogv|ogg|mov|m4v)(?:[?#]|$)|\/hls\/[^?#]*\/(?:master|playlist|index)\.txt(?:[?#]|$)/i;
const knownPlayer = /^(?:(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/)/i;

function mediaInHtml(html, page, frames = [], discovery) {
  const primary = new Set(), other = new Set();
  let base = page;
  let videoDepth = 0;
  let json = null;
  function parse(value) {
    if (typeof value !== "string" || !value.trim() || value.length > 2000 || value.trim().startsWith("#")) return;
    try {
      const url = new URL(value, base);
      if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password &&
          url.href.length <= 2000 && url.href !== page.href) return url;
    } catch {}
  }
  function add(value, type = "", group = primary) {
    const url = parse(value);
    if (!url || group.size >= 32) return;
    if (/mpegurl|^hls$/i.test(type) && !/\.m3u8$/i.test(url.pathname)) url.hash = "perde-hls";
    if (/dash\+xml|^dash$/i.test(type) && !/\.mpd$/i.test(url.pathname)) url.hash = "perde-dash";
    if (url.href.length <= 2000) group.add(url.href);
  }
  function frame(value) {
    const url = parse(value);
    if (!url) return;
    if (knownPlayer.test(url.host + url.pathname) || mediaPath.test(url.pathname)) return add(url.href);
    if (frames.length < 4 && !frames.some(item => item.href === url.href)) frames.push(url);
  }
  function metadata(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 18) return;
    if ([value["@type"]].flat().includes("VideoObject")) {
      add(value.contentUrl, value.encodingFormat);
      frame(value.embedUrl);
    }
    if (Array.isArray(value.sources)) {
      for (const item of value.sources.slice(0, 16)) {
        const src = typeof item === "string" ? item : item?.src || item?.file || item?.url;
        if (typeof src === "string" && (mediaPath.test(src) || /^(video\/|application\/(?:x-mpegurl|vnd\.apple\.mpegurl|dash\+xml)|hls$|dash$)/i.test(item.type))) add(src, item.type);
      }
    }
    for (const child of Object.values(value)) metadata(child, depth + 1);
  }
  const parser = new Parser({
    onopentag(tag, a) {
      if (tag === "base" && a.href && base === page) { try { base = new URL(a.href, page); } catch {} }
      if (tag === "video") videoDepth++;
      if (tag === "video" || (tag === "source" && videoDepth)) {
        add(a["data-src"], a.type);
        add(a.src, a.type);
      }
      if (tag === "a" || tag === "link") {
        if (a.as === "video" || a.itemprop === "contentUrl") add(a.href, a.type);
        else if (mediaPath.test(a.href || "")) add(a.href, a.type, other);
      }
      for (const key of ["data-video-src", "data-video-url", "data-file", "data-video"]) {
        if (mediaPath.test(a[key] || "")) add(a[key]);
      }
      for (const format of ["hls", "dash"]) {
        const hint = a["data-" + format];
        if (hint && !/^(true|false|0|1)$/i.test(hint)) add(hint, format);
      }
      if (a["data-setup"]) {
        try { metadata(JSON.parse(a["data-setup"])); } catch {}
      }
      if (tag === "iframe") frame(a["data-src"] || a["data-lazy-src"] || a.src);
      if (tag === "meta") {
        const key = a.property || a.name || a.itemprop || "";
        if (/^(twitter:player:stream|contentUrl)$/i.test(key)) add(a.content);
        if (/^(twitter:player|embedUrl)$/i.test(key)) frame(a.content);
        if (/^og:video(:url|:secure_url)?$/i.test(key)) {
          if (mediaPath.test(a.content || "")) add(a.content);
          else { frame(a.content); add(a.content, "", other); }
        }
      }
      if (tag === "script" && /^application\/(?:ld\+)?json\b/i.test(a.type)) json = "";
    },
    ontext(text) { if (json !== null) json += text; },
    onclosetag(tag) {
      if (tag === "video") videoDepth = Math.max(0, videoDepth - 1);
      if (tag === "script" && json !== null) {
        try { metadata(JSON.parse(json)); } catch {}
        json = null;
      }
    }
  });
  parser.end(html);
  // Read literal player configuration only. Never execute code from a page.
  const decoded = html.replace(/\\\//g, "/").replace(/\\u(002[fF]|003[aAdDfF]|0026)/g,
    (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/&amp;/gi, "&");
  for (const match of decoded.matchAll(/(?:\bloadSource\s*\(|\b(?:hlsUrl|manifestUrl|file|videoUrl)["']?\s*:\s*)\s*["']([^"'<>\s]{1,2000})["']/gi)) {
    if (mediaPath.test(match[1])) add(match[1]);
  }
  for (const match of decoded.matchAll(/["']([^"'<>\s]{1,1900}\.(?:mp4|m3u8|mpd|webm|ogv|ogg|mov|m4v)(?:[?#][^"'<>\s]{0,1900})?)["']/gi)) add(match[1], "", other);
  // A video element or explicit player config wins over unrelated frames.
  if (primary.size && discovery) discovery.primary = true;
  return [...new Set([...primary, ...other])].slice(0, 16);
}

// Cache only the public player ID, never a signed media URL or a user's page URL.
// Recheck the provider's series, season and episode on every lookup.
const players = new Map();
let pending = 0;
async function resolveVideo(req, res) {
  if (pending >= 8) return res.sendStatus(429);
  pending++;
  const signal = AbortSignal.timeout(9000);
  try {
    if (typeof req.query.url !== "string" || req.query.url.length > 2000) throw Error();
    const seen = new Set();
    let htmlPage = false;
    async function catalog(api) {
      if (signal.aborted || seen.size >= 6 || seen.has(api.href)) return;
      seen.add(api.href);
      const page = await readPage(api, signal, true);
      if (page.json) return JSON.parse(page.json);
    }
    async function episodeSources(info) {
      const key = [info.titleId, info.seasonNumber, info.episodeNumber].join("/");
      const hint = req.query.player;
      const fromTab = typeof hint === "string" && /^[a-f0-9]{24}$/i.test(hint);
      let id = fromTab ? hint : players.get(key);
      if (!id) {
        const player = episodePlayer(await catalog(info.api), info);
        id = player?.pathname.split("/")[2];
      }
      if (!id) return [];
      const api = new URL("/api/video/" + id, "https://tau-video.xyz");
      const sources = tauSources(await catalog(api), info);
      if (sources.length) {
        if (players.size >= 256) players.delete(players.keys().next().value);
        players.set(key, id);
      } else if (players.get(key) === id) players.delete(key);
      return sources;
    }
    async function discover(url, depth) {
      while (seen.size < 6 && !signal.aborted && !seen.has(url.href)) {
        seen.add(url.href);
        const page = await readPage(url, signal);
        if (page.redirect) { url = page.redirect; continue; }
        if (page.media) {
          if (page.dash && !/\.mpd$/i.test(url.pathname)) url.hash = "perde-dash";
          if (page.hls && !/\.m3u8$/i.test(url.pathname)) url.hash = "perde-hls";
          return [url.href];
        }
        if (page.html == null) return [];
        if (!depth) htmlPage = true;
        const info = episodeInfo(url);
        if (info) return episodeSources(info);
        const api = tauInfo(url);
        if (api) return tauSources(await catalog(api));
        const frames = [];
        const discovery = {};
        const sources = mediaInHtml(page.html, url, frames, discovery);
        if (depth < 2 && frames.length && !discovery.primary) {
          // Prefer actual video elements over an unrelated link to a clip.
          for (const frame of frames) {
            if (sources.length && !tauInfo(frame) && !/\/(?:embed|player|watch)(?:[./]|$)/i.test(frame.pathname)) continue;
            try {
              const embedded = await discover(frame, depth + 1);
              if (embedded.length) return [...new Set([...embedded, ...sources])].slice(0, 16);
            } catch { /* A blocked frame must not discard sources from the parent page. */ }
          }
        }
        return sources;
      }
      return [];
    }
    let sources;
    try {
      const url = new URL(req.query.url);
      const info = episodeInfo(url);
      if (info && url.protocol === "https:" && !url.username && !url.password && !url.port) {
        htmlPage = true;
        sources = await episodeSources(info);
      } else sources = await discover(url, 0);
    }
    catch (error) {
      if (!htmlPage) throw error;
      sources = [];
    }
    return res.json({sources, htmlPage});
  } catch {
    return res.status(422).json({ sources: [] });
  } finally { pending--; }
}
module.exports = { resolveVideo, mediaInHtml };
