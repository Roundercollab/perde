// Only respond to the user's own load/add action on Perde.
document.addEventListener("perde-episode", async event => {
  if (!navigator.userActivation.isActive || typeof event.detail !== "string") return;
  let url;
  try {
    const input = document.getElementById("video-url").value.trim();
    url = new URL(/^https?:/i.test(input) ? input : "https://" + input);
    if (url.href !== event.detail) return;
  } catch { return; }
  let sources = [];
  try { sources = await chrome.runtime.sendMessage({url: url.href}) || []; } catch {}
  document.dispatchEvent(new CustomEvent("perde-episode-result", {
    detail: JSON.stringify({url: url.href, sources})
  }));
});
document.addEventListener("perde-episode-check", () => {
  document.dispatchEvent(new Event("perde-episode-ready"));
});

document.addEventListener("perde-video-check", () => {
  document.dispatchEvent(new Event("perde-video-ready"));
});
document.addEventListener("perde-video", async event => {
  if (!navigator.userActivation.isActive || typeof event.detail !== "string") return;
  const input = document.getElementById("video-url")?.value.trim();
  if (!input) return;
  let sources = [];
  try {
    const url = new URL(/^https?:/i.test(input) ? input : "https://" + input);
    if (event.detail !== url.href) return;
    sources = await chrome.runtime.sendMessage({kind:"find-video", url:url.href}) || [];
  } catch {}
  document.dispatchEvent(new CustomEvent("perde-video-result", {
    detail: JSON.stringify({url: event.detail, sources})
  }));
});

// The popup can fill the input, but only the person in the room can publish it.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html")) return;
  const input = document.getElementById("video-url");
  if (!input || !document.getElementById("join-overlay")?.hidden) return;
  if (message.kind === "room") return reply(document.getElementById("room-pill-code").textContent);
  if (message.kind !== "fill-video") return;
  input.value = message.url;
  input.dispatchEvent(new Event("input", {bubbles:true}));
  input.focus();
  input.select();
  reply(true);
});
