// Only the public episode and embed formats used by the two players.
// Never substitute a trailer or another episode when a catalog response differs.
function episodeInfo(url) {
  if (url.hostname !== "animecix.tv" && url.hostname !== "www.animecix.tv") return;
  const match = url.pathname.match(/^\/titles\/(\d{1,10})\/([\w-]{1,180})\/season\/(\d{1,5})\/episode\/(\d{1,7})\/?$/i);
  if (!match) return;
  const [, titleId, titleName, seasonNumber, episodeNumber] = match;
  const api = new URL("/secure/titles/" + titleId, "https://animecix.tv");
  api.search = new URLSearchParams({titleId, titleName, seasonNumber, episodeNumber, page: "1", perPage: "100"});
  return {api, titleId, seasonNumber, episodeNumber};
}

function tauInfo(url) {
  if (url.hostname !== "tau-video.xyz") return;
  const match = url.pathname.match(/^\/embed\/([a-f0-9]{24})\/?$/i);
  if (match) return new URL("/api/video/" + match[1], "https://tau-video.xyz");
}

function matchesEpisode(info, title, season, episode) {
  return String(title) === info.titleId && String(season) === info.seasonNumber &&
    String(episode) === info.episodeNumber;
}

function episodePlayer(data, info) {
  if (String(data?.title?.id) !== info.titleId || !Array.isArray(data.title.videos)) return;
  for (const video of data.title.videos) {
    if (video?.category !== "full" || video.approved === false ||
        !matchesEpisode(info, video.title_id, video.season_num, video.episode_num)) continue;
    try {
      const player = new URL(video.url);
      if (player.origin === "https://tau-video.xyz" && !player.username && !player.password && tauInfo(player)) return player;
    } catch {}
  }
}

function tauSources(data, info) {
  if (!Array.isArray(data?.urls) ||
      (info && !matchesEpisode(info, data.title_id, data.season_number, data.episode_number))) return [];
  const sorted = data.urls.slice(0, 32).sort((a, b) =>
    (parseInt(b?.label, 10) || 0) - (parseInt(a?.label, 10) || 0));
  const sources = new Set();
  for (const item of sorted) {
    try {
      const url = new URL(item.url);
      if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
          url.href.length <= 2000 && /\.(mp4|m3u8|webm|mpd)$/i.test(url.pathname)) sources.add(url.href);
    } catch {}
  }
  return [...sources].slice(0, 16);
}

if (typeof module !== "undefined") module.exports = {episodeInfo, tauInfo, episodePlayer, tauSources};
