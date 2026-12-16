let soundContext, workletReady, captureSource, captureProcessor;
let relayWanted = false;
const voiceRoutes = new Map();
const peerVolumes = new Map();
const directMixers = new Map();

function unlockRoomAudio() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  if (!soundContext) {
    soundContext = new Context();
    soundContext.addEventListener("statechange", () => {
      for (const id of voiceRoutes.keys()) updateVoiceOutput(id);
    });
  }
  if (["suspended", "interrupted"].includes(soundContext.state)) soundContext.resume().catch(() => {});
}
joinForm.addEventListener("submit", unlockRoomAudio);
document.addEventListener("click", () => {
  if (!roomCode) return;
  unlockRoomAudio();
  for (const audio of remoteAudioEls.values()) {
    if (audio.paused && audio.srcObject) audio.play().catch(() => {});
  }
});

// Check the stream before encoding and after decoding. Opus can keep sending
// packets even if a broken sender only supplies silence.
function createVoiceMeter(source) {
  const meter = soundContext.createAnalyser();
  meter.fftSize = 8192;
  const samples = new Float32Array(meter.fftSize);
  source.connect(meter);
  return {
    active(threshold) {
      meter.getFloatTimeDomainData(samples);
      for (let i = 0; i < samples.length; i++) {
        if (Math.abs(samples[i]) > threshold) return true;
      }
      return false;
    }
  };
}

let micMonitor;
function monitorMicrophone(track) {
  if (micMonitor) {
    clearInterval(micMonitor.timer);
    micMonitor.source.disconnect();
    micMonitor = null;
  }
  if (!track || !soundContext) return;
  try {
    const source = soundContext.createMediaStreamSource(new MediaStream([track]));
    const meter = createVoiceMeter(source);
    let lastNotice = 0;
    const timer = setInterval(() => {
      if (!track.enabled || track.muted || track.readyState !== "live" ||
          soundContext.state !== "running" || !peerConnections.size) return;
      const now = performance.now();
      if (now - lastNotice < 1000 || !meter.active(0.01)) return;
      lastNotice = now;
      // Only an activity flag, no audio samples or levels in signaling.
      for (const to of peerConnections.keys()) {
        sendRoom({type: "signal", to, data: {voiceActive: true}});
      }
    }, 160);
    micMonitor = {timer, source};
  } catch { /* Input metering is optional. Keep native microphone capture. */ }
}

function noteVoiceActivity(id) {
  const route = voiceRoutes.get(id);
  if (!route) return;
  const now = performance.now();
  if (!route.notice || now - route.notice > 2500) route.firstNotice = now;
  route.notice = now;
}

function disconnectCapture() {
  captureSource?.disconnect();
  captureProcessor?.disconnect();
  if (captureProcessor) captureProcessor.port.onmessage = null;
  captureSource = captureProcessor = null;
}

async function prepareMicRelay(active) {
  relayWanted = active;
  if (!active || !localStream) { disconnectCapture(); return; }
  const stream = localStream;
  try {
    unlockRoomAudio();
    workletReady ||= soundContext.audioWorklet.addModule("mic-worklet.js");
    await workletReady;
    if (!relayWanted || stream !== localStream || captureProcessor) return;
    captureSource = soundContext.createMediaStreamSource(stream);
    captureProcessor = new AudioWorkletNode(soundContext, "room-microphone");
    captureProcessor.port.onmessage = ({data}) => {
      if (localStream !== stream || !stream.getAudioTracks()[0]?.enabled || ws?.bufferedAmount > 32768) return;
      const pcm = btoa(String.fromCharCode(...new Uint8Array(data)));
      sendRoom({type: "mic-audio", pcm});
    };
    captureSource.connect(captureProcessor);
    // The worklet has silent output. Connecting it keeps processing active.
    captureProcessor.connect(soundContext.destination);
  } catch {
    workletReady = null;
    disconnectCapture();
    appendMessage({system: true, text: "Ses aktarımı başlatılamadı. Tarayıcıdan mikrofonu kapatıp yeniden aç."});
  }
}

function disconnectDirectMixer(id) {
  const mixer = directMixers.get(id);
  if (!mixer) return;
  mixer.source.disconnect();
  mixer.gain.disconnect();
  directMixers.delete(id);
}

function updateVoiceOutput(id) {
  const route = voiceRoutes.get(id);
  const audio = remoteAudioEls.get(id);
  const volume = peerVolumes.get(id) ?? 1;
  const muted = mutedPeers.has(id);
  const stream = audio?.srcObject;
  // Monitor before the gain so a muted speaker or a slider at zero is not a network failure.
  const mixDirect = stream && route && soundContext?.state === "running";
  let mixer = directMixers.get(id);
  if (mixer && (!mixDirect || mixer.stream !== stream)) {
    disconnectDirectMixer(id);
    mixer = null;
  }
  if (mixDirect && !mixer) {
    try {
      const source = soundContext.createMediaStreamSource(stream);
      const gain = soundContext.createGain();
      const meter = createVoiceMeter(source);
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(soundContext.destination);
      mixer = {stream, source, gain, meter};
      directMixers.set(id, mixer);
    } catch { /* Use the native audio element if this stream cannot be mixed. */ }
  }
  const relay = route?.relay && soundContext?.state === "running";
  if (mixer) mixer.gain.gain.value = muted || relay ? 0 : volume;
  if (audio) {
    audio.volume = Math.min(1, volume);
    audio.muted = muted || Boolean(relay) || Boolean(mixer);
  }
  if (route?.gain) route.gain.gain.value = relay && !muted ? volume : 0;
}

function remoteMic(id, name, active) {
  if (active) {
    voicePeerNames.set(id, name);
    activeMics.add(id);
    if (!voiceRoutes.has(id)) {
      voiceRoutes.set(id, {relay: true, lastSound: 0, lastPacket: 0, next: 0});
      sendRoom({type: "mic-subscribe", to: id, active: true});
    }
  } else {
    voiceRoutes.get(id)?.gain?.disconnect();
    voiceRoutes.delete(id);
    activeMics.delete(id);
  }
  updateVoiceOutput(id);
  renderVoiceRoster();
}

function selectVoiceRoute(id, route, relay) {
  if (route.relay === relay) return;
  route.relay = relay;
  updateVoiceOutput(id);
  sendRoom({type: "mic-subscribe", to: id, active: relay});
}

async function checkVoiceRoute(id, route) {
  if (route.checking) return;
  const audio = remoteAudioEls.get(id);
  const track = audio?.srcObject?.getAudioTracks()[0];
  const mixer = directMixers.get(id);
  if (!track || track.readyState !== "live" || track.muted || (!mixer && audio.paused)) {
    selectVoiceRoute(id, route, true);
    return;
  }
  if (route.track !== track) {
    route.track = track;
    route.lastBytes = route.lastPacket = route.lastSound = route.nextCheck = 0;
  }
  const now = performance.now();
  if (mixer?.meter.active(0.001)) {
    route.lastSound = now;
    selectVoiceRoute(id, route, false);
    return;
  }
  // Ordinary pauses and push-to-talk must not trigger a relay switch.
  if (mixer && route.notice && now - route.notice < 2000 &&
      route.notice - Math.max(route.firstNotice, route.lastSound) > 900 &&
      now - route.lastSound > 1600) {
    selectVoiceRoute(id, route, true);
    return;
  }
  if (route.nextCheck > now) return;
  route.nextCheck = now + 900;
  const receiver = peerConnections.get(id)?.getReceivers().find(r => r.track === track);
  if (!receiver) return;
  route.checking = true;
  try {
    const stats = await receiver.getStats();
    if (voiceRoutes.get(id) !== route || audio.srcObject?.getAudioTracks()[0] !== track) return;
    stats.forEach(record => {
      if (record.type === "inbound-rtp" && record.bytesReceived > route.lastBytes) {
        route.lastBytes = record.bytesReceived;
        route.lastPacket = now;
      }
    });
    if (now - Math.max(route.lastPacket, route.lastSound) > 2500) selectVoiceRoute(id, route, true);
    else if (!mixer && route.lastPacket) selectVoiceRoute(id, route, false);
  } catch { /* The meter still works without RTP statistics. */ }
  finally { route.checking = false; }
}
setInterval(() => {
  for (const [id, route] of voiceRoutes) checkVoiceRoute(id, route);
}, 160);

function playRoomAudio(id, pcm) {
  const route = voiceRoutes.get(id);
  if (!route?.relay || mutedPeers.has(id) || soundContext?.state !== "running" || pcm.length !== 2136) return;
  let raw;
  try { raw = atob(pcm); } catch { return; }
  if (raw.length !== 1600) return;
  const buffer = soundContext.createBuffer(1, 800, 16000);
  const values = buffer.getChannelData(0);
  for (let i = 0; i < values.length; i++) {
    const sample = raw.charCodeAt(2*i) | (raw.charCodeAt(2*i+1) << 8);
    values[i] = (sample << 16 >> 16) / 32768;
  }
  if (!route.gain) {
    route.gain = soundContext.createGain();
    route.gain.gain.value = peerVolumes.get(id) ?? 1;
    route.gain.connect(soundContext.destination);
  }
  const now = soundContext.currentTime;
  if (route.next > now + 0.30) return;
  const node = soundContext.createBufferSource();
  node.buffer = buffer;
  node.connect(route.gain);
  node.onended = () => node.disconnect();
  const start = Math.max(now + 0.015, route.next);
  node.start(start);
  route.next = start + buffer.duration;
}
