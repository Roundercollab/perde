// Draw the static chat stickers once, then reuse their thumbnails in the room.
const stickerPacks = {
  JJK: [
    ["gojo", "Gojo", "#eef5ff", "😎"], ["yuji", "Yuji", "#f68c88", "😆"],
    ["megumi", "Megumi", "#344562", "😑"], ["nobara", "Nobara", "#be683b", "😉"]
  ],
  "One Piece": [
    ["luffy", "Luffy", "#292034", "😆"], ["zoro", "Zoro", "#75bd63", "😠"],
    ["sanji", "Sanji", "#ffce62", "😍"], ["chopper", "Chopper", "#ae6536", "🥺"]
  ],
  "O Algo": [
    ["algo1", "Mateo · Aşık", "mateo.webp", "😍"], ["algo2", "Mateo · Şaşkın", "mateo.webp", "😱"],
    ["algo3", "Mateo · Havalı", "mateo.webp", "😎"], ["algo4", "Mateo · Kahkaha", "mateo.webp", "🤣"]
  ],
  "Triple T": [
    ["ttt1", "Triple T · Usta", "sahur-original.webp", "👷"], ["ttt2", "Triple T · Kalp", "sahur-original.webp", "💘"],
    ["ttt3", "Triple T · Kral", "sahur-original.webp", "👑"], ["ttt4", "Triple T · Ağlıyor", "sahur-original.webp", "😭"]
  ]
};

function portrait(id, hair, mood) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  const ink = "#291c2b";
  c.lineJoin = "round";
  function paint(color, stroke = ink, width = 4) {
    c.fillStyle = color;
    c.fill();
    c.lineWidth = width;
    c.strokeStyle = stroke;
    if (width) c.stroke();
  }
  function oval(x, y, w, h, color, width = 4) {
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    paint(color, ink, width);
  }
  function shape(path, color, width = 4) {
    const outline = new Path2D(path);
    c.fillStyle = color;
    c.fill(outline);
    c.lineWidth = width;
    c.strokeStyle = ink;
    if (width) c.stroke(outline);
  }
  const deer = id === "chopper";
  const skin = deer ? "#e6a65e" : "#ffdaaf";
  oval(64, 63, 52, 54, hair);
  for (const x of [14, 114]) oval(x, 79, 10, 12, skin);
  oval(64, 76, 48, 42, skin);
  for (const x of [32, 96]) oval(x, 91, 10, 5, "#ff9382", 0);
  for (const x of [42, 86]) {
    c.save();
    c.translate(x, 76);
    if (x > 64) c.scale(-1, 1);
    if (mood === "😆" || (mood === "😉" && x > 64)) shape("M-10 4 Q0 -12 10 4 Q0 -2 -10 4", ink, 3);
    else if (mood === "😍") shape("M0 11 Q-21 -3 -10 -10 Q-5 -13 0 -6 Q7 -15 12 -7 Q16 0 0 11","#ee3357",2);
    else if (mood === "😑") shape("M-10 0 H10 V4 H-10 Z",ink,2);
    else {
      oval(0, 0, 8, 11, ink, 1);
      oval(-2, -4, 3.5, 4, "white", 0);
      if (id === "zoro") shape("M-14 -15 L10 -6 L10 -10 L-14 -19 Z",ink,1);
    }
    c.restore();
  }
  if (["megumi","zoro"].includes(id)) shape("M55 101 Q64 95 73 101",ink,2);
  else {
    shape("M49 94 Q64 99 79 94 Q64 124 49 94Z","#b83550",3);
    oval(64,102,6,3,"#ff92a0",0);
  }
  if (id === "gojo") shape("M12 59 Q64 69 116 59 L108 85 Q64 95 20 85 Z","#201e36");
  if (deer) {
    oval(64,87,7,5,"#46b3fb",2);
    shape("M14 48 L9 17 Q64 -1 119 17 L113 48 Q136 57 112 62 H16 Q-8 56 14 48Z","#f66d98");
    shape("M51 21 L57 15 L64 23 L72 15 L78 21 L70 30 L78 38 L72 44 L64 36 L56 44 L50 38 L58 30Z","white",0);
  } else if (id === "nobara" || id === "sanji") {
    shape("M11 88 Q-2 5 63 9 Q123 6 117 92 L99 66 L94 43 Q80 72 34 88 L50 50 Q21 78 11 88Z",hair);
    shape("M32 44 Q55 16 87 23 Q57 24 32 44","#fff5c2",0);
  } else {
    shape("M14 72 L4 44 L18 44 L6 20 L34 26 L30 7 L52 17 L65 3 L76 15 L100 6 L97 25 L120 19 L111 40 L125 43 L110 71 L95 48 L84 60 L68 43 L55 62 L45 47 L28 61 L23 51Z",hair);
    if (id === "luffy") {
      shape("M14 43 Q19 5 64 6 Q112 6 114 43Z","#ffcc62");
      shape("M15 34 H113 V47 H15Z","#cf4142",2);
      oval(64,47,61,9,"#ffce64");
      shape("M78 88 L96 85 M87 82 L89 91",ink,2);
    }
    if (id === "zoro") for (const x of [104,110,116]) oval(x,99,2,8,"#ffce43",1);
    if (id === "yuji") shape("M26 108 Q64 129 102 108 L96 124 H32Z","#ec3f42",2);
  }
  return canvas.toDataURL();
}

const stickerMap = new Map();
const picker = document.getElementById("emote-packs");
const reactions = document.getElementById("emote-bar");
for (const [pack, entries] of Object.entries(stickerPacks)) {
  picker.add(new Option(pack, pack));
  for (const [key, title, source, mood] of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.emoji = key;
    button.dataset.pack = pack;
    button.title = title;
    button.setAttribute("aria-label", title);
    const sticker = document.createElement("span");
    sticker.className = "reaction-art";
    const img = new Image();
    img.alt = "";
    img.src = source.startsWith("#") ? portrait(key, source, mood) : source;
    sticker.append(img);
    if (!source.startsWith("#")) {
      const badge = document.createElement("span");
      badge.textContent = mood;
      sticker.append(badge);
    }
    button.append(sticker);
    stickerMap.set(key, sticker);
    reactions.append(button);
  }
}
function selectPack() {
  for (const button of reactions.querySelectorAll("button")) {
    button.hidden = picker.value !== "all" && (button.dataset.pack || "classic") !== picker.value;
  }
  reactions.scrollTop = 0;
}
picker.onchange = selectPack;
selectPack();
