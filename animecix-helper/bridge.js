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
