importScripts("episode.js");

// Runs only in the temporary tab created below. Read the public embed shown
// by the normal player, never the site's account data, cookies or API tokens.
function playerInPage(path, open) {
  if (location.origin !== "https://animecix.tv" || location.pathname.replace(/\/$/, "") !== path) return;
  const frame = Array.from(document.querySelectorAll("iframe[src]")).find(el =>
    /^https:\/\/tau-video\.xyz\/embed\/[a-f0-9]{24}(?:[?#/]|$)/i.test(el.src));
  if (frame) return new URL(frame.src).pathname.split("/")[2];
  if (open) {
    const label = Array.from(document.querySelectorAll("span")).find(el =>
      el.innerText?.trim() === "Şimdi İzle" && el.getClientRects().length);
    if (label) {
      label.click();
      return "opening";
    }
  }
}

let busy = false;
async function findPlayer(path) {
  busy = true;
  let tab;
  try {
    tab = await chrome.tabs.create({url: "https://animecix.tv" + path, active: false});
    let open = true;
    for (let n = 0; n < 52; n++) {
      await new Promise(resolve => setTimeout(resolve, 400));
      const current = await chrome.tabs.get(tab.id);
      if (current.status !== "complete" && n < 6) continue;
      if (current.url && !current.url.startsWith("https://animecix.tv/")) continue;
      const [result] = await chrome.scripting.executeScript({
        target: {tabId: tab.id}, func: playerInPage, args: [path, open]
      }).catch(() => []);
      if (result?.result === "opening") open = false;
      else if (/^[a-f0-9]{24}$/i.test(result?.result)) {
        const info = episodeInfo(new URL(path, "https://animecix.tv"));
        const api = tauInfo(new URL("/embed/" + result.result, "https://tau-video.xyz"));
        const response = await fetch(api, {
          credentials: "omit", redirect: "error", signal: AbortSignal.timeout(7000)
        });
        if (!response.ok) return [];
        return tauSources(await response.json(), info);
      }
    }
  } finally {
    busy = false;
    if (tab) {
      const current = await chrome.tabs.get(tab.id).catch(() => null);
      if (current && !current.active && current.url?.split(/[?#]/)[0].replace(/\/$/, "") === "https://animecix.tv" + path) {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.kind || busy || sender.origin !== "https://perdebenim.onrender.com" || sender.frameId !== 0) return;
  const match = /^https:\/\/(?:www\.)?animecix\.tv(\/titles\/\d{1,10}\/[\w-]{1,180}\/season\/\d{1,5}\/episode\/\d{1,7})\/?(?:[?#].*)?$/i.exec(message.url);
  if (!match) return;
  findPlayer(match[1]).then(sources => reply(sources || []), () => reply([]));
  return true;
});

importScripts("media-links.js");

// A page lookup is user-initiated, origin-scoped and independent of any signed-in tab.
async function readPublicPlayer(input) {
  const page = new URL(input);
  if (page.protocol !== "https:" || page.username || page.password || page.port ||
      page.href.length > 2000 || !page.hostname.includes(".") || /(?:\.local|\.internal|\.localhost|\.\d+)$/i.test(page.hostname) ||
      page.hostname === "perdebenim.onrender.com") return [];
  if (!await chrome.permissions.contains({origins:[page.origin + "/*"]})) return [];
  const response = await fetch(page, {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000)
  });
  const mime = response.headers.get("content-type") || "";
  if (!response.ok || !/text\/html|application\/(?:json|xhtml\+xml)/i.test(mime)) return [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < 1500000) {
      const {value, done} = await reader.read();
      if (done) break;
      text += decoder.decode(value, {stream:true});
    }
  } finally { await reader.cancel(); }
  return videoLinks(text, page).filter(url => url.startsWith("https://")).slice(0,16);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.kind !== "find-video" || sender.origin !== "https://perdebenim.onrender.com" || sender.frameId !== 0) return;
  readPublicPlayer(message.url).then(reply, () => reply([]));
  return true;
});
