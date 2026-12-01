/* EFEKTIVE Captions – export
   1) Celé video: přesně snímek po snímku (WebCodecs → MP4, H.264/AAC, jinak VP9/Opus) – žádné sekání
   2) Jen titulky: průhledné PNG snímky v ZIPu (vložíš nad video v CapCutu / Premiere / DaVinci / Final Cut)
   3) Záloha pro staré prohlížeče: nahrávání v reálném čase (MediaRecorder) */
"use strict";
(function(){
const X = window.EXP = {};
const E = window.E;

// ---------- ZIP (bez komprese, PNG už je komprimované) ----------
const CRC=(()=>{ const t=new Uint32Array(256); for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; t[n]=c>>>0; } return t; })();
function crc32(u8){ let c=0xFFFFFFFF; for (let i=0;i<u8.length;i++) c=CRC[(c^u8[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
X.Zip = class {
  constructor(){ this.parts=[]; this.cd=[]; this.off=0; }
  add(name, u8){
    const nb=new TextEncoder().encode(name), crc=crc32(u8);
    const h=new DataView(new ArrayBuffer(30)); h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(8,0,true); h.setUint32(14,crc,true); h.setUint32(18,u8.length,true); h.setUint32(22,u8.length,true); h.setUint16(26,nb.length,true);
    this.parts.push(h.buffer,nb,u8);
    const c=new DataView(new ArrayBuffer(46)); c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint32(16,crc,true); c.setUint32(20,u8.length,true); c.setUint32(24,u8.length,true); c.setUint16(28,nb.length,true); c.setUint32(42,this.off,true);
    this.cd.push(c.buffer,nb); this.off+=30+nb.length+u8.length; this.n=(this.n||0)+1;
  }
  blob(){
    const size=this.cd.reduce((a,b)=>a+(b.byteLength||b.length),0);
    const e=new DataView(new ArrayBuffer(22)); e.setUint32(0,0x06054b50,true); e.setUint16(8,this.n,true); e.setUint16(10,this.n,true); e.setUint32(12,size,true); e.setUint32(16,this.off,true);
    return new Blob([...this.parts,...this.cd,e.buffer],{type:'application/zip'});
  }
};

// ---------- ZVUK: originál (nebo ticho) + zvukové efekty ----------
X.buildAudio = async (file, duration, mute, ovAudio, blobs) => {
  const RATE=48000;
  let decoded=null;
  if (!mute){ try{ decoded=await decodeVideoAudio(file); }catch(e){ console.warn('Video nemá zvuk',e); } }
  const ch=decoded?Math.min(2,decoded.numberOfChannels):2;
  const off=new OfflineAudioContext(ch,Math.ceil(duration*RATE),RATE);
  if (decoded){
    // zpomalené / zrychlené úseky jsou bez zvuku (jen se posune čas)
    if (E.clips && E.clips.length){ let o=0; for (const c of E.clips){ if (!c.a && !c.mute && E.clipSp(c)===1){ const s=off.createBufferSource(); s.buffer=decoded; s.connect(off.destination); s.start(o, c.s, c.e-c.s); } o+=E.clipDur(c); } }
    else { const s=off.createBufferSource(); s.buffer=decoded; s.connect(off.destination); s.start(0); }
  }
  // zvuk video overlayů (opakuje se dokola jako obraz overlaye)
  for (const a of (ovAudio||[])){ try{ const b=await decodeVideoAudio(a.blob);   /* iPhone: MOV/HEVC přímo dekódovat nejde → stejná cesta jako hlavní video */ const s=off.createBufferSource(); s.buffer=b; s.loop=true; s.connect(off.destination); s.start(Math.max(0,a.s), b.duration>0?((a.off||0)%b.duration):0); s.stop(Math.min(duration,a.e)); }catch(e){ console.warn('Zvuk overlaye nejde přidat',e); } }
  // vložené klipy (vlastní zvuk) a zvukové stopy (hudba ze zařízení)
  const dec={}; const get=async id=>{ if (dec[id]!==undefined) return dec[id]; dec[id]=null; const b=blobs&&blobs[id]; if (b){ try{ dec[id]=await decodeVideoAudio(b); }catch(e){ console.warn('Zvuk souboru nejde přidat',id,e); } } return dec[id]; };
  if (!mute && E.clips){ let o=0; for (const c of E.clips){ const d=E.clipDur(c); if (c.a && !c.mute && E.clipSp(c)===1){ const b=await get(c.a); if (b){ const g=off.createGain(); g.gain.value=(c.vol??100)/100; g.connect(off.destination); const s=off.createBufferSource(); s.buffer=b; s.connect(g); s.start(o, c.s, Math.min(d, Math.max(0.01,b.duration-c.s))); } } o+=d; } }
  for (const a of E.audios||[]){ if (a.s>=duration) continue; const b=await get(a.asset); if (!b) continue;
    const g=off.createGain(), v=(a.vol??100)/100, len=Math.min(a.e,duration)-a.s, fi=Math.min(a.fi||0,len/2), fo=Math.min(a.fo||0,len/2);
    g.gain.setValueAtTime(fi>0?0:v,a.s); if (fi>0) g.gain.linearRampToValueAtTime(v,a.s+fi); if (fo>0){ g.gain.setValueAtTime(v,a.s+len-fo); g.gain.linearRampToValueAtTime(0,a.s+len); }
    g.connect(off.destination); const s=off.createBufferSource(); s.buffer=b; s.connect(g); s.start(a.s, a.off||0, len); }
  const vol=E.G.sfxVol/100;
  for (const ev of E.sfxEvents()) if (ev.t<duration) E.sfxInto(off, off.destination, ev.type==='custom'?ev.t:Math.max(0,ev.t), ev.type, ev.vol??vol, ev.dur, ev.buf);   // ev.vol: zvuky přechodů mají vlastní hlasitost
  const out=await off.startRendering();
  // limiter: zvuky navrch hlasitého videa nesmí přebudit (zesílení se hned stáhne a pomalu vrátí, ~60 ms)
  const CH=out.numberOfChannels, n=out.length, lim=0.89, rel=Math.exp(-1/(0.06*RATE)); let g=1;
  const data=[...Array(CH)].map((_,c)=>out.getChannelData(c));
  for (let i=0;i<n;i++){ let pk=0; for (let c=0;c<CH;c++){ const v=Math.abs(data[c][i]); if (v>pk) pk=v; }
    const need = pk>lim ? lim/pk : 1; g = need<g ? need : 1-(1-g)*rel; if (g<1) for (let c=0;c<CH;c++) data[c][i]*=g; }
  return out;
};

async function pickVideoCodec(w,h,fps,br,safe){
  const bitrate=Math.round(w*h*Math.min(fps,30)*(br||0.12)); // ~7,5 Mb/s u 1080p30 – kvalita pro sociální sítě, menší soubor
  const cands=safe?[{codec:'avc1.4d0028', mux:'avc'},{codec:'avc1.4d0033', mux:'avc'},{codec:'avc1.640028', mux:'avc'},{codec:'avc1.640034', mux:'avc'}]:[
    {codec:'avc1.640034', mux:'avc'},{codec:'avc1.640033', mux:'avc'},{codec:'avc1.64002A', mux:'avc'},{codec:'avc1.4d0034', mux:'avc'},
    {codec:'hvc1.1.6.L153.B0', mux:'hevc'},
    {codec:'vp09.00.51.08', mux:'vp9'},{codec:'vp09.00.41.08', mux:'vp9'},{codec:'av01.0.12M.08', mux:'av1'}
  ];
  // nejdřív hardwarový kodér (výrazně rychlejší, hlavně na iPhonu), pak jakýkoli
  for (const hw of ['prefer-hardware', null]) for (const c of cands){
    const cfg={codec:c.codec,width:w,height:h,bitrate,framerate:fps,latencyMode:'quality'};
    if (hw) cfg.hardwareAcceleration=hw;
    if (c.mux==='avc') cfg.avc={format:'avc'};
    try{ const s=await VideoEncoder.isConfigSupported(cfg); if (s.supported) return {cfg,mux:c.mux}; }catch(e){}
  }
  return null;
}
// Zakódování smíchaného zvuku do AAC pro MP4 – odolně vůči tomu, jak to dělá iPhone (Safari):
// výstup může mít hlavičky ADTS (v MP4 být nesmí → video bez zvuku), chybějící popis kodeku nebo divné časy.
// Proto: hlavičky ADTS se odříznou, popis (AudioSpecificConfig) a časy (1024 vzorků na rámec) se doplní vlastní.
async function encodeAAC(audio, ac){
  const CH=audio.numberOfChannels, R=audio.sampleRate, out=[]; let aerr=null;
  const cfg={...ac.cfg}; cfg.aac={format:'aac'};
  const aenc=new AudioEncoder({output:c=>{ const d=new Uint8Array(c.byteLength); c.copyTo(d); out.push(d); }, error:e=>{ aerr=e; }});
  try{ aenc.configure(cfg); }catch(e){ try{ aenc.configure(ac.cfg); }catch(e2){ return null; } }
  const block=R;
  for (let s=0;s<audio.length;s+=block){ const n=Math.min(block,audio.length-s), data=new Float32Array(n*CH);
    for (let c=0;c<CH;c++) data.set(audio.getChannelData(c).subarray(s,s+n), c*n);
    const ad=new AudioData({format:'f32-planar',sampleRate:R,numberOfFrames:n,numberOfChannels:CH,timestamp:Math.round(s/R*1e6),data}); aenc.encode(ad); ad.close(); }
  try{ await aenc.flush(); }catch(e){ aerr=aerr||e; } try{ aenc.close(); }catch(e){}
  if (aerr || !out.length) return null;
  const dur=1024/R*1e6, chunks=[];
  for (let d of out){ if (d.length>7 && d[0]===0xFF && (d[1]&0xF6)===0xF0){ const hl=(d[1]&1)?7:9; d=d.subarray(hl); }   // ADTS → čisté AAC
    if (d.length) chunks.push({data:d, ts:Math.round(chunks.length*dur), dur:Math.round(dur)}); }
  const asc=window.aacLcConfig?aacLcConfig(R,CH):null;
  return { chunks, meta:{decoderConfig:{codec:'mp4a.40.2', sampleRate:R, numberOfChannels:CH, description:asc}} };
}
// ---------- SMÍCHANÝ ZVUK PŘES NAHRÁVÁNÍ (iPhone bez kodéru AAC) ----------
// Smíchaný zvuk se potichu „přehraje“ do nahrávání (MediaRecorder → AAC v MP4), nic není slyšet.
// Přesné srovnání: na začátek se přidá krátký značkovací tón; v nahrávce se najde a podle něj se zvuk usadí na čas 0.
let mrCtx=null;
X.prepareAudio = () => { try{ if (!window.MediaRecorder) return; const AC=window.AudioContext||window.webkitAudioContext; if (!AC) return; if (!mrCtx) mrCtx=new AC(); if (mrCtx.state==='suspended') mrCtx.resume(); }catch(e){ console.warn('AudioContext',e); } };   // volat přímo při klepnutí (iPhone)
X.recordAAC = async (buf, onP, allowAny) => {
  const no=m=>{ console.warn('Nahrání zvuku nejde: '+m); X.lastAudioErr=m; return null; };
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported('audio/mp4')) return no('nahrávání audio/mp4 nepodporováno');
  if (!mrCtx) X.prepareAudio(); const ctx=mrCtx; if (!ctx) return no('AudioContext');
  try{ if (ctx.state!=='running') await ctx.resume(); }catch(e){} if (ctx.state!=='running') return no('AudioContext neběží ('+ctx.state+')');
  const CH=2, R=buf.sampleRate, PRE=0.3, MK=0.04, GAP=0.3, head=Math.round((PRE+MK+GAP)*R);
  const tail=head+buf.length+Math.round(GAP*R);   // druhá značka za koncem zvuku (na přesné doladění)
  const nb=ctx.createBuffer(CH, tail+Math.round((MK+0.3)*R), R);
  for (let c=0;c<CH;c++){ const d=nb.getChannelData(c); for (let i=Math.round(PRE*R);i<Math.round((PRE+MK)*R);i++) d[i]=0.9*Math.sin(2*Math.PI*1000*i/R); for (let i=tail;i<tail+Math.round(MK*R);i++) d[i]=0.9*Math.sin(2*Math.PI*1000*i/R); d.set(buf.getChannelData(Math.min(c,buf.numberOfChannels-1)),head); }   // vždy stereo (mono se zdvojí)
  const dest=ctx.createMediaStreamDestination(); dest.channelCount=CH; const src=ctx.createBufferSource(); src.buffer=nb; src.connect(dest);
  const mt=['audio/mp4;codecs=mp4a.40.2','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
  const rec=new MediaRecorder(dest.stream,{mimeType:mt, audioBitsPerSecond:192000}), parts=[];
  rec.ondataavailable=e=>{ if (e.data&&e.data.size) parts.push(e.data); }; const stopped=new Promise(r=>{ rec.onstop=r; });
  rec.start(1000); await new Promise(r=>setTimeout(r,200));
  const t0=ctx.currentTime+0.05; src.start(t0);
  while (ctx.currentTime < t0+nb.duration+0.1){ onP&&onP(Math.max(0,Math.min(1,(ctx.currentTime-t0)/nb.duration))); await new Promise(r=>setTimeout(r,250)); }
  rec.stop(); await stopped; try{ src.disconnect(); }catch(e){}
  const blob=new Blob(parts,{type:rec.mimeType||'audio/mp4'});
  // najít značkovací tón v nahrávce (dekódovaný zvuk)
  const OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  const ab=await new Promise((res,rej)=>{ blob.arrayBuffer().then(a=>{ const p=new OAC(1,R,R).decodeAudioData(a,res,rej); if (p&&p.then) p.then(res,rej); }); });
  const d=ab.getChannelData(0), r2=ab.sampleRate; let on=-1; for (let i=0;i<d.length;i++) if (Math.abs(d[i])>0.3){ on=i; break; }
  if (on<0) return no('značka nenalezena');
  const start=on/r2+MK+GAP;   // čas (v nahrávce), kde začíná zvuk videa
  const tr=await rawAudioTrack(blob, allowAny); if (!tr || !tr.samples.length) return no('nahrávka nejde přečíst ('+blob.type+', '+blob.size+' B)');
  // zvuk začne přesně na hranici rámce (rámce se nedají dělit): vybere se rámec nejblíž začátku zvuku videa
  const S=tr.samples; let i0=0, bd=1e9; S.forEach((x,i)=>{ const dd=Math.abs(x.ts-tr.skip-start); if (dd<bd){ bd=dd; i0=i; } });
  const sel=k=>{ const i=Math.max(0,Math.min(S.length-1,i0+k)), t0=S[i].ts, out=[]; for (let j=i;j<S.length;j++){ const ts=S[j].ts-t0; if (ts>buf.duration) break; out.push({...S[j], ts}); } return out; };
  let shift=0, samples=sel(0), lag=null;
  // doladění: zabalit stejně jako ve výsledném videu, přehrát (dekódovat) a podle obsahu změřit posun; posouvá se o celé rámce
  try{ lag=await measureLag(samples, tr, buf, R); const pk=S[Math.min(S.length-1,i0+1)].ts-S[i0].ts || 0.021;
    if (lag!=null && Math.abs(lag)>pk*0.6 && Math.abs(lag)<0.25){ shift=Math.round(lag/pk); samples=sel(shift); } }catch(e){ console.warn('doladění zvuku',e); }
  const st=S[Math.max(0,Math.min(S.length-1,i0+shift))].ts-tr.skip;
  return {codec:tr.codec, rate:tr.rate, ch:tr.ch, dsi:tr.dsi, samples, skip:0, start:st, lag};
};
async function measureLag(samples, tr, buf, R){
  const opus=tr.codec==='opus', target=new Mp4Muxer.ArrayBufferTarget();
  const mux=new Mp4Muxer.Muxer({target, fastStart:'in-memory', firstTimestampBehavior:'offset', audio:{codec:opus?'opus':'aac', numberOfChannels:tr.ch, sampleRate:tr.rate}});
  const meta={decoderConfig:{codec:tr.codec, sampleRate:tr.rate, numberOfChannels:tr.ch, description:opus?undefined:tr.dsi}};
  let last=-1, first=true; for (const smp of samples){ let ts=smp.ts; if (ts<=last) ts=last+smp.dur; mux.addAudioChunkRaw(smp.data,'key',Math.max(0,Math.round(ts*1e6)),Math.round(smp.dur*1e6),first?meta:undefined); first=false; last=ts; }
  mux.finalize();
  const OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  const ab=await new Promise((res,rej)=>{ const p=new OAC(1,R,R).decodeAudioData(target.buffer,res,rej); if (p&&p.then) p.then(res,rej); });
  const d=ab.getChannelData(0), ref=buf.getChannelData(0); if (ab.sampleRate!==R) return null;
  // nejživější 3 s (hlas) a obálka hlasitosti po 2 ms: hrubý posun ±150 ms (nesplete se o kmit tónu), pak přesně po vzorcích ±2 ms
  const B=Math.max(1,Math.round(0.002*R)), W=Math.min(Math.round(3*R), ref.length-Math.round(0.6*R)); if (W<R) return null;
  const env=(x,i0,n)=>{ const e=new Float32Array(Math.floor(n/B)); for (let k=0;k<e.length;k++){ let s=0; for (let j=0;j<B;j++){ const v=x[i0+k*B+j]||0; s+=Math.abs(v); } e[k]=s/B; } return e; };
  let s0=Math.round(0.3*R), bestE=-1; for (let i=Math.round(0.3*R); i+W<ref.length-Math.round(0.3*R); i+=Math.round(0.5*R)){ let e=0, m=0; const ee=env(ref,i,W); for (const v of ee){ e+=v*v; m+=v; } const varE=e/ee.length-(m/ee.length)**2; if (varE>bestE){ bestE=varE; s0=i; } }
  const er=env(ref,s0,W), M=Math.round(0.15*R/B); let bc=-1e18, bk=0; const mr=er.reduce((a,b)=>a+b,0)/er.length;
  for (let k=-M;k<=M;k++){ const ed=env(d,s0+k*B,W); const md=ed.reduce((a,b)=>a+b,0)/ed.length; let c=0; for (let i=0;i<er.length;i++) c+=(ed[i]-md)*(er[i]-mr); if (c>bc){ bc=c; bk=k; } }
  let best=-1e18, bl=bk*B; const base=bk*B; for (let L=base-2*B; L<=base+2*B; L++){ let c=0; for (let k=s0;k<s0+W;k+=4){ const j=k+L; if (j>=0&&j<d.length) c+=d[j]*ref[k]; } if (c>best){ best=c; bl=L; } }
  return bl/R;   // kladné = přehraný zvuk je opožděný
}
// Rychlý test v telefonu: zakóduje 0,4 s tónu, zabalí do MP4 a zkusí ho přehrát. Jen když je tón slyšet,
// použije se míchání zvuku (s efekty); jinak rovnou původní zvuk videa (žádný zbytečný druhý export).
let aacOK=null;
X.aacProbe = async () => {
  if (aacOK!==null) return aacOK; aacOK=false;
  try{ if (!window.AudioEncoder || !window.Mp4Muxer) return false; const R=48000, n=Math.round(R*0.4);
    const ac=await pickAudioCodec(2,R); if (!ac) return false;
    const OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext, o=new OAC(2,n,R), buf=o.createBuffer(2,n,R);
    for (let c=0;c<2;c++){ const d=buf.getChannelData(c); for (let i=0;i<n;i++) d[i]=0.4*Math.sin(2*Math.PI*440*i/R); }
    const enc=await encodeAAC(buf, ac); if (!enc) return false;
    const target=new Mp4Muxer.ArrayBufferTarget(), mux=new Mp4Muxer.Muxer({target, fastStart:'in-memory', audio:{codec:'aac',numberOfChannels:2,sampleRate:R}});
    enc.chunks.forEach((c,k)=>mux.addAudioChunkRaw(c.data,'key',c.ts,c.dur,k===0?enc.meta:undefined)); mux.finalize();
    const ab=await new Promise((res,rej)=>{ const p=new OAC(1,R,R).decodeAudioData(target.buffer,res,rej); if (p&&p.then) p.then(res,rej); });
    let s=0,m=0; const d=ab.getChannelData(0); for (let i=0;i<d.length;i+=7){ s+=d[i]*d[i]; m++; } aacOK = Math.sqrt(s/Math.max(1,m))>0.05;
  }catch(e){ console.warn('test míchání zvuku',e); aacOK=false; }
  return aacOK; };
// jen AAC: Opus v MP4 Fotky na iPhonu nepřehrají (video pak bývá bez zvuku nebo se zasekne)
async function pickAudioCodec(ch,rate){
  for (const br of [192000,128000]) for (const c of [{codec:'mp4a.40.2',mux:'aac'}]){
    const cfg={codec:c.codec,numberOfChannels:ch,sampleRate:rate,bitrate:br};
    try{ const s=await AudioEncoder.isConfigSupported(cfg); if (s.supported) return {cfg,mux:c.mux}; }catch(e){}
  }
  return null;
}
// zvuk jednoho overlaye do videa bez překódování: rámce AAC ze souboru overlaye se položí na jeho čas (overlay se opakuje dokola)
async function ovPassthrough(a, dur){
  const tr=await rawAudioTrack(a.blob); if (!tr || !tr.samples || !tr.samples.length) return null;
  const S=tr.samples, D=S[S.length-1].ts-tr.skip+S[S.length-1].dur; if (!(D>0.05)) return null;
  const end=Math.min(a.e,dur), off=a.off||0, out=[];
  for (let k=0; a.s+k*D-off<end && k<1000; k++) for (const x of S){ const src=x.ts-tr.skip; if (k===0 && src<off-1e-3) continue;
    const t=a.s+(src-off)+k*D; if (t<a.s-1e-3) continue; if (t>=end) break; out.push({...x, ts:t}); }
  if (!out.length) return null;
  return {codec:tr.codec, rate:tr.rate, ch:tr.ch, dsi:tr.dsi, samples:out, skip:0, mixed:true};
}
// ---------- KONTROLA HOTOVÉHO VIDEA ----------
// Po exportu se video samo zkontroluje přímo v telefonu: má zvuk (AAC), správnou délku a obraz se nezasekne
// (snímky z různých míst videa se liší podobně jako v originálu). Když ne, appka exportuje znovu bezpečnějším způsobem.
const grabAt=async(v,t)=>{ await seek(v,t); await frameReady(v); const c=document.createElement('canvas'); c.width=32; c.height=56; const x=c.getContext('2d',{willReadFrequently:true}); try{ x.drawImage(v,0,0,32,56); }catch(e){ return null; } const d=x.getImageData(0,0,32,56).data, g=new Float32Array(32*56); for (let i=0,j=0;i<g.length;i++,j+=4) g[i]=0.299*d[j]+0.587*d[j+1]+0.114*d[j+2]; return g; };
const gdiff=(a,b)=>{ if (!a||!b) return -1; let s=0; for (let i=0;i<a.length;i++) s+=Math.abs(a[i]-b[i]); return s/a.length; };
const loadV=url=>new Promise((r,j)=>{ const v=document.createElement('video'); v.muted=true; v.playsInline=true; v.preload='auto'; v.src=url; let ok=false; const done=()=>{ if(!ok){ ok=true; r(v); } }; v.onloadedmetadata=done; v.onloadeddata=done; v.onerror=()=>j(new Error('nejde přehrát')); v.load(); setTimeout(()=>{ if(!ok) j(new Error('nenačetlo se')); },15000); });
// zvuk souboru opravdu přehrát (dekódovat) a změřit hlasitost – stejnou cestou, jakou iPhone čte zvuk z videí
X.audioLevel = async file => {
  try{ const m4a=await audioOnlyM4A(file); if (!m4a) return {has:false};
    const OAC=window.OfflineAudioContext||window.webkitOfflineAudioContext, ac=new OAC(1,44100,44100);
    const ab=await new Promise((res,rej)=>{ const p=ac.decodeAudioData(m4a,res,rej); if (p&&p.then) p.then(res,rej); });
    let s=0,n=0; for (let c=0;c<ab.numberOfChannels;c++){ const d=ab.getChannelData(c); for (let i=0;i<d.length;i+=37){ s+=d[i]*d[i]; n++; } }
    return {has:true, rms:Math.sqrt(s/Math.max(1,n)), dur:ab.duration};
  }catch(e){ console.warn('zvuk nejde přečíst',e); return {has:true, rms:0, bad:true}; } };
X.verify = async (blob, o) => {
  const out={ok:true, issues:[]};
  // 0) zvuk je opravdu slyšet (ne jen že je v souboru stopa)
  if (o.wantAudio){ const a=await X.audioLevel(blob), sl=(o.file && o.cmpSrc!==false)?await X.audioLevel(o.file):null; out.audioLevel=a;
    const srcLoud=o.cmpSrc===false ? false : (!sl || !sl.has || sl.rms>0.002);   // ztlumené video: tichý výsledek může být v pořádku (hraje jen overlay / efekty)   // originál má slyšitelný zvuk
    if (!a.has || a.bad || (srcLoud && !(a.rms>0.001))){ out.ok=false; out.audio=false; out.issues.push(!a.has?'chybí zvuk':a.bad?'zvuk nejde přehrát':'zvuk je tichý'); } }
  // 1) stopy v souboru
  try{ const buf=await blob.arrayBuffer(); buf.fileStart=0; const mp4=MP4Box.createFile(); let info=null; mp4.onReady=i=>{ info=i; }; mp4.onError=()=>{}; mp4.appendBuffer(buf); mp4.flush();
    const vt=info&&info.videoTracks[0], at=info&&info.audioTracks[0];
    if (!vt){ out.ok=false; out.issues.push('chybí obraz'); return out; }
    const vd=vt.duration/vt.timescale; if (o.dur && vd<o.dur*0.9){ out.ok=false; out.issues.push('krátké video'); }
    if (o.wantAudio && !(at && /^mp4a/.test(at.codec)) && !out.issues.includes('chybí zvuk')){ out.ok=false; out.audio=false; out.issues.push('chybí zvuk'); }
  }catch(e){ console.warn('kontrola souboru',e); }
  // 2) obraz se nezasekl: rozdíly mezi snímky z různých míst výstupu vs. originálu
  let ov=null, sv=null, url=null;
  try{ url=URL.createObjectURL(blob); ov=await loadV(url); sv=o.src?await loadV(o.src):null;
    const D=Math.min(ov.duration||o.dur||0, o.dur||1e9); if (!(D>3)) return out;
    const ts=[]; for (let k=0;k<7;k++) ts.push(Math.min(D-0.3, 0.6+(D-0.9)*k/6));
    const go=[], gs=[]; for (const t of ts){ go.push(await grabAt(ov,t)); if (sv) gs.push(await grabAt(sv,o.o2s?o.o2s(t):t)); }
    let frozen=0, pairs=0;
    for (let k=1;k<ts.length;k++){ const dO=gdiff(go[k],go[k-1]), dS=sv?gdiff(gs[k],gs[k-1]):8; if (dO<0||dS<0) continue; pairs++;
      if (dS>5 && dO<Math.max(0.8,0.3*dS)) frozen++; else frozen=Math.max(0,frozen); }
    if (go.slice(1).every(g=>g&&go[0]&&gdiff(g,go[0])<0.5) && pairs>=3){ out.ok=false; out.issues.push('obraz stojí'); }
    else if (frozen>=2){ out.ok=false; out.issues.push('obraz se zasekává'); }
  }catch(e){ console.warn('kontrola obrazu',e); out.issues.push('kontrola obrazu nešla: '+e.message); }
  finally{ try{ if (url) URL.revokeObjectURL(url); }catch(e){} }
  return out;
};
X.canPrecise = () => !!(window.VideoEncoder && window.VideoFrame && window.Mp4Muxer);

function seek(v,t){ return new Promise(r=>{ let ok=false; const done=()=>{ if(ok) return; ok=true; v.removeEventListener('seeked',done); r(); }; v.addEventListener('seeked',done); v.currentTime=t; setTimeout(done,4000); }); }
// počká, až prohlížeč opravdu vykreslí snímek (Safari/Chrome)
function frameReady(v){ return new Promise(r=>{ if (v.requestVideoFrameCallback){ let ok=false; v.requestVideoFrameCallback(()=>{ ok=true; r(); }); setTimeout(()=>{ if(!ok) r(); },250); } else r(); }); }

/* opts: {file, src(url), w, h, fps, mode:'full'|'captions', mute, behind(bool), onP(pct,msg), cancel:{v:false}} */
X.exportVideo = async (opts) => {
  const {w,h,fps,onP}=opts;
  const v=document.createElement('video'); v.src=opts.src; v.muted=true; v.playsInline=true; v.preload='auto';
  // iPhone u nespuštěného videa nevyvolá loadeddata → stačí metadata (snímky se pak čtou přetáčením / dekodérem)
  await new Promise((r,j)=>{ let ok=false; const done=()=>{ if(!ok){ ok=true; r(); } }; v.onloadedmetadata=done; v.onloadeddata=done; v.onerror=()=>j(new Error('Video nejde načíst')); v.load(); setTimeout(()=>{ if(!ok) j(new Error('Video se nenačetlo')); },40000); });
  if (!E.srcDur) E.srcDur=v.duration;
  const cut=!!(E.clips&&E.clips.length), dur=cut?E.outDur():v.duration, N=Math.floor(dur*fps);
  const o2s=t=>cut?E.out2src(t):t;
  const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
  const prev=E._attached; E.attach(cv,v);
  const transparent = opts.mode==='captions';
  E.flags.transparent=transparent; E.flags.exporting=true;
  const prevMask=E.personMask;
  try{
    if (transparent){
      // ---------- jen titulky: PNG sekvence ----------
      const zip=new X.Zip();
      for (let i=0;i<N;i++){
        if (opts.cancel&&opts.cancel.v) throw new Error('Zrušeno');
        const t=i/fps;
        E.render(t);
        const b=await new Promise(r=>cv.toBlob(r,'image/png'));
        zip.add(`titulky_${String(i).padStart(5,'0')}.png`, new Uint8Array(await b.arrayBuffer()));
        if (i%5===0) onP(i/N, `Snímek ${i+1} / ${N}`);
      }
      if (E.wantOutro()){ const M=Math.round(E.OUTRO_SEC*fps), c2=cv.getContext('2d'); for (let j=0;j<M;j++){ E.drawOutro(c2,w,h,j/fps); const b=await new Promise(r=>cv.toBlob(r,'image/png')); zip.add(`titulky_${String(N+j).padStart(5,'0')}.png`, new Uint8Array(await b.arrayBuffer())); } }
      zip.add('JAK_POUZIT.txt', new TextEncoder().encode(`EFEKTIVE Captions – jen titulky (průhledné pozadí)\n\nSnímků: ${N}\nSnímková frekvence: ${fps} fps\nRozlišení: ${w}×${h}\n\nCapCut / Premiere / DaVinci / Final Cut: importuj jako sekvenci obrázků (image sequence) s ${fps} fps a polož ji na stopu nad video. Začíná v čase 0:00.\n`));
      return {blob:zip.blob(), name:'efektive-titulky-pruhledne.zip'};
    }
    // ---------- celé video ----------
    const vc=await pickVideoCodec(w,h,fps,opts.br,opts.safe); if (!vc) throw new Error('Tento prohlížeč neumí kódovat video');
    onP(0,'Připravuju zvuk…');
    // Zvuk: bez zvukových efektů (nebo když prohlížeč neumí kódovat zvuk – iPhone) se vloží původní stopa
    // bez překódování → vždy se zvukem, rychle a v původní kvalitě. Se SFX se zvuk smíchá a zakóduje.
    const music=!!(E.audios&&E.audios.some(a=>a.s<dur && (a.vol??100)>0)), ext=!!(E.clips&&E.clips.some(c=>c.a));
    const partMute=!opts.mute && !!(E.clips&&E.clips.some(c=>c.mute));   // jen některé klipy ztlumené → zvuk se musí smíchat
    const sfxOn=E.sfxEvents().some(ev=>ev.t<dur) || (opts.ovAudio&&opts.ovAudio.length>0) || music || (ext && !opts.mute) || partMute;
    let raw=null, audio=null, ac=null, audioNote='';
    const getRaw=async()=>{ try{ return window.rawAudioTrack?await rawAudioTrack(opts.file):null; }catch(e){ console.warn('Původní zvuk nejde převzít',e); return null; } };
    const fxOnly=E.sfxEvents().some(ev=>ev.t<dur);   // zvukové efekty i u ztlumeného videa
    const ovSnd=!!(opts.ovAudio&&opts.ovAudio.length);   // zvuk overlaye se exportuje i u ztlumeného videa
    const allMuted=!!(E.clips&&E.clips.length&&E.clips.every(c=>c.mute||c.a));
    X.lastAudioErr='';
    if (sfxOn && (!opts.mute || music || fxOnly || ovSnd)){
      // 1) smíchat a zakódovat přímo (rychlé) – jen když to telefon prokazatelně umí
      if (!opts.safe && window.AudioEncoder){ try{ if (await X.aacProbe()){ audio=await X.buildAudio(opts.file, dur, opts.mute, opts.ovAudio, opts.blobs); ac=await pickAudioCodec(audio.numberOfChannels,audio.sampleRate); } }catch(e){ console.warn('Míchání zvuku nejde',e); ac=null; } }
      // 2) jinak smíchaný zvuk nahrát vestavěným nahráváním telefonu (AAC) – hudba ani efekty se neztratí
      if (!ac){ try{ if (!audio) audio=await X.buildAudio(opts.file, dur, opts.mute, opts.ovAudio, opts.blobs);
          const rec=await X.recordAAC(audio, p=>onP(0,`Míchám zvuk (hlas, hudba, efekty)… ${Math.round(p*100)} %`), X._recAny); if (rec){ raw=rec; raw.mixed=true; } }
        catch(e){ console.warn('Nahrání smíchaného zvuku nejde',e); } audio=null; }
    }
    // zvuk videa vypnutý a míchání v telefonu nejde → zvuk overlaye se převezme přímo ze souboru (bez překódování, jde vždycky)
    if (!raw && !ac && (opts.mute||allMuted) && ovSnd){ try{ raw=await ovPassthrough(opts.ovAudio[0], dur); if (raw && (opts.ovAudio.length>1 || music || fxOnly)) audioNote='do videa šel jen zvuk prvního overlaye (ostatní zvuky se v tomhle telefonu nepodařilo smíchat)'; }catch(e){ console.warn('zvuk overlaye napřímo',e); } }
    if (!raw && !ac && !opts.mute && !allMuted) raw=await getRaw();   // nouzově aspoň původní zvuk videa (ne když je klip ztlumený – to by do videa vrátilo vypnutý zvuk)
    if (raw && !raw.mixed && sfxOn) audioNote=partMute?'ztlumení jednotlivých klipů se nepodařilo použít (zvuk je celý původní)':'zvukové efekty, hudbu a zvuk vložených klipů se nepodařilo přimíchat';
    if (!raw && !ac && (!opts.mute || music || ovSnd)) audioNote='zvuk se nepodařilo přidat'+(X.lastAudioErr?' ('+X.lastAudioErr+')':'');
    const target=new Mp4Muxer.ArrayBufferTarget();
    const muxer=new Mp4Muxer.Muxer({ target, fastStart:'in-memory', firstTimestampBehavior:'offset',
      video:{codec:vc.mux,width:w,height:h,frameRate:fps},
      audio: raw?{codec:raw.codec==='opus'?'opus':'aac',numberOfChannels:raw.ch,sampleRate:raw.rate}:ac?{codec:ac.mux,numberOfChannels:audio.numberOfChannels,sampleRate:audio.sampleRate}:undefined });
    if (raw){
      const meta={decoderConfig:{codec:raw.codec,sampleRate:raw.rate,numberOfChannels:raw.ch,description:raw.codec==='opus'?undefined:raw.dsi}};
      let first=true;
      let lastOut=-1;
      const put=(smp,ts)=>{ if (ts<=lastOut) ts=lastOut+smp.dur; if (ts < -smp.dur/2 || ts >= dur) return; muxer.addAudioChunkRaw(smp.data,'key',Math.max(0,Math.round(ts*1e6)),Math.round(smp.dur*1e6),first?meta:undefined); first=false; lastOut=ts; };
      if (raw.mixed){ for (const smp of raw.samples) put(smp, smp.ts); }   // nahraný smíchaný zvuk je už v čase výsledného videa
      else if (cut){
        // po úsecích: stejný kus zvuku se může použít víckrát (prodloužený úsek překrývá další)
        let o=0; for (const c of E.clips){ const d=E.clipDur(c); if (!c.a && E.clipSp(c)===1){ for (const smp of raw.samples){ const ts0=smp.ts-raw.skip, mid=ts0+smp.dur/2; if (mid<c.s) continue; if (mid>=c.e) break; put(smp, o+(ts0-c.s)); } } o+=d; }
      } else for (const smp of raw.samples) put(smp, smp.ts-raw.skip);
      raw.samples=null;
    }
    let err=null;
    const venc=new VideoEncoder({output:(c,m)=>muxer.addVideoChunk(c,m), error:e=>{ err=e; }});
    venc.configure(vc.cfg);
    if (ac){
      const enc=await encodeAAC(audio, ac);
      if (!enc) throw Object.assign(new Error('Zvuk se nepodařilo zakódovat'),{audioRetry:true});
      enc.chunks.forEach((c,k)=>muxer.addAudioChunkRaw(c.data,'key',c.ts,c.dur,k===0?enc.meta:undefined));
    }
    // „plynulé titulky, video 30“ jen u videa, které 30 fps opravdu má – 60fps video (CapCut, iPhone 60) se čte celé, jinak by se zasekávalo
    let srcFps=0; if (window.probeFps){ try{ srcFps=await probeFps(opts.file); }catch(e){} }
    if (opts.videoFps && window.probeFps){ try{ const sf=srcFps; if (sf>opts.videoFps*1.15){ console.log('Zdroj má',sf.toFixed(1),'fps → video se čte v plné frekvenci'); opts.videoFps=0; } }catch(e){} }
    const ctxBehind = opts.behind && window.AI && !(window.PERSON && PERSON.data);   // nová maska postavy je předpočítaná → rychlá cesta
    // rychlá cesta: snímky se dekódují postupně (MP4/MOV), bez přetáčení; text za postavou potřebuje <video> → přetáčení
    let src=null;
    let why=opts.seek?'bezpečný pokus':'';
    if (!opts.seek && window.openFrameSource){   /* i text za postavou jede přes dekodér (maska se počítá z dekódovaného snímku) */ try{ src=await openFrameSource(opts.file, v.videoWidth, v.videoHeight); if (!src) why=openFrameSource.why||'?'; }catch(e){ why='chyba dekodéru'; console.warn('Rychlé čtení snímků nejde, použiji přetáčení',e); } }
    // VIDEO OVERLAYE: snímky se čtou postupně (WebCodecs) jako u hlavního videa – přetáčení <video> na každý snímek je na iPhonu velmi pomalé
    const OVS=[];
    if (window.openFrameSource) for (const o of E.overlays){
      if (!o.src || o.src.tagName!=='VIDEO') continue; const blob=opts.ovBlobs&&opts.ovBlobs[o.asset]; if (!blob) continue;
      try{ const s=await openFrameSource(blob,o.src.videoWidth,o.src.videoHeight); if (s && s.times && s.times.length){ const vw=o.src.videoWidth, vh=o.src.videoHeight, k=Math.min(1,1280/Math.max(vw,vh)), c=document.createElement('canvas'); c.width=Math.round(vw*k); c.height=Math.round(vh*k); OVS.push({o,s,c,blob,last:-1}); } }catch(e){ console.warn('Overlay – rychlé čtení nejde, použiji přetáčení',e); }
    }
    // VLOŽENÉ KLIPY (jiná videa): postupné čtení snímků; když nejde, přetáčení jejich přehrávače
    const XS={};
    for (const c of (E.clips||[])){ if (!c.a || XS[c.a]) continue; const el=E.assetEl&&E.assetEl(c.a), blob=opts.blobs&&opts.blobs[c.a]; const q={el,blob,s:null,c:null,last:-1}; XS[c.a]=q;
      if (window.openFrameSource && blob && el){ try{ const fs=await openFrameSource(blob,el.videoWidth,el.videoHeight); if (fs && fs.times && fs.times.length){ const k=Math.min(1,1920/Math.max(el.videoWidth,el.videoHeight)); q.c=document.createElement('canvas'); q.c.width=Math.round(el.videoWidth*k); q.c.height=Math.round(el.videoHeight*k); q.s=fs; } }catch(e){ console.warn('Vložený klip – rychlé čtení nejde',e); } } }
    const extFrame=async t=>{ const x=E.extClipAt(t); if (!x) return null; const q=XS[x.c.a]; if (!q) return ()=>{};
      if (q.s){ if (x.ts<q.last-0.001){ try{ q.s.close(); q.s=await openFrameSource(q.blob,q.el.videoWidth,q.el.videoHeight); }catch(e){} }
        if (Math.abs(x.ts-q.last)>1e-6){ q.last=x.ts; const fr=q.s&&await q.s.frameAt(x.ts); if (fr){ const g=q.c.getContext('2d'); q.s.draw(g,fr,q.c.width,q.c.height); } }
        return (c,W,H)=>{ c.fillStyle='#000'; c.fillRect(0,0,W,H); E.drawCover(c,q.c,q.c.width,q.c.height,W,H); }; }
      const el=q.el; if (!el) return ()=>{}; el.pause(); if (Math.abs(el.currentTime-x.ts)>0.001){ await seek(el,x.ts); await frameReady(el); }
      return (c,W,H)=>{ c.fillStyle='#000'; c.fillRect(0,0,W,H); E.drawCover(c,el,el.videoWidth,el.videoHeight,W,H); }; };
    const ovFrames=async t=>{ for (const q of OVS){ const o=q.o; if (t<o.s||t>o.e){ o._frame=null; continue; }
      const want=E.ovTime(o,t);
      if (Math.abs(want-q.last)<1e-6 && o._frame) continue;   // stejný snímek jako minule (60 fps titulky) → nic nepřekreslovat
      if (want<q.last-0.001){ try{ q.s.close(); q.s=await openFrameSource(q.blob,o.src.videoWidth,o.src.videoHeight); }catch(e){} }   // overlay se opakuje dokola → číst znovu od začátku
      q.last=want; const fr=q.s&&await q.s.frameAt(want); if (fr){ const x=q.c.getContext('2d'); x.clearRect(0,0,q.c.width,q.c.height); q.s.draw(x,fr,q.c.width,q.c.height); o._frame=q.c; } } };
    // hlavní video se čte postupně; když další úsek začíná ve zdroji dřív (prodloužený úsek), otevřít čtení znovu
    let srcLast=-1;
    // čtení snímku s pojistkou: když se dekodér zasekne (nevrátí snímek, nebo vrací pořád starý), otevře se čtení znovu;
    // když se to stane podruhé, zbytek videa se čte přetáčením (pomaleji, ale spolehlivě) → video se v exportu nikdy nezasekne
    let stalls=0;
    const reopen=async()=>{ try{ src.close(); }catch(e){} const s2=await openFrameSource(opts.file, v.videoWidth, v.videoHeight); if (!s2) throw new Error('reopen'); src=s2; IP.cache.clear(); };
    const srcAt=async ts=>{ if (ts<srcLast-0.001){ try{ await reopen(); }catch(e){} } srcLast=ts;
      for (let attempt=0; attempt<2; attempt++){
        let to; const fr=await Promise.race([src.frameAt(ts), new Promise(r=>{ to=setTimeout(()=>r('stall'),5000); })]); clearTimeout(to);
        const T=src.times, ft=fr&&fr!=='stall'?fr.timestamp/1e6-(src.first||0):-1;
        // existuje ve videu snímek blíž požadovanému času, a dekodér vrátil o víc než 0,5 s starší → zaseknutý
        const lag = fr!=='stall' && fr && T && T.length && ts-ft>0.3 && T.some(x=>x>ft+0.05 && x<=ts+0.001);
        if (fr!=='stall' && !lag) return fr;
        console.warn('Export: čtení snímků se zaseklo v čase', ts.toFixed(2), fr==='stall'?'(nic nevrací)':'(starý snímek)');
        stalls++; if (stalls>2) break;
        try{ await reopen(); }catch(e){ break; }
      }
      try{ src.close(); }catch(e){} src=null; return null; };   // → přetáčení
    const t0=performance.now();
    const PF={ov:0,dec:0,ren:0,enc:0};   // měření: kde export tráví čas
    // ZPOMALENÍ: mezisnímky z dvojice sousedních zdrojových snímků – prolnutí nebo optický tok (tok se počítá jednou na dvojici)
    const IP={cache:new Map(), flows:new Map(), fw:0, fh:0, g1:null, g2:null};
    const ipFrame=async i=>{ if (IP.cache.has(i)) return IP.cache.get(i); const T=src.times; const fr=await srcAt(T[i]+0.0005); const c=document.createElement('canvas'); c.width=w; c.height=h; if (fr && src) src.draw(c.getContext('2d'),fr,w,h); IP.cache.set(i,c); for (const k of [...IP.cache.keys()]) if (k<i-1) IP.cache.delete(k); return c; };
    const ipGray=c=>{ const fw=320, fh=Math.round(320*h/w)&~1; IP.fw=fw; IP.fh=fh; const t=document.createElement('canvas'); t.width=fw; t.height=fh; const x=t.getContext('2d',{willReadFrequently:true}); x.drawImage(c,0,0,fw,fh); return TRK.gray(x.getImageData(0,0,fw,fh).data); };
    const slowFrame=async (t,ts,mode)=>{
      const T=src.times; let lo=0, hi=T.length-1; while (hi-lo>1){ const m=(lo+hi)>>1; if (T[m]<=ts) lo=m; else hi=m; }
      const i=Math.min(lo,T.length-2), wgt=Math.max(0,Math.min(1,(ts-T[i])/Math.max(1e-4,T[i+1]-T[i])));
      const A=await ipFrame(i), B=await ipFrame(i+1);
      if (wgt<0.03) return c=>c.drawImage(A,0,0,w,h); if (wgt>0.97) return c=>c.drawImage(B,0,0,w,h);
      if (mode==='flow' && window.TRK && window.FX){
        let fl=IP.flows.get(i); if (!fl){ fl=TRK.denseFlow(ipGray(A),ipGray(B),IP.fw,IP.fh,8); IP.flows.clear(); IP.flows.set(i,fl); }
        const out=FX.interp(A,B,fl,wgt); if (out) return c=>c.drawImage(out,0,0,w,h);
      }
      return c=>{ c.drawImage(A,0,0,w,h); c.save(); c.globalAlpha=wgt; c.drawImage(B,0,0,w,h); c.restore(); };
    };
    try{
    for (let i=0;i<N;i++){
      if (opts.cancel&&opts.cancel.v) throw new Error('Zrušeno');
      if (err) throw err;
      const t=i/fps, pf0=performance.now();
      // „plynulé titulky“: titulky v každém snímku (60 fps), video a overlaye se čtou jen 30× za sekundu
      const tv=opts.videoFps? Math.floor(t*opts.videoFps+1e-6)/opts.videoFps : t;
      // překrytí videa novou verzí: přesný snímek v čase t
      await ovFrames(tv+0.5/(opts.videoFps||fps)); const pf1=performance.now(); PF.ov+=pf1-pf0;   // střed snímku (u videí s proměnnou snímkovou frekvencí se nic nepřeskočí)
      for (const o of E.overlays){ if (!o.src || o.src.tagName!=='VIDEO' || t<o.s || t>o.e || OVS.some(q=>q.o===o)) continue; o.src.pause(); const want=Math.min(E.ovTime(o,tv),(o.src.duration||1e9)-0.01); if (Math.abs(o.src.currentTime-want)>0.001){ await seek(o.src,want); await frameReady(o.src); } }
      const ck=cut?E.clipList()[E.clipAt(t)]:null, xd=ck&&ck.a?await extFrame(tv):null, slow=!xd && ck && E.clipSp(ck)<1 && (ck.blend||'flow')!=='none' && src && src.times && src.times.length>1;
      if (xd){
        const a=performance.now(); PF.dec+=a-pf1; E.render(t,{frameDraw:xd, frameT:null}); PF.ren+=performance.now()-a;
      } else if (slow){
        const ts=o2s(tv), draw=await slowFrame(t,ts,ck.blend||'flow'); const a=performance.now(); PF.dec+=a-pf1;
        E.render(t,{frameDraw:(c,W,H)=>draw(c), frameT:ts}); PF.ren+=performance.now()-a;
      } else if (src){
        // snímek, který je ve videu vidět uprostřed tohoto výstupního snímku (přesná mřížka výstupu, ne 30fps mřížka):
        // u videa z iPhonu (proměnná snímková frekvence, 29,97 / 24 fps) se tak žádný snímek nepřeskočí ani nezdvojí navíc → plynulé
        const sp0=ck?E.clipSp(ck):1, fr=await srcAt(o2s(t)+0.5/fps*sp0); const a=performance.now(); PF.dec+=a-pf1;
        if (!src){ await seek(v,o2s(tv)+0.5/(opts.videoFps||fps)*(ck?E.clipSp(ck):1)); await frameReady(v); E.render(t); }   // dekodér selhal → přetáčení
        if (src && fr && ctxBehind){ try{ const sc=document.createElement('canvas'); sc.width=Math.round(w/2); sc.height=Math.round(h/2); src.draw(sc.getContext('2d'),fr,sc.width,sc.height); const m=await AI.segment(sc,Math.round(w/3),Math.round(h/3)); E.personMask=()=>m; }catch(e){} }
        if (src) E.render(t, fr ? {frameDraw:(c,W,H)=>src.draw(c,fr,W,H), frameT:fr.timestamp/1e6-(src.first||0)} : {});   // frameT = přesný čas snímku (stabilizace)
        PF.ren+=performance.now()-a;
      } else {
        await seek(v,o2s(tv)+0.5/(opts.videoFps||fps)*(ck?E.clipSp(ck):1)); await frameReady(v);
        if (ctxBehind){ try{ const m=await AI.segment(v,Math.round(w/3),Math.round(h/3)); E.personMask=()=>m; }catch(e){} }
        const a=performance.now(); PF.dec+=a-pf1;
        E.render(t); PF.ren+=performance.now()-a;
      }
      const pf2=performance.now();
      const f=new VideoFrame(cv,{timestamp:Math.round(t*1e6),duration:Math.round(1e6/fps)});
      venc.encode(f,{keyFrame:opts.safe?i===0:i%(fps*2)===0}); f.close();   // bezpečný režim: klíčové snímky volí sám kodér
      while (venc.encodeQueueSize>8) await new Promise(r=>setTimeout(r,5));
      PF.enc+=performance.now()-pf2;
      if (i%3===0){ const el=(performance.now()-t0)/1000, left=el/(i+1)*(N-i-1); onP(i/N, `Snímek ${i+1} / ${N}`+(i>10?` · zbývá ${left<60?Math.ceil(left)+' s':Math.ceil(left/60)+' min'}`:'')); }
    }
    } finally { if (src) src.close(); for (const q of Object.values(XS)){ try{ q.s&&q.s.close(); }catch(e){} } for (const q of OVS){ try{ q.s&&q.s.close(); }catch(e){} q.o._frame=null; } }
    // závěr s logem EFEKTIVE (zdarma)
    if (E.wantOutro()){
      const M=Math.round(E.OUTRO_SEC*fps), c2=cv.getContext('2d');
      for (let j=0;j<M;j++){
        if (opts.cancel&&opts.cancel.v) throw new Error('Zrušeno');
        E.drawOutro(c2,w,h,j/fps);
        const f=new VideoFrame(cv,{timestamp:Math.round((N+j)/fps*1e6),duration:Math.round(1e6/fps)});
        venc.encode(f,{keyFrame:j===0}); f.close();
        while (venc.encodeQueueSize>8) await new Promise(r=>setTimeout(r,5));
      }
    }
    await venc.flush(); venc.close();
    muxer.finalize();
    return {blob:new Blob([target.buffer],{type:'video/mp4'}), name:'efektive-titulky.mp4', codec:vc.mux+(raw?'+aac':ac?'+'+ac.mux:''), audioNote, method:src?'decode':'seek', why, srcFps, vfps:opts.videoFps||fps, prof:PF, codecIn:src?src.codec:'—', stalls, hasAudio:!!(raw||ac), audioMode:raw&&raw.mixed?'mixrec':raw?'raw':ac?'mix':'none', dur};
  } finally {
    E.flags.transparent=false; E.flags.exporting=false; E.personMask=prevMask;
    if (prev) E.attach(prev[0],prev[1]);
    v.removeAttribute('src'); v.load();
  }
};

// ---------- záloha: nahrávání v reálném čase ----------
X.recordRealtime = async (opts) => {
  if (E.clips && E.clips.length>1) throw new Error('Tento prohlížeč neumí export se střihem. Zkus Safari nebo Chrome v novější verzi.');
  const {w,h,onP}=opts; const fps=opts.fps||30;
  const v=document.createElement('video'); v.src=opts.src; v.playsInline=true; v.preload='auto'; v.muted=false;
  await new Promise(r=>{ v.onloadedmetadata=r; v.onloadeddata=r; v.load(); });
  const cv=document.createElement('canvas'); cv.width=w; cv.height=h; const prev=E._attached; E.attach(cv,v);
  E.flags.exporting=true;
  const ac=new (window.AudioContext||window.webkitAudioContext)(), dest=ac.createMediaStreamDestination();
  const src=ac.createMediaElementSource(v); const g=ac.createGain(); g.gain.value=opts.mute?0:1; src.connect(g); g.connect(dest);
  const stream=cv.captureStream(fps); dest.stream.getAudioTracks().forEach(tr=>stream.addTrack(tr));
  const mime=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm'].find(m=>MediaRecorder.isTypeSupported(m))||'';
  const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:Math.round(w*h*fps*0.2)}); const chunks=[];
  rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  const events=E.sfxEvents().sort((a,b)=>a.t-b.t); let ei=0;
  await new Promise(res=>{
    rec.onstop=res; rec.start(500); v.currentTime=0; v.play();
    const tick=()=>{ const t=v.currentTime; E.render(t); while(ei<events.length&&events[ei].t<=t){ E.sfxInto(ac,dest,ac.currentTime,events[ei].type,events[ei].vol??E.G.sfxVol/100,events[ei].dur,events[ei].buf); ei++; } onP(t/v.duration,'Nahrávám…'); if (!v.ended) requestAnimationFrame(tick); else if (E.wantOutro()){ const t0=performance.now(), c2=cv.getContext('2d'); const ot=()=>{ const tt=(performance.now()-t0)/1000; E.drawOutro(c2,w,h,tt); if (tt<E.OUTRO_SEC) requestAnimationFrame(ot); else rec.stop(); }; ot(); } else rec.stop(); };
    requestAnimationFrame(tick);
  });
  E.flags.exporting=false;
  if (prev) E.attach(prev[0],prev[1]);
  ac.close();
  return {blob:new Blob(chunks,{type:mime||'video/webm'}), name:'efektive-titulky.'+(mime.includes('mp4')?'mp4':'webm')};
};
})();
