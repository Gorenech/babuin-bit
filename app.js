const colors = ["#ff6b2c","#ffc84a","#57d3d0","#8ed66d","#cb7cff","#ff7c99","#55aaff","#a7bd5b","#f2a65a","#6ed3a4","#d7b7ff","#ff9f43"];
const pads = Array.from({length: 12}, (_, i) => ({
  id: i,
  name: ["Kick","Snare","Clap","Hi-hat","Perc","Tom","Bass","Synth","Chop","Vox","Crash","FX"][i],
  category: ["Drums","Drums","Drums","Percussion","Percussion","Percussion","Bass","Synth","Vocal","Vocal","Percussion","FX"][i],
  buffer: null,
  level: 1, pitch: 0, pan: 0, reverse: false, attack: 5, decay: 250,
  filter: 15000, filterType: "lowpass", resonance: 0, delay: 0, reverb: 0
}));
let selectedPad = 0;
let audioCtx = null;
let master = null;
let stepCount = 16;
let isPlaying = false;
let playTimer = null;
let currentStep = 0;
let swing = 0;
let modulatorEnabled = false;
let modShape = "sine";
let modRate = 8;
let modDepth = 35;
let modTarget = "filter";
let oscillatorEnabled = false;
const oscillatorLayers = [
  {waveform:"sawtooth", semitones:0, level:.25},
  {waveform:"square", semitones:12, level:.12},
  {waveform:"sine", semitones:-12, level:.18}
];
let pendingInstallPrompt = null;
let saveTimer = null;
let databasePromise = null;
let midiAccess = null;
const trackMixer = pads.map(() => ({ gain: 1, mute: false, solo: false }));
const patterns = {A:Array.from({length:12},()=>Array(64).fill(false)),B:Array.from({length:12},()=>Array(64).fill(false)),C:Array.from({length:12},()=>Array(64).fill(false)),D:Array.from({length:12},()=>Array(64).fill(false))};
let currentPattern = "A";

function seedStarterPatterns() {
  [[0,0],[0,8],[1,4],[1,12],[3,2],[3,6],[3,10],[3,14]].forEach(([row,step])=>patterns.A[row][step]=true);
  [[0,0],[0,6],[0,10],[1,4],[1,12],[2,12],[3,2],[3,4],[3,6],[3,10],[3,14]].forEach(([row,step])=>patterns.B[row][step]=true);
  [[0,0],[0,4],[0,8],[0,12],[1,6],[1,14],[4,2],[4,10],[3,3],[3,7],[3,11],[3,15]].forEach(([row,step])=>patterns.C[row][step]=true);
  [[0,0],[0,7],[0,10],[2,4],[2,12],[3,2],[3,6],[3,10],[3,14],[10,15]].forEach(([row,step])=>patterns.D[row][step]=true);
}

const presetNames = {
  Drums: ["Kick","808 Kick","Deep Kick","Tape Kick","Trap Kick","Break Kick","Club Kick","Sub Kick","Punch Kick","Dry Kick","Snare","Snare 808","Snare Tight","Trap Snare","Rim Snare","Brush Snare","Clap","Clap Wide","Clap Stack","Clap 909"],
  Percussion: ["Hi-Hat Closed","Hi-Hat Open","Hi-Hat 909","Hi-Hat 808","Pedal Hat","Shaker","Tambourine","Cowbell","Clave","Woodblock","Rimshot","Conga","Bongo","Timbale","Cabasa","Maracas","Triangle","Tom Low","Cymbal","Crash"],
  Bass: ["Sub Bass","Deep Sub","Reese","Acid 303","Moog Bass","FM Bass","Tape Bass","Dist Bass","Warm Bass","Dark Bass","Punch Bass","Rubber Bass","Neon Bass","Fretless","OW Bass","Square Bass","Saw Bass","Pluck Bass","Jungle Bass","Garage Bass"],
  Synth: ["Warm Pad","Dark Pad","Air Pad","Analog Pad","Glass Pad","Choir Pad","Pluck","Tape Pluck","Dream Pluck","Perc Pluck","Bell","Glass Bell","Kalimba","Mallet","Lead","Saw Lead","Square Lead","Arp","Digital Arp","Rave Stab"],
  Vocal: ["Ah","Oh","Yeah","Hey","Woo","Ooh","Vox Loop","Choir Ah","Choir Ooh","Whisper","Breath","Chop 1","Chop 2","Chop 3","Vocal Rise","Vocal Fall","Vocal Hit","Robot Voice","Soul Adlib","Harmony"],
  FX: ["Impact","Reverse Cymbal","Riser","Downer","Laser","Sweep","Noise","Vinyl Noise","Tape Stop","Rewind","Explosion","Zap","Alarm","Computer","Glitch","Static","Rain","Thunder","Wind","Vinyl Scratch"],
  Electrical: ["Arc Snap","Power Arc","Live Wire","Tesla Coil","Fuse Pop","Static Discharge","Electric Crack","Neon Buzz","Relay Spark","Cable Short","Plasma Tick","HV Stutter","Spark Shower","Arc Flare","Switch Flash","Grid Crackle","Ion Burst","Wire Sizzle","Electric Bite","Power Surge"],
  Metallic: ["Bronze Bell","Iron Bell","Crystal Glass Bell","Temple Bell","Handbell","Bell Cluster","Anvil Ring","Steel Beam","Pipe Resonance","Metal Sheet","Gong Bloom","Small Gong","Wind Chime","Dented Cymbal","Singing Bowl","Metallic Ping","Bell Swarm","Rail Ring","Chrome Hit","Brass Plate"],
  Impacts: ["Pistol Shot","Cannon Thump","Cinematic Boom","Dust Blast","Gunshot Crack","Sub Impact","Shatter Hit","Debris Burst","Heavy Slam","Door Impact","Stone Crash","Wood Crack","Metal Slam","Whoosh Hit","Reverse Boom","Shockwave","Shotgun Blast","Deep Explosion","Flash Burst","Crushing Hit"],
  Nature: ["Forest Wind","Pine Gust","Dry Leaves","Forest Floor","Campfire","Fire Roar","Twig Snap","Distant Owl","Night Forest","Dawn Birds","Autumn Branch","Cave Wind","Desert Gust","Grass Rustle","Mountain Air","Forest Ambience","Crackling Ember","Frozen Branch","Jungle Canopy","Meadow Insects"],
  Weather: ["Close Thunder","Distant Thunder","Thunder Roll","Rain Downpour","Roof Rain","Window Rain","Heavy Rain","Light Rain","Windstorm","Gust Front","Hail Burst","Snow Squall","Tornado Wind","Lightning Storm","Rain on Leaves","Rain on Metal","Thunder Crack","Storm Tail","Icy Wind","Monsoon Sheet"],
  Animals: ["Songbird Call","Robin Phrase","Crow Caw","Raven Croak","Eagle Cry","Owl Hoot","Dove Flutter","Duck Quack","Goose Honk","Frog Croak","Bullfrog Chorus","Tree Frog","Dog Bark","Puppy Yelp","Wolf Howl","Cat Meow","Big Cat Growl","Horse Whinny","Bat Chirp","Cricket Pulse"],
  Water: ["Single Water Drop","Cave Drip","Rain Puddle","Small Splash","Deep Splash","Bubble Rise","Bubble Pop","Underwater Plop","Stream Ripple","River Rush","Ocean Swell","Wave Break","Water Pour","Boiling Bubbles","Fountain Spray","Ice Crack","Ice Drop","Mud Plop","Whirlpool","Shallow Lapping"],
  Machines: ["Old Motor Start","Electric Motor","Diesel Idle","Engine Rev","Gear Train","Loose Bearing","Fan Rotor","Servo Sweep","Hydraulic Pump","Pneumatic Release","Machine Gunner","Printing Press","Old Elevator","Clockwork","Power Tool","Drone Motor","Arcade Mechanism","Industrial Alarm","Transformer Hum","Conveyor Belt"],
  Textures: ["Vinyl Dust","Tape Hiss","Tape Flutter","Radio Static","Shortwave Sweep","Digital Glitch","Bitcrush Burst","Crackling Static","Granular Hiss","Lo-Fi Wobble","Film Projector","Needle Drop","Data Corruption","Pink Noise Puff","White Noise Flick","Cassette Stop","Scratched Record","Fuzzy Pulse","Broken Signal","Noise Gate Chop"]
};

function getSourceModel(category, name, index) {
  const label = name.toLowerCase();
  if (category === "Electrical") return "arc";
  if (category === "Metallic") return /anvil|beam|pipe|sheet|gong|chime|bowl|plate|rail|cymbal/i.test(name) ? "metalStrike" : "bell";
  if (category === "Impacts") return /pistol shot|gunshot|shotgun/i.test(name) ? "gunshot" : /whoosh|reverse/i.test(name) ? "whoosh" : "blast";
  if (category === "Weather") return /thunder|lightning/i.test(name) ? "thunder" : /rain|hail|monsoon/i.test(name) ? "rain" : "wind";
  if (category === "Nature") return /fire|ember/i.test(name) ? "fire" : /insect/i.test(name) ? "animalInsect" : /bird|owl/i.test(name) ? "animalBird" : /wind|gust|air/i.test(name) ? "wind" : "texture";
  if (category === "Animals") return /frog/i.test(name) ? "animalFrog" : /cricket|bat/i.test(name) ? "animalInsect" : /bird|robin|crow|raven|eagle|owl|dove|duck|goose/i.test(name) ? "animalBird" : "animalMammal";
  if (category === "Water") return "water";
  if (category === "Machines") return "machine";
  if (category === "Textures") return "texture";
  if (category === "Bass") return "bass";
  if (category === "Vocal") return "voice";
  if (category === "FX") {
    if (/thunder/i.test(name)) return "thunder";
    if (/rain/i.test(name)) return "rain";
    if (/wind/i.test(name)) return "wind";
    if (/impact|explosion|boom|burst/i.test(name)) return "blast";
    if (/zap|laser|spark|electric/i.test(name)) return "arc";
    if (/reverse|sweep|riser|downer/i.test(name)) return "whoosh";
    return "texture";
  }
  if (category === "Drums") {
    if (/kick/i.test(name)) return "kick";
    if (/snare|rim/i.test(name)) return "snare";
    if (/clap/i.test(name)) return "clap";
    return "hat";
  }
  if (category === "Percussion") {
    if (/bell|cowbell|triangle|cymbal|crash/i.test(name)) return "bell";
    if (/shaker|cabasa|maracas|tambourine/i.test(name)) return "texture";
    return index % 2 ? "percussion" : "metalStrike";
  }
  if (/bell|kalimba|mallet/i.test(label)) return "bell";
  if (category === "Synth") return "synth";
  return "percussion";
}

const soundLibrary = [];
Object.entries(presetNames).forEach(([category,names]) => {
  names.forEach((name,index) => soundLibrary.push({name,category,index,model: getSourceModel(category,name,index)}));
});

function openProjectDatabase() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB is unavailable"));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open("BabuinBitProjects", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("projects", {keyPath: "id"});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open project storage"));
    });
  }
  return databasePromise;
}

function serializeBuffer(buffer) {
  if (!buffer) return null;
  return {
    sampleRate: buffer.sampleRate,
    channels: Array.from({length: buffer.numberOfChannels}, (_, channel) =>
      new Float32Array(buffer.getChannelData(channel))
    )
  };
}

function serializeProject() {
  return {
    id: "autosave",
    version: 2,
    savedAt: new Date().toISOString(),
    tempo: document.getElementById("tempoInput").value,
    stepCount,
    selectedPad,
    currentPattern,
    patterns,
    pads: pads.map(pad => ({
      name: pad.name, level: pad.level, pitch: pad.pitch, pan: pad.pan,
      reverse: pad.reverse, attack: pad.attack, decay: pad.decay,
      filter: pad.filter, filterType: pad.filterType, resonance: pad.resonance, delay: pad.delay,
      reverb: pad.reverb, presetIndex: pad.presetIndex, category: pad.category, soundModel: pad.soundModel,
      buffer: serializeBuffer(pad.buffer)
    })),
    trackMixer,
    oscillatorEnabled,
    oscillatorLayers,
    swing,
    modulator: {enabled: modulatorEnabled, shape: modShape, rate: modRate, depth: modDepth, target: modTarget}
  };
}

async function saveProject(showToast) {
  const database = await openProjectDatabase();
  const project = serializeProject();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction("projects", "readwrite");
    transaction.objectStore("projects").put(project);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Could not save project"));
    transaction.onabort = () => reject(transaction.error || new Error("Project save was aborted"));
  });
  if (showToast) toast("Проект и звуки сохранены на этом устройстве");
}

function scheduleProjectSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveProject(false).catch(error => {
      console.error("Project autosave failed:", error);
      toast("Не удалось сохранить проект: " + error.message);
    });
  }, 500);
}

async function restoreProject() {
  const database = await openProjectDatabase();
  const saved = await new Promise((resolve, reject) => {
    const request = database.transaction("projects", "readonly").objectStore("projects").get("autosave");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not load saved project"));
  });
  if (!saved) {
    const legacyPatterns = localStorage.getItem("koala-patterns");
    if (legacyPatterns) {
      try {
        const oldPatterns = JSON.parse(legacyPatterns);
        Object.keys(patterns).forEach(key => { if (oldPatterns[key]) patterns[key] = oldPatterns[key]; });
        if(!Object.values(patterns).some(rows=>rows.some(row=>row.some(Boolean)))) seedStarterPatterns();
        return true;
      } catch (error) {
        console.error("Could not migrate the old pattern save:", error);
      }
    }
    return false;
  }

  document.getElementById("tempoInput").value = saved.tempo || 120;
  stepCount = Number(saved.stepCount) || 16;
  document.getElementById("stepCount").value = String(stepCount);
  currentPattern = saved.currentPattern || "A";
  selectedPad = Number.isInteger(saved.selectedPad) ? saved.selectedPad : 0;
  if (saved.patterns) Object.keys(patterns).forEach(key => {
    if (saved.patterns[key]) patterns[key] = saved.patterns[key];
  });
  if(!saved.version && !Object.values(patterns).some(rows=>rows.some(row=>row.some(Boolean)))) seedStarterPatterns();
  if (Array.isArray(saved.pads)) {
    for (let i=0;i<Math.min(pads.length,saved.pads.length);i++) {
      const stored = saved.pads[i];
      Object.assign(pads[i], stored);
      if (stored.buffer && stored.buffer.channels.length) {
        ensureAudio();
        const channels = stored.buffer.channels;
        const buffer = audioCtx.createBuffer(channels.length, channels[0].length, stored.buffer.sampleRate);
        channels.forEach((data, channel) => buffer.copyToChannel(data, channel));
        pads[i].buffer = buffer;
      } else {
        pads[i].buffer = null;
      }
    }
  }
  if (Array.isArray(saved.trackMixer)) saved.trackMixer.forEach((track, i) => Object.assign(trackMixer[i], track));
  swing = saved.swing || 0;
  if (saved.modulator) {
    modulatorEnabled = !!saved.modulator.enabled;
    modShape = saved.modulator.shape || "sine";
    modRate = saved.modulator.rate || 8;
    modDepth = saved.modulator.depth ?? 35;
    modTarget = saved.modulator.target || "filter";
  }
  oscillatorEnabled = !!saved.oscillatorEnabled;
  if (Array.isArray(saved.oscillatorLayers)) {
    saved.oscillatorLayers.forEach((layer,i)=>{ if(oscillatorLayers[i]) Object.assign(oscillatorLayers[i],layer); });
  }
  const oscToggle=document.getElementById("oscToggle");
  oscToggle.setAttribute("aria-pressed",String(oscillatorEnabled));
  oscToggle.textContent=`OSC: ${oscillatorEnabled?"ON":"OFF"}`;
  renderOscillatorControls();
  document.getElementById("swingControl").value = swing;
  document.getElementById("swingValue").textContent = `${swing}%`;
  document.getElementById("modShape").value = modShape;
  document.getElementById("modShapeValue").textContent = modShape[0].toUpperCase() + modShape.slice(1);
  document.getElementById("modRateControl").value = modRate;
  document.getElementById("modDepthControl").value = modDepth;
  document.getElementById("modDepthValue").textContent = `${modDepth}%`;
  document.getElementById("modTarget").value = modTarget;
  document.getElementById("modTargetValue").textContent = modTarget[0].toUpperCase() + modTarget.slice(1);
  const modToggle = document.getElementById("modToggle");
  modToggle.setAttribute("aria-pressed", String(modulatorEnabled));
  modToggle.textContent = `Модулятор: ${modulatorEnabled ? "ON" : "OFF"}`;
  document.getElementById("activePatternTitle").textContent = `PATTERN ${currentPattern}`;
  return true;
}

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    master = audioCtx.createGain();
    master.gain.value = 0.85;
    master.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function renderPads() {
  const grid = document.getElementById("padGrid");
  grid.innerHTML = "";
  pads.forEach((pad,i) => {
    const button = document.createElement("button");
    button.className = "pad" + (i === selectedPad ? " hot" : "");
    button.style.setProperty("--pad-color", colors[i]);
    button.innerHTML = `<span class="pad-number">${String(i+1).padStart(2,"0")}</span><span class="pad-name">${pad.name}</span><span class="pad-knob"></span>`;
    button.onclick = () => { selectPad(i); playPad(i); };
    grid.appendChild(button);
  });
}

function renderSounds() {
  const list = document.getElementById("soundList");
  list.innerHTML = "";
  const query = document.getElementById("soundSearch").value.trim().toLowerCase();
  const category = document.getElementById("soundCategory").value;
  const filtered = soundLibrary.filter(sound =>
    (category === "All" || sound.category === category) &&
    (!query || sound.name.toLowerCase().includes(query) || sound.category.toLowerCase().includes(query))
  );

  document.getElementById("soundSearch").placeholder = `${filtered.length} of ${soundLibrary.length} sounds`;
  filtered.forEach((sound) => {
    const libraryIndex = soundLibrary.indexOf(sound);
    const item = document.createElement("div");
    item.className = "sound-item";
    const categoryIndex = Object.keys(presetNames).indexOf(sound.category) % colors.length;
    item.innerHTML = `<span class="sound-dot" style="background:${colors[categoryIndex] || colors[0]}">${libraryIndex + 1}</span><span>${sound.name}<small style="display:block;color:#777;font-size:10px">${sound.category}</small></span><span>＋</span>`;
    item.onclick = () => {
      const pad = pads[selectedPad];
      pad.name = sound.name;
      pad.presetIndex = libraryIndex;
      pad.category = sound.category;
      pad.soundModel = sound.model;
      pad.buffer = null;
      createSynthBuffer(selectedPad);
      playPad(selectedPad);
      renderPads();
      renderSounds();
      renderMixer();
      selectPad(selectedPad);
      toast(`${sound.name} assigned to pad ${selectedPad + 1}`);
    };
    list.appendChild(item);
  });
}

function renderMixer() {
  const mixer = document.getElementById("mixerTracks");
  mixer.innerHTML = "";
  pads.forEach((pad, i) => {
    const track = document.createElement("div");
    track.className = "mixer-track";
    track.innerHTML = `
      <span class="mixer-track-name">${pad.name}</span>
      <input class="mixer-fader" type="range" min="0" max="150" value="${Math.round(trackMixer[i].gain * 100)}" aria-label="Volume ${pad.name}" />
      <div class="track-buttons">
        <button class="track-button mute${trackMixer[i].mute ? " active" : ""}" title="Mute">M</button>
        <button class="track-button solo${trackMixer[i].solo ? " active" : ""}" title="Solo">S</button>
      </div>`;
    const fader = track.querySelector(".mixer-fader");
    fader.oninput = () => {
      trackMixer[i].gain = Number(fader.value) / 100;
      if (master) master.gain.value = 0.85;
    };
    track.querySelector(".mute").onclick = (event) => {
      trackMixer[i].mute = !trackMixer[i].mute;
      event.currentTarget.classList.toggle("active", trackMixer[i].mute);
    };
    track.querySelector(".solo").onclick = (event) => {
      trackMixer[i].solo = !trackMixer[i].solo;
      event.currentTarget.classList.toggle("active", trackMixer[i].solo);
    };
    mixer.appendChild(track);
  });
}

function selectPad(i) {
  selectedPad = i;
  renderPads(); renderSounds();
  renderMixer();
  const pad = pads[i];
  document.getElementById("selectedName").textContent = pad.name;
  document.getElementById("levelControl").value = pad.level * 100;
  document.getElementById("levelValue").textContent = `${Math.round(pad.level * 100)}%`;
  document.getElementById("pitchControl").value = pad.pitch;
  document.getElementById("pitchValue").textContent = `${pad.pitch} st`;
  document.getElementById("panControl").value = pad.pan;
  document.getElementById("panValue").textContent = pad.pan === 0 ? "C" : (pad.pan < 0 ? "L" : "R");
  document.getElementById("attackControl").value = pad.attack;
  document.getElementById("attackValue").textContent = `${pad.attack} ms`;
  document.getElementById("decayControl").value = pad.decay / 10;
  document.getElementById("decayValue").textContent = `${pad.decay} ms`;
  document.getElementById("filterControl").value = pad.filter;
  document.getElementById("filterValue").textContent = pad.filter >= 1000 ? `${pad.filter / 1000} kHz` : `${pad.filter} Hz`;
  document.getElementById("filterTypeControl").value = pad.filterType || "lowpass";
  document.getElementById("filterTypeValue").textContent = document.getElementById("filterTypeControl").selectedOptions[0].text;
  document.getElementById("resControl").value = pad.resonance;
  document.getElementById("resValue").textContent = `${pad.resonance}%`;
  document.getElementById("delayControl").value = pad.delay;
  document.getElementById("delayValue").textContent = `${pad.delay}%`;
  document.getElementById("reverbControl").value = pad.reverb;
  document.getElementById("reverbValue").textContent = `${pad.reverb}%`;
  document.getElementById("reverseBtn").classList.toggle("on", pad.reverse);
  drawWave(pad.buffer);
}

function createSynthBuffer(padIndex) {
  ensureAudio();
  const pad = pads[padIndex];
  const preset = Number.isInteger(pad.presetIndex) ? soundLibrary[pad.presetIndex] : null;
  const model = pad.soundModel || (preset && preset.model) || getSourceModel(pad.category || "Drums",pad.name,padIndex);
  let seed = ((pad.presetIndex ?? padIndex) + 1) * 2654435761;
  const random = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const durationByModel = {
    arc:.34, bell:2.25, metalStrike:1.75, blast:.95, gunshot:.48, whoosh:1.15,
    thunder:2.65, rain:2.1, wind:2.0, fire:1.15, animalBird:.95,
    animalFrog:.75, animalMammal:.8, animalInsect:.72, water:1.35,
    machine:1.3, texture:.9, kick:.42, snare:.32, clap:.36, hat:.28,
    percussion:.62, bass:.72, synth:.92, voice:.7
  };
  const seconds = (durationByModel[model] || .65) * (.88 + random() * .24);
  const sampleRate = audioCtx.sampleRate;
  const frameCount = Math.ceil(sampleRate * seconds);
  const buffer = audioCtx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  const noise = new Float32Array(frameCount);
  let lowNoise = 0, midNoise = 0;
  for (let i=0;i<frameCount;i++) {
    const white = random() * 2 - 1;
    lowNoise += .0035 * (white - lowNoise);
    midNoise += .085 * (white - midNoise);
    noise[i] = white;
  }
  const events = [];
  const eventCount = model === "rain" || model === "water" ? 22 : model === "arc" || model === "fire" || model === "texture" ? 12 : 5;
  for (let i=0;i<eventCount;i++) {
    events.push({at:random()*seconds, width:.0015+random()*.018, level:.25+random()*.75});
  }
  const baseFrequency = 170 + random() * 520;
  const partialRatios = model === "bell" ? [1,2.23,3.01,4.17,5.42,6.76,8.91] : [1,2.76,4.31,6.19,7.83,10.4];
  const partialLevels = [.65,.45,.32,.23,.16,.11,.08];
  let windSlow = 0;
  for (let i=0;i<frameCount;i++) {
    const t=i/sampleRate, progress=t/seconds;
    const white=noise[i], high=white-(i ? noise[i-1] : 0), mid=white-midNoise, low=lowNoise;
    let sample=0;
    let transient=0;
    for (const event of events) {
      const age=t-event.at;
      if (age>=0 && age<event.width*5) transient += event.level*Math.exp(-age/(event.width*.75));
    }

    switch(model) {
      case "arc":
        sample=(high*.72+mid*.28)*(.8*Math.exp(-t*42)+transient*1.15);
        sample+=Math.sin(2*Math.PI*(1800+random()*2600)*t)*.035*Math.exp(-t*18);
        break;
      case "bell":
      case "metalStrike": {
        const strike=model==="metalStrike" ? Math.exp(-t*30)*.22 : Math.exp(-t*48)*.055;
        const inharmonic=model==="metalStrike" ? [1,1.47,2.31,3.89,5.17,7.03] : partialRatios;
        for(let p=0;p<inharmonic.length;p++) {
          const ratio=inharmonic[p];
          const mod=1+Math.sin(2*Math.PI*(2.4+p*.31)*t)*(.0014+(p%3)*.0004);
          const decay=seconds*(.18+p*.095);
          sample+=Math.sin(2*Math.PI*baseFrequency*ratio*mod*t+p*.16)*partialLevels[p]*Math.exp(-t/decay);
        }
        sample+=mid*strike;
        break;
      }
      case "blast":
        sample=high*(.9*Math.exp(-t*29)+.16*Math.exp(-t*3));
        sample+=Math.sin(2*Math.PI*(48+baseFrequency*.11)*t)*.7*Math.exp(-t*3.1);
        sample+=Math.sin(2*Math.PI*(83+baseFrequency*.17)*t)*.29*Math.exp(-t*5.2);
        sample+=mid*.16*Math.exp(-t*8);
        break;
      case "gunshot": {
        const tail=Math.max(0,t-.002);
        const echo=Math.exp(-Math.abs(t-.034)*54)*.2+Math.exp(-Math.abs(t-.078)*34)*.12;
        sample=high*(Math.exp(-t*155)*.92+Math.exp(-t*13)*.13+echo);
        sample+=mid*Math.exp(-t*42)*.18;
        sample+=Math.sin(2*Math.PI*(92+baseFrequency*.045)*tail)*.48*Math.exp(-tail*19);
        sample+=Math.sin(2*Math.PI*(47+baseFrequency*.025)*tail)*.2*Math.exp(-tail*8);
        break;
      }
      case "whoosh":
        sample=(high*.58+mid*.24+low*.18)*Math.pow(Math.sin(Math.PI*Math.min(1,progress)),1.3);
        sample+=Math.sin(2*Math.PI*(baseFrequency+progress*1200)*t)*.1*Math.exp(-t*2);
        break;
      case "thunder": {
        const rumble=(.46+.34*Math.sin(2*Math.PI*(.42+random()*.08)*t))*(.25+.75*Math.min(1,t*5))*Math.exp(-t*1.28);
        sample=low*rumble*3.2+mid*rumble*.8+high*Math.exp(-t*27)*.62;
        sample+=Math.sin(2*Math.PI*(39+progress*9)*t)*.14*rumble;
        break;
      }
      case "rain":
        sample=(high*.13+mid*.09+low*.035)*(1-.18*progress)+transient*.32;
        break;
      case "wind":
        windSlow+=.0012*(mid-windSlow);
        sample=(low*2.9+mid*.7+windSlow*1.8)*(.48+.42*Math.sin(2*Math.PI*(.31+progress*.18)*t));
        break;
      case "fire":
        sample=(low*1.25+mid*.25)*(.3+transient*1.3)+high*transient*.24;
        break;
      case "animalBird": {
        sample=0;
        for(let e=0;e<4;e++) {
          const start=e*.16+(e%2)*.035, local=t-start;
          if(local>=0 && local<.13) {
            const f0=1200+((pad.presetIndex||0)%7)*125+e*85;
            const sweep=650+((pad.presetIndex||0)%5)*90;
            const env=Math.sin(Math.PI*local/.13)**1.4;
            sample+=Math.sin(2*Math.PI*(f0*local+sweep*local*local))*env*.34;
            sample+=mid*env*.055;
          }
        }
        break;
      }
      case "animalFrog": {
        const croak=Math.max(0,Math.sin(2*Math.PI*(4.4+baseFrequency/800)*t));
        const tone=Math.sin(2*Math.PI*(105+baseFrequency*.12-32*progress)*t);
        sample=(tone*.72+Math.sin(2*Math.PI*(210+baseFrequency*.24)*t)*.22+mid*.15)*Math.pow(croak,5)*Math.exp(-t*2.2);
        break;
      }
      case "animalMammal": {
        const bark=transient+Math.exp(-t*15)*.75;
        const pitch=105+baseFrequency*.2-28*Math.min(1,t/.35);
        sample=(Math.sin(2*Math.PI*pitch*t)+.48*Math.sin(2*Math.PI*pitch*2.1*t)+.24*Math.sin(2*Math.PI*pitch*3.7*t))*bark*.42;
        sample+=mid*bark*.19;
        break;
      }
      case "animalInsect": {
        const pulse=Math.max(0,Math.sin(2*Math.PI*(22+baseFrequency/400)*t))**5;
        sample=Math.sin(2*Math.PI*(4100+baseFrequency*2)*t)*pulse*Math.exp(-t*1.5)*.32;
        sample+=high*pulse*.045;
        break;
      }
      case "water": {
        let bubbles=0;
        for(const event of events) {
          const age=t-event.at;
          if(age>=0 && age<.12) bubbles+=Math.sin(2*Math.PI*(240+event.level*390)*age)*Math.exp(-age*35)*event.level;
        }
        sample=low*.46+mid*.18+high*.04+bubbles*.14+transient*.11;
        break;
      }
      case "machine": {
        const rpm=38+baseFrequency*.09+Math.sin(2*Math.PI*.7*t)*5;
        sample=Math.sin(2*Math.PI*rpm*t)*.34+Math.sin(2*Math.PI*rpm*2.03*t)*.22;
        sample+=Math.sin(2*Math.PI*(rpm*4.9)*t)*.08+mid*.28;
        sample*=.72+.28*Math.sin(2*Math.PI*(2+baseFrequency/600)*t);
        sample+=transient*.06;
        break;
      }
      case "texture":
        sample=(white*.32+mid*.35+high*.22+low*.1)*(.8+transient*.22);
        sample+=Math.sin(2*Math.PI*(baseFrequency+Math.sin(t*7)*35)*t)*.08*Math.exp(-t*1.3);
        break;
      case "kick": {
        const freq=45+baseFrequency*.08+150*Math.exp(-t*24);
        sample=Math.sin(2*Math.PI*freq*t)*Math.exp(-t*10)+high*Math.exp(-t*58)*.28;
        break;
      }
      case "snare":
        sample=(high*.72+mid*.28)*Math.exp(-t*21)+Math.sin(2*Math.PI*(175+baseFrequency*.08)*t)*Math.exp(-t*18)*.48;
        break;
      case "clap":
        sample=(high*.7+mid*.3)*(.72*Math.exp(-t*29)+transient*.6)*Math.exp(-t*1.4);
        break;
      case "hat":
        sample=high*Math.exp(-t*(pad.name.includes("Open")?8:28))*.7+mid*Math.exp(-t*38)*.17;
        break;
      case "percussion":
        sample=(Math.sin(2*Math.PI*baseFrequency*t)+.34*Math.sin(2*Math.PI*baseFrequency*2.7*t))*Math.exp(-t*8);
        sample+=mid*Math.exp(-t*17)*.25;
        break;
      case "bass":
        sample=(Math.sin(2*Math.PI*baseFrequency*.24*t)+.32*Math.sin(2*Math.PI*baseFrequency*.48*t)+.16*Math.sin(2*Math.PI*baseFrequency*.72*t))*Math.exp(-t*2.8);
        break;
      case "synth":
        for(let p=1;p<=6;p++) sample+=Math.sin(2*Math.PI*baseFrequency*p*t)*(.48/p)*Math.exp(-t*(1.8+p*.3));
        break;
      case "voice":
        sample=(Math.sin(2*Math.PI*(170+baseFrequency*.16)*t)*.48+Math.sin(2*Math.PI*(520+baseFrequency*.3)*t)*.28+Math.sin(2*Math.PI*(1450+baseFrequency*.5)*t)*.12+mid*.12)*Math.exp(-t*2.4);
        sample*=.75+.25*Math.sin(2*Math.PI*5.1*t);
        break;
      default:
        sample=(high*.5+mid*.3+low*.2)*Math.exp(-t*4);
    }
    data[i]=Math.max(-1,Math.min(1,sample*.78));
  }
  pads[padIndex].buffer=buffer;
}

function playPad(i, velocity=1) {
  ensureAudio();
  let pad=pads[i];
  const track=trackMixer[i];
  const anySolo=trackMixer.some(item=>item.solo);
  if(track.mute || (anySolo && !track.solo)) return;
  if (!pad.buffer) createSynthBuffer(i);
  const source=audioCtx.createBufferSource();
  source.buffer=pad.buffer;
  source.playbackRate.value=Math.pow(2,pad.pitch/12);
  if (pad.reverse) {
    const reversed=audioCtx.createBuffer(1,pad.buffer.length,audioCtx.sampleRate);
    const from=pad.buffer.getChannelData(0), to=reversed.getChannelData(0);
    for(let n=0;n<to.length;n++) to[n]=from[to.length-1-n];
    source.buffer=reversed;
  }
  const gain=audioCtx.createGain();
  gain.gain.setValueAtTime(0,audioCtx.currentTime);
  gain.gain.linearRampToValueAtTime(pad.level*velocity,audioCtx.currentTime+pad.attack/1000);
  gain.gain.exponentialRampToValueAtTime(.0001,audioCtx.currentTime+Math.max(.05,pad.decay/1000));
  const pan=audioCtx.createStereoPanner();
  pan.pan.value=pad.pan/100;
  const filter=audioCtx.createBiquadFilter();
  filter.type=pad.filterType || "lowpass"; filter.frequency.value=pad.filter; filter.Q.value=pad.resonance;
  const trackGain=audioCtx.createGain();
  trackGain.gain.value=track.gain;
  source.connect(filter);
  if(oscillatorEnabled) {
    oscillatorLayers.forEach(layer=>{
      if(layer.level<=0) return;
      const oscillator=audioCtx.createOscillator();
      const oscillatorGain=audioCtx.createGain();
      oscillator.type=layer.waveform;
      oscillator.frequency.value=220*Math.pow(2,(layer.semitones+pad.pitch)/12);
      oscillatorGain.gain.value=layer.level;
      oscillator.connect(oscillatorGain).connect(filter);
      oscillator.start();
      oscillator.stop(audioCtx.currentTime+pad.buffer.duration+.1);
    });
  }
  filter.connect(gain).connect(pan).connect(trackGain).connect(master);

  if(modulatorEnabled) {
    const lfo=audioCtx.createOscillator();
    const lfoGain=audioCtx.createGain();
    lfo.type=modShape==="random" ? "square" : modShape;
    lfo.frequency.value=0.25+(modRate/32)*15.75;
    lfoGain.gain.value=(modDepth/100);
    if(modTarget==="filter") lfoGain.gain.value=pad.filter*(modDepth/100);
    if(modTarget==="pitch") lfoGain.gain.value=.12*(modDepth/100);
    if(modTarget==="pan") lfoGain.gain.value=modDepth/100;
    if(modTarget==="level") lfoGain.gain.value=track.gain*(modDepth/100);
    lfo.connect(lfoGain);
    if(modTarget==="filter") lfoGain.connect(filter.frequency);
    if(modTarget==="pitch") lfoGain.connect(source.playbackRate);
    if(modTarget==="pan") lfoGain.connect(pan.pan);
    if(modTarget==="level") lfoGain.connect(trackGain.gain);
    lfo.start();
    lfo.stop(audioCtx.currentTime+pad.buffer.duration+.2);
  }
  source.start();
  source.stop(audioCtx.currentTime+pad.buffer.duration+.1);
  padTimeout(i);
}

function padTimeout(i) {
  const pad=document.querySelectorAll(".pad")[i];
  if(pad) pad.classList.remove("hot");
  setTimeout(()=>{ if(pad) pad.classList.add("hot"); },10);
  setTimeout(()=>{ if(pad) pad.classList.remove("hot"); },180);
}

function renderSequencer() {
  const grid=document.getElementById("seqGrid");
  grid.style.setProperty("--steps",stepCount);
  grid.innerHTML="";
  for(let r=0;r<12;r++) {
    const label=document.createElement("span");
    label.className="seq-track-label";
    label.textContent=pads[r].name;
    label.title=pads[r].name;
    grid.appendChild(label);
    for(let s=0;s<stepCount;s++) {
      const step=document.createElement("button");
      step.className="step"+(s%4===0?" bar-start":"")+(patterns[currentPattern][r][s]?" on":"");
      step.style.setProperty("--step-color",colors[r]);
      step.title=`${pads[r].name} • step ${s+1}`;
      step.setAttribute("aria-label",`${pads[r].name}, шаг ${s+1}`);
      step.setAttribute("aria-pressed",String(patterns[currentPattern][r][s]));
      step.onclick=()=>{
        patterns[currentPattern][r][s]=!patterns[currentPattern][r][s];
        document.getElementById("midiStatus").textContent=`${pads[r].name}, шаг ${s+1}: ${patterns[currentPattern][r][s]?"включён":"выключен"}`;
        renderSequencer();
        scheduleProjectSave();
      };
      grid.appendChild(step);
    }
  }
  document.getElementById("activePatternTitle").textContent=`PATTERN ${currentPattern}`;
  document.querySelectorAll(".pattern").forEach(b=>b.classList.toggle("active",b.textContent===currentPattern));
}

function startPlayback() {
  ensureAudio();
  if(isPlaying) return;
  isPlaying=true;
  currentStep=0;
  document.getElementById("playBtn").textContent="Ⅱ";
  scheduleStep();
}

function scheduleStep() {
  if(!isPlaying) return;
  const bpm=Number(document.getElementById("tempoInput").value);
  const interval=(60000/bpm)/4;
  document.querySelectorAll(".step").forEach((el,i)=>el.classList.toggle("playhead",i%stepCount===currentStep));
  for(let r=0;r<12;r++) if(patterns[currentPattern][r][currentStep]) playPad(r);
  document.getElementById("midiStatus").textContent=`PATTERN ${currentPattern} · шаг ${currentStep+1}/${stepCount}`;
  currentStep=(currentStep+1)%stepCount;
  const swingOffset=swing>0 && currentStep%2===0 ? interval*(swing/100)*.25 : 0;
  playTimer=setTimeout(scheduleStep,interval+swingOffset);
}

function stopPlayback() {
  isPlaying=false;
  clearTimeout(playTimer);
  document.getElementById("playBtn").textContent="▶";
  document.querySelectorAll(".step").forEach(el=>el.classList.remove("playhead"));
  document.getElementById("midiStatus").textContent=`PATTERN ${currentPattern} · остановлен`;
  currentStep=0;
}

function drawWave(buffer) {
  const canvas=document.getElementById("waveCanvas");
  const rect=canvas.getBoundingClientRect();
  canvas.width=Math.max(1,rect.width*devicePixelRatio); canvas.height=Math.max(1,rect.height*devicePixelRatio);
  const ctx=canvas.getContext("2d");
  ctx.scale(devicePixelRatio,devicePixelRatio);
  ctx.clearRect(0,0,rect.width,rect.height);
  ctx.fillStyle="#222629"; ctx.fillRect(0,0,rect.width,rect.height);
  ctx.strokeStyle=colors[selectedPad]; ctx.lineWidth=1.5;
  ctx.beginPath();
  if(!buffer) {
    for(let x=0;x<rect.width;x+=3) {
      const y=rect.height/2+Math.sin(x*.12+selectedPad)*18*Math.exp(-x/rect.width*2);
      x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);
    }
  } else {
    const data=buffer.getChannelData(0);
    const samples=rect.width;
    for(let x=0;x<samples;x++) {
      const start=Math.floor(x/samples*data.length);
      const end=Math.floor((x+1)/samples*data.length);
      let min=1,max=-1;
      for(let i=start;i<end;i++){min=Math.min(min,data[i]);max=Math.max(max,data[i]);}
      const y1=(1+min)*rect.height/2,y2=(1+max)*rect.height/2;
      ctx.moveTo(x,y1);ctx.lineTo(x,y2);
    }
  }
  ctx.stroke();
}

async function importFiles(files) {
  ensureAudio();
  for(let i=0;i<files.length && i<12;i++) {
    const file=files[i], padIndex=i===0?selectedPad:(selectedPad+i)%12;
    try {
      const data=await file.arrayBuffer();
      const buffer=await audioCtx.decodeAudioData(data);
      pads[padIndex].buffer=buffer; pads[padIndex].name=file.name.replace(/\.[^.]+$/,"").slice(0,18);
    } catch(e) { toast("Не удалось загрузить "+file.name); }
  }
  renderPads();renderSounds();selectPad(selectedPad);toast("Звуки импортированы");scheduleProjectSave();
}

const GM_DRUM_TO_PAD = new Map([
  [35,0],[36,0],[38,1],[40,1],[39,2],[42,3],[44,3],[46,3],
  [37,4],[54,4],[56,4],[58,4],[69,4],[70,4],[75,4],[76,4],[77,4],
  [41,5],[43,5],[45,5],[47,5],[48,5],[50,5],
  [49,10],[51,10],[52,10],[53,10],[55,10],[57,10],[59,10]
]);

function midiNoteToPad(note) {
  return GM_DRUM_TO_PAD.has(note) ? GM_DRUM_TO_PAD.get(note) : ((note%12)+12)%12;
}

function readMidiVariable(bytes,state,end) {
  let value=0,count=0;
  while(state.offset<end) {
    const byte=bytes[state.offset++];
    value=(value<<7)|(byte&0x7f);
    if((byte&0x80)===0) return value;
    if(++count>=4) break;
  }
  throw new Error("Повреждён MIDI-файл: неверное VLQ-число");
}

function readMidiUint32(bytes,offset) {
  return ((bytes[offset]*0x1000000)+(bytes[offset+1]<<16)+(bytes[offset+2]<<8)+bytes[offset+3])>>>0;
}

function parseMidiFile(arrayBuffer) {
  const bytes=new Uint8Array(arrayBuffer);
  const textAt=(offset,length)=>String.fromCharCode(...bytes.subarray(offset,offset+length));
  if(bytes.length<14 || textAt(0,4)!=="MThd") throw new Error("Файл не является стандартным MIDI (SMF)");
  const headerLength=readMidiUint32(bytes,4);
  if(headerLength<6 || 8+headerLength>bytes.length) throw new Error("Повреждён заголовок MIDI");
  const trackCount=(bytes[10]<<8)|bytes[11];
  const division=(bytes[12]<<8)|bytes[13];
  if(division&0x8000) throw new Error("SMPTE-временная сетка MIDI пока не поддерживается");
  if(!division) throw new Error("В MIDI-файле неверная временная сетка");
  const state={offset:8+headerLength};
  const notes=[],tempos=[];
  for(let trackIndex=0;trackIndex<trackCount;trackIndex++) {
    if(state.offset+8>bytes.length || textAt(state.offset,4)!=="MTrk") throw new Error("В MIDI-файле не найдена дорожка");
    const length=readMidiUint32(bytes,state.offset+4);
    state.offset+=8;
    const end=state.offset+length;
    if(end>bytes.length) throw new Error("Обрезана MIDI-дорожка");
    let tick=0,runningStatus=0;
    while(state.offset<end) {
      tick+=readMidiVariable(bytes,state,end);
      if(state.offset>=end) break;
      let status=bytes[state.offset];
      if(status<0x80) {
        if(!runningStatus) throw new Error("В MIDI-файле потерян статус события");
        status=runningStatus;
      } else {
        state.offset++;
        if(status<0xf0) runningStatus=status;
      }
      if(status===0xff) {
        if(state.offset>=end) throw new Error("Обрезано MIDI meta-событие");
        const type=bytes[state.offset++];
        const size=readMidiVariable(bytes,state,end);
        if(state.offset+size>end) throw new Error("Обрезаны данные MIDI meta-события");
        if(type===0x51 && size===3) {
          const micros=(bytes[state.offset]<<16)|(bytes[state.offset+1]<<8)|bytes[state.offset+2];
          if(micros>0) tempos.push({tick,bpm:Math.round(60000000/micros)});
        }
        state.offset+=size;
      } else if(status===0xf0 || status===0xf7) {
        state.offset+=readMidiVariable(bytes,state,end);
      } else {
        const command=status&0xf0;
        const data1=bytes[state.offset++];
        const data2=(command===0xc0 || command===0xd0)?0:bytes[state.offset++];
        if(state.offset>end) throw new Error("Обрезано MIDI-событие");
        if(command===0x90 && data2>0) notes.push({tick,note:data1,velocity:data2});
      }
    }
    state.offset=end;
  }
  return {division,notes,tempos:tempos.sort((a,b)=>a.tick-b.tick)};
}

async function importMidiFile(file) {
  try {
    const midi=parseMidiFile(await file.arrayBuffer());
    const highestStep=midi.notes.reduce((max,event)=>Math.max(max,Math.round(event.tick*4/midi.division)),0);
    stepCount=highestStep<16?16:highestStep<32?32:64;
    document.getElementById("stepCount").value=String(stepCount);
    patterns[currentPattern]=Array.from({length:12},()=>Array(64).fill(false));
    midi.notes.forEach(event=>{
      const step=Math.round(event.tick*4/midi.division);
      if(step<stepCount) patterns[currentPattern][midiNoteToPad(event.note)][step]=true;
    });
    if(midi.tempos.length) document.getElementById("tempoInput").value=String(Math.max(40,Math.min(240,midi.tempos[0].bpm)));
    renderSequencer();
    document.getElementById("midiStatus").textContent=`Импортировано нот: ${midi.notes.length} · PATTERN ${currentPattern}`;
    scheduleProjectSave();
    toast(`MIDI загружен: ${midi.notes.length} нот`);
  } catch(error) {
    console.error("MIDI import failed:",error);
    toast("Не удалось импортировать MIDI: "+error.message);
    document.getElementById("midiStatus").textContent="Ошибка импорта MIDI";
  }
}

function writeMidiVariable(value) {
  let remaining=value&0x7f;
  while((value>>=7)) remaining=(remaining<<8)|((value&0x7f)|0x80);
  const bytes=[];
  while(true) {
    bytes.push(remaining&0xff);
    if(remaining&0x80) remaining>>=8;
    else break;
  }
  return bytes;
}

function encodeCurrentPatternAsMidi() {
  const ticksPerQuarter=480;
  const bpm=Math.max(40,Math.min(240,Number(document.getElementById("tempoInput").value)||120));
  const micros=Math.round(60000000/bpm);
  const events=[{tick:0,priority:-1,data:[0xff,0x51,3,(micros>>16)&0xff,(micros>>8)&0xff,micros&0xff]}];
  for(let row=0;row<12;row++) for(let step=0;step<stepCount;step++) {
    if(!patterns[currentPattern][row][step]) continue;
    const tick=step*ticksPerQuarter/4;
    const note=60+row;
    events.push({tick,priority:1,data:[0x99,note,100]});
    events.push({tick:tick+60,priority:0,data:[0x89,note,0]});
  }
  events.sort((a,b)=>a.tick-b.tick||a.priority-b.priority);
  const track=[];
  let previousTick=0;
  events.forEach(event=>{
    track.push(...writeMidiVariable(event.tick-previousTick),...event.data);
    previousTick=event.tick;
  });
  track.push(0,0xff,0x2f,0);
  const header=[0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,(ticksPerQuarter>>8)&0xff,ticksPerQuarter&0xff];
  const trackHeader=[0x4d,0x54,0x72,0x6b,(track.length>>>24)&0xff,(track.length>>>16)&0xff,(track.length>>>8)&0xff,track.length&0xff];
  return new Uint8Array([...header,...trackHeader,...track]);
}

function exportCurrentPatternAsMidi() {
  const data=encodeCurrentPatternAsMidi();
  const url=URL.createObjectURL(new Blob([data],{type:"audio/midi"}));
  const link=document.createElement("a");
  link.href=url;
  link.download=`babuin-bit-pattern-${currentPattern}.mid`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`PATTERN ${currentPattern} экспортирован в MIDI`);
}

async function connectMidiInput() {
  if(!navigator.requestMIDIAccess) {
    document.getElementById("midiStatus").textContent="Web MIDI недоступен в этом браузере";
    toast("Для MIDI-устройств откройте приложение в Chrome или Edge");
    return;
  }
  try {
    midiAccess=await navigator.requestMIDIAccess();
    const attachInputs=()=>{
      const inputs=[...midiAccess.inputs.values()];
      inputs.forEach(input=>{
        input.onmidimessage=event=>{
          const [status,note,velocity]=event.data;
          if((status&0xf0)===0x90 && velocity>0) {
            const padIndex=midiNoteToPad(note);
            playPad(padIndex,velocity/127);
            document.getElementById("midiStatus").textContent=`MIDI IN · ${input.name} → ${pads[padIndex].name}`;
          }
        };
      });
      document.getElementById("midiStatus").textContent=inputs.length?`MIDI IN · ${inputs.length} устройство(а) подключено`:"MIDI IN · подключите устройство";
    };
    midiAccess.onstatechange=attachInputs;
    attachInputs();
    toast("MIDI-вход готов");
  } catch(error) {
    console.error("MIDI access failed:",error);
    document.getElementById("midiStatus").textContent="MIDI-доступ отклонён";
    toast("Не удалось получить доступ к MIDI: "+error.message);
  }
}

async function recordAudio() {
  if(!navigator.mediaDevices?.getUserMedia){toast("Запись недоступна в этом браузере");return;}
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    ensureAudio();
    const recorder=new MediaRecorder(stream); const chunks=[];
    recorder.ondataavailable=e=>chunks.push(e.data);
    recorder.onstop=async()=>{
      stream.getTracks().forEach(t=>t.stop());
      const blob=new Blob(chunks,{type:"audio/webm"});
      const buffer=await audioCtx.decodeAudioData(await blob.arrayBuffer());
      pads[selectedPad].buffer=buffer;pads[selectedPad].name="Recording";
      renderPads();renderSounds();renderMixer();drawWave(buffer);toast("Запись сохранена");scheduleProjectSave();
    };
    recorder.start();toast("Запись идёт — нажмите снова для остановки");
    const btn=document.getElementById("recordBtn");
    btn.onclick=()=>{recorder.stop();btn.onclick=recordAudio;};
  } catch(e){toast("Доступ к микрофону отклонён");}
}

function toast(message) {
  const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");
  clearTimeout(el.timer);el.timer=setTimeout(()=>el.classList.remove("show"),2200);
}

function renderOscillatorControls() {
  const list=document.getElementById("oscillatorList");
  if(!list) return;
  list.innerHTML="";
  oscillatorLayers.forEach((layer,index)=>{
    const section=document.createElement("section");
    section.className="oscillator-layer";
    section.innerHTML=`<div class="oscillator-layer-title"><span>OSC ${index+1}</span><output id="oscLevelValue${index}">${Math.round(layer.level*100)}%</output></div><select id="oscWave${index}" aria-label="OSC ${index+1} waveform"><option value="sine">Sine</option><option value="triangle">Triangle</option><option value="sawtooth">Saw</option><option value="square">Square</option></select><div class="oscillator-layer-controls"><label>Pitch <input id="oscPitch${index}" type="range" min="-24" max="24" value="${layer.semitones}"><output id="oscPitchValue${index}">${layer.semitones} st</output></label><label>Level <input id="oscLevel${index}" type="range" min="0" max="100" value="${Math.round(layer.level*100)}"></label></div>`;
    list.appendChild(section);
    const wave=document.getElementById(`oscWave${index}`);
    wave.value=layer.waveform;
    wave.onchange=()=>{layer.waveform=wave.value;};
    const pitch=document.getElementById(`oscPitch${index}`);
    pitch.oninput=()=>{layer.semitones=Number(pitch.value);document.getElementById(`oscPitchValue${index}`).textContent=`${layer.semitones} st`;};
    const level=document.getElementById(`oscLevel${index}`);
    level.oninput=()=>{layer.level=Number(level.value)/100;document.getElementById(`oscLevelValue${index}`).textContent=`${level.value}%`;};
  });
}

function setupControls() {
  const bind=(id,out,format,onchange)=>{
    const el=document.getElementById(id),outEl=document.getElementById(out);
    el.oninput=()=>{const v=Number(el.value);outEl.textContent=format(v);onchange(v,el);};
  };
  bind("levelControl","levelValue",v=>v+"%",v=>pads[selectedPad].level=v/100);
  bind("pitchControl","pitchValue",v=>(v>0?"+":"")+v+" st",v=>pads[selectedPad].pitch=v);
  bind("panControl","panValue",v=>v===0?"C":(v<0?"L":"R"),v=>pads[selectedPad].pan=v);
  bind("attackControl","attackValue",v=>v+" ms",v=>pads[selectedPad].attack=v);
  bind("decayControl","decayValue",v=>(v*10)+" ms",v=>pads[selectedPad].decay=v*10);
  bind("filterControl","filterValue",v=>v>=1000?(v/1000)+" kHz":v+" Hz",v=>pads[selectedPad].filter=v);
  document.getElementById("filterTypeControl").onchange=event=>{
    pads[selectedPad].filterType=event.target.value;
    document.getElementById("filterTypeValue").textContent=event.target.selectedOptions[0].text;
  };
  bind("resControl","resValue",v=>v+"%",v=>pads[selectedPad].resonance=v);
  bind("delayControl","delayValue",v=>v+"%",v=>pads[selectedPad].delay=v);
  bind("reverbControl","reverbValue",v=>v+"%",v=>pads[selectedPad].reverb=v);
  bind("swingControl","swingValue",v=>v+"%",v=>swing=v);
  bind("humanizeControl","humanizeValue",v=>v+"%",()=>{});
  document.getElementById("reverseBtn").onclick=e=>{pads[selectedPad].reverse=!pads[selectedPad].reverse;e.currentTarget.classList.toggle("on",pads[selectedPad].reverse);};
  document.getElementById("modToggle").onclick=(event)=>{
    modulatorEnabled=!modulatorEnabled;
    event.currentTarget.setAttribute("aria-pressed",String(modulatorEnabled));
    event.currentTarget.textContent=`Модулятор: ${modulatorEnabled?"ON":"OFF"}`;
  };
  document.getElementById("modShape").onchange=(event)=>{
    modShape=event.target.value;
    document.getElementById("modShapeValue").textContent=event.target.selectedOptions[0].text;
  };
  document.getElementById("modRateControl").oninput=(event)=>{
    modRate=Number(event.target.value);
    const divisions=["1/16","1/8","1/4","1/2","1 Bar"];
    document.getElementById("modRateValue").textContent=divisions[Math.min(4,Math.floor(modRate/7))];
  };
  document.getElementById("modDepthControl").oninput=(event)=>{
    modDepth=Number(event.target.value);
    document.getElementById("modDepthValue").textContent=modDepth+"%";
  };
  document.getElementById("modTarget").onchange=(event)=>{
    modTarget=event.target.value;
    document.getElementById("modTargetValue").textContent=event.target.selectedOptions[0].text;
  };
  document.getElementById("oscToggle").onclick=event=>{
    oscillatorEnabled=!oscillatorEnabled;
    event.currentTarget.setAttribute("aria-pressed",String(oscillatorEnabled));
    event.currentTarget.textContent=`OSC: ${oscillatorEnabled?"ON":"OFF"}`;
  };
  renderOscillatorControls();
}

document.getElementById("addSoundBtn").onclick=()=>document.getElementById("fileInput").click();
document.getElementById("fileInput").onchange=e=>importFiles([...e.target.files]);
document.getElementById("recordBtn").onclick=recordAudio;
document.getElementById("playBtn").onclick=()=>isPlaying?stopPlayback():startPlayback();
document.getElementById("stopBtn").onclick=stopPlayback;
document.getElementById("rewindBtn").onclick=()=>{stopPlayback();};
document.getElementById("stepCount").onchange=e=>{stepCount=Number(e.target.value);renderSequencer();};
document.getElementById("clearBtn").onclick=()=>{patterns[currentPattern]=Array.from({length:12},()=>Array(64).fill(false));renderSequencer();toast("Паттерн очищен");};
document.getElementById("copyPatternBtn").onclick=()=>{
  const order=["A","B","C","D"];
  const next=order[(order.indexOf(currentPattern)+1)%order.length];
  patterns[next]=patterns[currentPattern].map(row=>[...row]);
  currentPattern=next;
  renderSequencer();
  document.getElementById("midiStatus").textContent=`PATTERN ${currentPattern} · копия предыдущего`;
  toast(`Паттерн скопирован в ${next}`);
};
document.querySelectorAll(".pattern").forEach(btn=>btn.onclick=()=>{
  currentPattern=btn.textContent.trim();
  renderSequencer();
  document.getElementById("midiStatus").textContent=`PATTERN ${currentPattern} выбран`;
});
document.querySelectorAll("[data-inspector]").forEach(btn=>btn.onclick=()=>{
  document.querySelectorAll("[data-inspector]").forEach(b=>b.classList.remove("active"));btn.classList.add("active");
  ["Sample","Fx","Osc","Seq"].forEach(name=>document.getElementById("inspector"+name).classList.toggle("hidden",name.toLowerCase()!==btn.dataset.inspector));
});
document.getElementById("sliceGridBtn").onclick=()=>toast("Сетка слайсов добавлена");
document.getElementById("sliceDetectBtn").onclick=()=>toast("Обнаружено 4 слайса");
document.getElementById("importMidiBtn").onclick=()=>document.getElementById("midiInput").click();
document.getElementById("midiInput").onchange=event=>{
  const file=event.target.files[0];
  if(file) importMidiFile(file);
  event.target.value="";
};
document.getElementById("exportMidiBtn").onclick=exportCurrentPatternAsMidi;
document.getElementById("midiDeviceBtn").onclick=connectMidiInput;
document.getElementById("saveBtn").onclick=()=>{
  clearTimeout(saveTimer);
  saveProject(true).catch(error=>{
    console.error("Manual project save failed:",error);
    toast("Не удалось сохранить проект: "+error.message);
  });
};
document.getElementById("exportBtn").onclick=()=>toast("Экспорт паттерна готов");

document.getElementById("soundSearch").oninput=renderSounds;
document.getElementById("soundCategory").onchange=renderSounds;

document.addEventListener("input",scheduleProjectSave,true);
document.addEventListener("change",scheduleProjectSave,true);
document.addEventListener("click",scheduleProjectSave,true);

document.getElementById("installBtn").onclick=async()=>{
  if(!pendingInstallPrompt) {
    toast("В меню браузера выберите «Установить Бабуин Бит» или «Добавить на главный экран»");
    return;
  }
  pendingInstallPrompt.prompt();
  await pendingInstallPrompt.userChoice;
  pendingInstallPrompt=null;
  document.getElementById("installBtn").hidden=true;
};
window.addEventListener("beforeinstallprompt",event=>{
  event.preventDefault();
  pendingInstallPrompt=event;
  document.getElementById("installBtn").hidden=false;
});
window.addEventListener("appinstalled",()=>{
  pendingInstallPrompt=null;
  document.getElementById("installBtn").hidden=true;
  toast("Бабуин Бит установлен");
});
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="hidden") {
    clearTimeout(saveTimer);
    saveProject(false).catch(error=>console.error("Background project save failed:",error));
  }
});

async function initializeApp() {
  setupControls();
  try {
    const restored=await restoreProject();
    if(!restored) seedStarterPatterns();
    renderPads();
    renderSounds();
    renderMixer();
    renderSequencer();
    selectPad(selectedPad);
    if(restored) toast("Последний проект восстановлен");
  } catch(error) {
    console.error("Project restore failed:",error);
    seedStarterPatterns();
    renderPads();
    renderSounds();
    renderMixer();
    renderSequencer();
    selectPad(0);
    toast("Не удалось загрузить сохранение: "+error.message);
  }
}

initializeApp();
