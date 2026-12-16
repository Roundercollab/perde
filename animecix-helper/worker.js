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
      else if (/^[a-f0-9]{24}$/i.test(result?.result)) return "https://tau-video.xyz/embed/" + result.result;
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
  if (busy || sender.origin !== "https://perdebenim.onrender.com" || sender.frameId !== 0) return;
  const match = /^https:\/\/(?:www\.)?animecix\.tv(\/titles\/\d{1,10}\/[\w-]{1,180}\/season\/\d{1,5}\/episode\/\d{1,7})\/?(?:[?#].*)?$/i.exec(message.url);
  if (!match) return;
  findPlayer(match[1]).then(player => reply(player || ""), () => reply(""));
  return true;
});
