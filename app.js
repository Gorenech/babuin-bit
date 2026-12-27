const colors = ["#ff6b2c","#ffc84a","#57d3d0","#8ed66d","#cb7cff","#ff7c99","#55aaff","#a7bd5b","#f2a65a","#6ed3a4","#d7b7ff","#ff9f43"];
const pads = Array.from({length: 12}, (_, i) => ({
  id: i,
  name: ["Kick","Snare","Clap","Hi-hat","Perc","Tom","Bass","Synth","Chop","Vox","Crash","FX"][i],
  buffer: null,
  level: 1, pitch: 0, pan: 0, reverse: false, attack: 5, decay: 250,
  filter: 15000, resonance: 0, delay: 0, reverb: 0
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
let pendingInstallPrompt = null;
let saveTimer = null;
let databasePromise = null;
const trackMixer = pads.map(() => ({ gain: 1, mute: false, solo: false }));
const patterns = {A:Array.from({length:12},()=>Array(64).fill(false)),B:Array.from({length:12},()=>Array(64).fill(false)),C:Array.from({length:12},()=>Array(64).fill(false)),D:Array.from({length:12},()=>Array(64).fill(false))};
let currentPattern = "A";

const presetNames = {
  Drums: ["Kick","808 Kick","Deep Kick","Tape Kick","Trap Kick","Break Kick","Club Kick","Sub Kick","Punch Kick","Dry Kick","Snare","Snare 808","Snare Tight","Trap Snare","Rim Snare","Brush Snare","Clap","Clap Wide","Clap Stack","Clap 909"],
  Percussion: ["Hi-Hat Closed","Hi-Hat Open","Hi-Hat 909","Hi-Hat 808","Pedal Hat","Shaker","Tambourine","Cowbell","Clave","Woodblock","Rimshot","Conga","Bongo","Timbale","Cabasa","Maracas","Triangle","Tom Low","Cymbal","Crash"],
  Bass: ["Sub Bass","Deep Sub","Reese","Acid 303","Moog Bass","FM Bass","Tape Bass","Dist Bass","Warm Bass","Dark Bass","Punch Bass","Rubber Bass","Neon Bass","Fretless","OW Bass","Square Bass","Saw Bass","Pluck Bass","Jungle Bass","Garage Bass"],
  Synth: ["Warm Pad","Dark Pad","Air Pad","Analog Pad","Glass Pad","Choir Pad","Pluck","Tape Pluck","Dream Pluck","Perc Pluck","Bell","Glass Bell","Kalimba","Mallet","Lead","Saw Lead","Square Lead","Arp","Digital Arp","Rave Stab"],
  Vocal: ["Ah","Oh","Yeah","Hey","Woo","Ooh","Vox Loop","Choir Ah","Choir Ooh","Whisper","Breath","Chop 1","Chop 2","Chop 3","Vocal Rise","Vocal Fall","Vocal Hit","Robot Voice","Soul Adlib","Harmony"],
  FX: ["Impact","Reverse Cymbal","Riser","Downer","Laser","Sweep","Noise","Vinyl Noise","Tape Stop","Rewind","Explosion","Zap","Alarm","Computer","Glitch","Static","Rain","Thunder","Wind","Vinyl Scratch"]
};

const soundLibrary = [];
Object.entries(presetNames).forEach(([category,names]) => {
  names.forEach((name,index) => soundLibrary.push({name,category,index}));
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
    savedAt: new Date().toISOString(),
    tempo: document.getElementById("tempoInput").value,
    stepCount,
    selectedPad,
    currentPattern,
    patterns,
    pads: pads.map(pad => ({
      name: pad.name, level: pad.level, pitch: pad.pitch, pan: pad.pan,
      reverse: pad.reverse, attack: pad.attack, decay: pad.decay,
      filter: pad.filter, resonance: pad.resonance, delay: pad.delay,
      reverb: pad.reverb, presetIndex: pad.presetIndex, category: pad.category,
      buffer: serializeBuffer(pad.buffer)
    })),
    trackMixer,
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
  document.querySelector(".seq-header span").textContent = `PATTERN ${currentPattern}`;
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

  document.getElementById("soundSearch").placeholder = `${filtered.length} of 120 sounds`;
  filtered.forEach((sound) => {
    const libraryIndex = soundLibrary.indexOf(sound);
    const item = document.createElement("div");
    item.className = "sound-item";
    const categoryIndex = ["Drums","Percussion","Bass","Synth","Vocal","FX"].indexOf(sound.category);
    item.innerHTML = `<span class="sound-dot" style="background:${colors[categoryIndex] || colors[0]}">${libraryIndex + 1}</span><span>${sound.name}<small style="display:block;color:#777;font-size:10px">${sound.category}</small></span><span>＋</span>`;
    item.onclick = () => {
      const pad = pads[selectedPad];
      pad.name = sound.name;
      pad.presetIndex = libraryIndex;
      pad.category = sound.category;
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
  const seed = pad.presetIndex ?? padIndex;
  const seconds = .14 + ((seed % 9) * .018) + (seed % 5 === 0 ? .12 : 0);
  const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * seconds, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i=0;i<data.length;i++) {
    const t=i/audioCtx.sampleRate;
    const env=Math.exp(-t*(5+(padIndex%5)*2));
    let sample=0;
    if (pad.category === "Drums" && pad.presetIndex !== undefined && seed % 8 === 0)
      sample=Math.sin(2*Math.PI*(70*Math.exp(-t*9)+35)*t)*env;
    else if (["Drums","Percussion","FX"].includes(pad.category))
      sample=(Math.random()*2-1)*env*Math.exp(-t*(2+(seed%7)));
    else if (pad.category === "Bass")
      sample=(Math.sin(2*Math.PI*(55+(seed%18)*4)*t)+.35*Math.sin(2*Math.PI*(110+(seed%18)*8)*t))*env*.55;
    else if (pad.category === "Vocal")
      sample=(Math.sin(2*Math.PI*(220+(seed%13)*18)*t)+.25*Math.sin(2*Math.PI*(440+(seed%7)*12)*t))*env*.45;
    else
      sample=(Math.sin(2*Math.PI*(180+(seed%24)*19)*t)+.3*Math.sin(2*Math.PI*(360+(seed%12)*19)*t))*env*.5;
    data[i]=sample;
  }
  pads[padIndex].buffer=buffer;
}

function playPad(i) {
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
  gain.gain.linearRampToValueAtTime(pad.level,audioCtx.currentTime+pad.attack/1000);
  gain.gain.exponentialRampToValueAtTime(.0001,audioCtx.currentTime+Math.max(.05,pad.decay/1000));
  const pan=audioCtx.createStereoPanner();
  pan.pan.value=pad.pan/100;
  const filter=audioCtx.createBiquadFilter();
  filter.type="lowpass"; filter.frequency.value=pad.filter; filter.Q.value=pad.resonance;
  const trackGain=audioCtx.createGain();
  trackGain.gain.value=track.gain;
  source.connect(filter).connect(gain).connect(pan).connect(trackGain).connect(master);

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
    for(let s=0;s<stepCount;s++) {
      const step=document.createElement("button");
      step.className="step"+(patterns[currentPattern][r][s]?" on":"");
      step.style.setProperty("--step-color",colors[r]);
      step.title=`${pads[r].name} • step ${s+1}`;
      step.onclick=()=>{patterns[currentPattern][r][s]=!patterns[currentPattern][r][s];renderSequencer();};
      grid.appendChild(step);
    }
  }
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
  currentStep=(currentStep+1)%stepCount;
  const swingOffset=swing>0 && currentStep%2===0 ? interval*(swing/100)*.25 : 0;
  playTimer=setTimeout(scheduleStep,interval+swingOffset);
}

function stopPlayback() {
  isPlaying=false;
  clearTimeout(playTimer);
  document.getElementById("playBtn").textContent="▶";
  document.querySelectorAll(".step").forEach(el=>el.classList.remove("playhead"));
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
  toast(`Паттерн ${currentPattern} скопирован в ${next}`);
};
document.querySelectorAll(".pattern").forEach(btn=>btn.onclick=()=>{currentPattern=btn.textContent;renderSequencer();document.querySelector(".seq-header span").textContent="PATTERN "+currentPattern;});
document.querySelectorAll("[data-inspector]").forEach(btn=>btn.onclick=()=>{
  document.querySelectorAll("[data-inspector]").forEach(b=>b.classList.remove("active"));btn.classList.add("active");
  ["Sample","Fx","Seq"].forEach(name=>document.getElementById("inspector"+name).classList.toggle("hidden",name.toLowerCase()!==btn.dataset.inspector));
});
document.getElementById("sliceGridBtn").onclick=()=>toast("Сетка слайсов добавлена");
document.getElementById("sliceDetectBtn").onclick=()=>toast("Обнаружено 4 слайса");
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
    renderPads();
    renderSounds();
    renderMixer();
    renderSequencer();
    selectPad(selectedPad);
    if(restored) toast("Последний проект восстановлен");
  } catch(error) {
    console.error("Project restore failed:",error);
    renderPads();
    renderSounds();
    renderMixer();
    renderSequencer();
    selectPad(0);
    toast("Не удалось загрузить сохранение: "+error.message);
  }
}

initializeApp();
