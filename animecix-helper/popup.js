const statusLine = document.getElementById("status");
const source = document.getElementById("source");
const room = document.getElementById("room");
const send = document.getElementById("send");
const retry = document.getElementById("retry");
const auto = document.getElementById("auto");

// Runs only on a tab where the user invoked the action. Never read cookies,
// request headers, storage or response bodies from a signed-in page.
function visibleMedia() {
  const links = [];
  const roots = [document];
  for (const root of roots) {
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot && roots.length < 32) roots.push(el.shadowRoot);
    }
  }
  const videos = roots.flatMap(root => Array.from(root.querySelectorAll("video"))).sort((a,b) =>
    Number(a.paused) - Number(b.paused) || b.clientWidth - a.clientWidth);
  if (videos.some(v => v.mediaKeys)) return [];
  for (const video of videos.slice(0,12)) {
    links.push(video.currentSrc, video.src);
    for (const el of video.querySelectorAll("source[src]")) {
      const candidate = new URL(el.src, document.baseURI);
      if (/mpegurl/i.test(el.type) && !/\.m3u8$/i.test(candidate.pathname)) candidate.hash = "perde-hls";
      if (/dash\+xml/i.test(el.type) && !/\.mpd$/i.test(candidate.pathname)) candidate.hash = "perde-dash";
      links.push(candidate.href);
    }
  }
  for (const el of document.querySelectorAll("iframe[src]")) {
    if (/^https:\/\/(?:(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/)/i.test(el.src)) links.push(el.src);
  }
  if (videos.length) {
    // Blob players can expose the public playlist as a media resource.
    const playlists = performance.getEntriesByType("resource")
      .filter(e => /\.(?:m3u8|mpd)(?:[?#]|$)|\/hls\/[^?#]+\/(?:master|index|playlist)\.txt(?:[?#]|$)/i.test(e.name));
    for (const e of playlists.slice(-24)) {
      if (/\/master\.(m3u8|txt)(?:[?#]|$)/i.test(e.name)) links.unshift(e.name);
      else links.push(e.name);
    }
  }
  return links.filter(link => /^https?:\/\//i.test(link) && link.length <= 2000).slice(0,32);
}

function valid(url) {
  try {
    const u = new URL(url);
    return !u.username && !u.password && !u.port && u.hostname.includes(".") &&
      !/(\.local|\.internal|\.localhost|\.\d+)$/i.test(u.hostname) &&
      !/[?&](?:access_token|password|sessionid|authorization)=/i.test(u.search);
  } catch { return false; }
}

async function scan() {
  retry.disabled = true;
  statusLine.textContent = "Açık sekmede video aranıyor…";
  source.replaceChildren();
  room.replaceChildren();
  send.hidden = source.hidden = room.hidden = auto.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    const page = new URL(tab.url);
    if (!/^https?:$/.test(page.protocol) || page.hostname === "perdebenim.onrender.com") {
      statusLine.textContent = "Videoyu izlediğin sekmeye geçip bu menüyü aç.";
      return;
    }
    const origin = page.origin + "/*";
    if (page.protocol === "https:" && valid(tab.url) && !chrome.runtime.getManifest().host_permissions.includes(origin)) {
      const allowed = await chrome.permissions.contains({origins:[origin]});
      auto.hidden = false;
      auto.textContent = page.hostname + (allowed ? " için otomatik aramayı kapat" : " için otomatik aramaya izin ver");
      auto.onclick = async () => {
        if (allowed) await chrome.permissions.remove({origins:[origin]});
        else await chrome.permissions.request({origins:[origin]});
        await scan();
      };
    }
    const results = await chrome.scripting.executeScript({target:{tabId:tab.id, allFrames:true}, func:visibleMedia});
    const urls = rankVideoLinks(results.flatMap(frame => frame.result || []).filter(valid));
    for (const href of urls) {
      const u = new URL(href);
      const name = u.pathname.split("/").pop() || "Video";
      source.add(new Option((source.length+1) + " · " + u.hostname + " / " + name.slice(-32), href));
    }
    if (!urls.length) {
      statusLine.textContent = "Videoyu başlatıp tekrar ara. Korumalı veya başka bir alandaki oynatıcılar için Perde’de Sekme paylaş seçeneğini kullan.";
      return;
    }
    source.hidden = false;
    const tabs = await chrome.tabs.query({url:"https://perdebenim.onrender.com/*"});
    for (const target of tabs) {
      const name = await chrome.tabs.sendMessage(target.id,{kind:"room"}).catch(() => null);
      if (name) room.add(new Option("Oda · " + name, target.id));
    }
    room.hidden = !room.length;
    send.hidden = !room.length;
    statusLine.textContent = room.length ? "Paylaşabileceğin video bağlantısını seç." : "Perde’de bir odaya girip bu sekmede tekrar ara.";
  } catch { statusLine.textContent = "Bu sekme okunamadı. Videoyu kendi sayfasında açıp tekrar dene."; }
  finally { retry.disabled = false; }
}

retry.onclick = scan;
send.onclick = async () => {
  const id = Number(room.value);
  const ok = await chrome.tabs.sendMessage(id, {kind:"fill-video", url:source.value}).catch(() => false);
  if (!ok) { statusLine.textContent = "Perde sekmesini yenileyip tekrar dene."; return; }
  const tab = await chrome.tabs.update(id,{active:true});
  await chrome.windows.update(tab.windowId,{focused:true});
  window.close();
};
scan();
