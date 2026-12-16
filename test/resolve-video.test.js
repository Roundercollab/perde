const test = require("node:test");
const assert = require("node:assert/strict");
const {mediaInHtml, resolveVideo} = require("../resolve-video");
const {episodeInfo, episodePlayer, tauSources, tauInfo} = require("../animecix-helper/episode");
const page = new URL("https://example.org/series/s1/e7");

test("real video and player configuration take precedence over incidental links", () => {
  const html = '<base href="/vod/"><a href="ad.mp4">ad</a><video><source data-src="movie.mp4?a=1&amp;b=2"></video>';
  assert.deepEqual(mediaInHtml(html, page), ["https://example.org/vod/movie.mp4?a=1&b=2", "https://example.org/vod/ad.mp4"]);
  assert.equal(mediaInHtml('<script>player.loadSource("https:\\/\\/example.org\\/hls\\/q\\/master.txt?s=1\\u0026t=2")</script>', page)[0],
    "https://example.org/hls/q/master.txt?s=1&t=2");
});
test("legacy and lazy embeds, metadata and source hints", () => {
  const frames = [];
  const html = '<iframe data-lazy-src="/player/12"></iframe><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>' +
    '<script type="application/ld+json">{"@type":"VideoObject","contentUrl":"../film.webm"}</script>' +
    '<script type="application/json">{"sources":[{"file":"/stream?id=abc","type":"application/x-mpegURL"}]}</script>' +
    '<video data-dash="/manifest"></video>';
  assert.deepEqual(mediaInHtml(html, page, frames), [
    "https://www.youtube.com/embed/abcdefghijk", "https://example.org/series/film.webm",
    "https://example.org/stream?id=abc#perde-hls", "https://example.org/manifest#perde-dash"
  ]);
  assert.deepEqual(frames.map(f => f.href), ["https://example.org/player/12"]);
});
test("invalid protocols and credentials are discarded, candidate count is bounded", () => {
  const html = '<video src="blob:abc"></video><iframe src="javascript:alert(1)"></iframe><source src="bad">' +
    '<meta property="og:video" content="https://user:pass@invalid.example/bad.mp4">';
  assert.deepEqual(mediaInHtml(html, page), []);
  assert.equal(mediaInHtml(Array.from({length: 100}, (_, i) => '<video src="/v' + i + '.mp4"></video>').join(""), page).length, 16);
});
test("page lookup refuses local addresses, nonstandard ports and credentials", async () => {
  for (const url of ["http://127.0.0.1/", "https://example.org:8080/", "file:///test", "https://a:b@example.org/"]) {
    let code;
    await resolveVideo({query: {url}}, {status(n) { code = n; return this; }, json(data) { assert.deepEqual(data.sources, []); }});
    assert.equal(code, 422);
  }
});
test("never replace the requested episode with a trailer, another series or another season", () => {
  const info = episodeInfo(new URL("https://animecix.tv/titles/22/example/season/3/episode/5"));
  assert.equal(episodeInfo(new URL("https://animecix.tv.example.org/titles/22/example/season/3/episode/5")), undefined);
  const url = "https://tau-video.xyz/embed/" + "a".repeat(24);
  const video = {category: "full", title_id: 22, season_num: 3, episode_num: 5, url};
  const data = {title: {id: 22, videos: [{...video, category: "trailer"}, {...video, episode_num: 4}]}};
  assert.equal(episodePlayer(data, info), undefined);
  data.title.videos.push(video);
  assert.equal(episodePlayer(data, info).href, url);
  assert.equal(tauInfo(new URL(url)).pathname, "/api/video/" + "a".repeat(24));
  const low = "https://cdn.example.org/low.mp4", high = "https://cdn.example.org/high.mp4";
  const result = {title_id: 22, season_number: 3, episode_number: 5,
    urls: [{url: low, label: "480p"}, {url: high, label: "720p"}, {url: "javascript:void(0)"}]};
  assert.deepEqual(tauSources(result, info), [high, low]);
  assert.deepEqual(tauSources({...result, title_id: 9}, info), []);
  assert.deepEqual(tauSources({...result, season_number: 2}, info), []);
  assert.deepEqual(tauSources({...result, episode_number: 6}, info), []);
});

test("an episode outranks the site's intro in declarative and dynamic player data", () => {
  const {videoLinks} = require("../animecix-helper/media-links");
  const html = '<div data-site-intro-url="/intro/master.m3u8"></div>' +
    '<script type="application/json">[{"SourceUrl":"/episodes/one/master.m3u8?s=a\\u0026t=b"}]</script>';
  for (const extract of [mediaInHtml, videoLinks]) {
    assert.deepEqual(extract(html, page), [
      "https://example.org/episodes/one/master.m3u8?s=a&t=b",
      "https://example.org/intro/master.m3u8"
    ]);
  }
});
test("inline manifests, nested setup, encoded data and fallback frames", () => {
  const frames = [];
  const links = mediaInHtml(
    '<div data-sources="[{&quot;src&quot;:&quot;/movie&quot;,&quot;type&quot;:&quot;application/dash+xml&quot;}]"></div>' +
    '<script>hls.loadSource("/vod/manifest?id=7")</script>' +
    '<div data-embed-url="/player/coffee"></div><object data="/embed/12"></object>', page, frames);
  assert.deepEqual(links, ["https://example.org/movie#perde-dash","https://example.org/vod/manifest?id=7#perde-hls"]);
  assert.deepEqual(frames.map(f => f.pathname), ["/player/coffee","/embed/12"]);
});
test("private credentials and unsafe schemes are not player options", () => {
  const {videoLinks} = require("../animecix-helper/media-links");
  assert.deepEqual(videoLinks('["file:///movie.mp4","https://user:pw@site.example/clip.mp4","javascript:clip.mp4","blob:clip.mp4"]', page), []);
});
