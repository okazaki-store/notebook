'use strict';

/* ============================================================
   دفتر المذاكرة — تطبيق ملاحظات بيفتح PDF وتكتب عليه
   ============================================================ */

const CANON_W = 1400;
const PALETTE = ['#1f1f24','#5b5f66','#c0392b','#e05b3f','#e8952f','#f0c93c','#4f9a4f','#1f6f5c','#2f6fb5','#3b3fa0','#8a4fa8','#d9538a','#8a5a2b','#ffffff','#d8d8e0'];
const SIZES = [5,9,15,24];
const HL_SIZES = [34,50,70];

const $ = (id) => document.getElementById(id);
const clamp = (v,a,b) => v < a ? a : (v > b ? b : v);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);

const cv = {};
const S = {
  doc:null, pdf:null, pageIdx:0, page:null,
  strokes:[], stickers:[], undo:[], redo:[],
  tool:'pen', color:PALETTE[0], sizeIdx:1, hlIdx:1, style:'solid',
  scale:1, zoomOn:false, zoomZ:4, zoomX:0, zoomY:0,
  vz:1, vx:0, vy:0, baseScale:1,
  trMode:false, drawing:null, dragSt:null, dirty:false, saveT:null, loading:false
};

/* ---------------- IndexedDB ---------------- */
let _db = null;
function openDB(){
  if(_db) return _db;
  _db = new Promise((res,rej)=>{
    const rq = indexedDB.open('daftar-db', 2);
    rq.onupgradeneeded = () => {
      const d = rq.result;
      if(!d.objectStoreNames.contains('docs')) d.createObjectStore('docs',{keyPath:'id'});
      if(!d.objectStoreNames.contains('pages')) d.createObjectStore('pages',{keyPath:'pid'});
      if(!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs',{keyPath:'id'});
      if(!d.objectStoreNames.contains('folders')) d.createObjectStore('folders',{keyPath:'id'});
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return _db;
}
async function dbGet(store,key){
  const d = await openDB();
  return new Promise((res,rej)=>{
    const r = d.transaction(store,'readonly').objectStore(store).get(key);
    r.onsuccess = ()=>res(r.result);
    r.onerror = ()=>rej(r.error);
  });
}
async function dbAll(store){
  const d = await openDB();
  return new Promise((res,rej)=>{
    const r = d.transaction(store,'readonly').objectStore(store).getAll();
    r.onsuccess = ()=>res(r.result||[]);
    r.onerror = ()=>rej(r.error);
  });
}
async function dbPut(store,val){
  const d = await openDB();
  return new Promise((res,rej)=>{
    const t = d.transaction(store,'readwrite');
    t.objectStore(store).put(val);
    t.oncomplete = ()=>res(true);
    t.onerror = ()=>rej(t.error);
  });
}
async function dbDel(store,key){
  const d = await openDB();
  return new Promise((res,rej)=>{
    const t = d.transaction(store,'readwrite');
    t.objectStore(store).delete(key);
    t.oncomplete = ()=>res(true);
    t.onerror = ()=>rej(t.error);
  });
}

/* ---------------- مساعدات ---------------- */
let toastT = null;
function toast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(()=>t.classList.add('hidden'), 2400);
}
function loadImage(blob){
  return new Promise((res,rej)=>{
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = ()=>{ URL.revokeObjectURL(url); res(img); };
    img.onerror = (e)=>{ URL.revokeObjectURL(url); rej(e); };
    img.src = url;
  });
}
function blobOf(rec){
  return new Blob([rec.data], {type: rec.type || 'application/octet-stream'});
}

/* ---------------- المكتبة ---------------- */
async function renderLibrary(){
  const docs = await dbAll('docs');
  docs.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  const list = $('doc-list');
  list.innerHTML = '';
  $('lib-empty').classList.toggle('show', docs.length===0);
  for(const d of docs){
    const card = document.createElement('div');
    card.className = 'doc';
    card.dataset.id = d.id;
    const pages = d.order ? d.order.length : 0;
    const kind = d.kind === 'pdf' ? 'ملف PDF' : (d.kind === 'photo' ? 'صورة' : 'دفتر');
    const cvv = COVERS.find(c=>c.key === (d.cover || 'clay')) || COVERS[0];
    card.style.setProperty('--cv1', cvv.c1);
    card.style.setProperty('--cv2', cvv.c2);
    card.innerHTML =
      (d.thumb
        ? '<img class="doc-thumb" alt="" src="' + d.thumb + '">'
        : '<div class="doc-thumb empty" style="' + (d.paperImgKey ? '' : paperCSS(d.paper || 'lined', d.tint || 'white')) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg></div>') +
      '<div class="doc-meta"><span class="doc-name"></span><span class="doc-sub"></span></div>' +
      '<button class="doc-more" type="button" aria-label="خيارات">⋯</button>';
    card.querySelector('.doc-name').textContent = d.title || 'بدون اسم';
    card.querySelector('.doc-sub').textContent = kind + ' · ' + pages + ' صفحة';
    card.addEventListener('click', (ev)=>{
      if(ev.target.closest('.doc-more')) return;
      openDoc(d.id);
    });
    card.querySelector('.doc-more').addEventListener('click', (ev)=>{
      ev.stopPropagation();
      openSheet(d.id);
    });
    list.appendChild(card);
  }
}

/* ---------------- شيت الخيارات ---------------- */
let sheetId = null;
function openSheet(id){
  sheetId = id;
  const d = null;
  $('sheet-title').textContent = 'خيارات الدفتر';
  $('sheet').classList.remove('hidden');
}
function closeSheet(){ $('sheet').classList.add('hidden'); }

/* ---------------- مودال نص ---------------- */
let modalCb = null;
function askText(title, value, cb){
  $('modal-title').textContent = title;
  $('modal-input').value = value || '';
  modalCb = cb;
  $('modal').classList.remove('hidden');
  setTimeout(()=>{ $('modal-input').focus(); $('modal-input').select(); }, 40);
}
function closeModal(){ $('modal').classList.add('hidden'); modalCb = null; }

/* ---------------- استيراد الملفات ---------------- */
async function importPdfFile(file){
  try{
    $('lib-empty').classList.add('hidden');
    toast('بيفتح الملف…');
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({data: new Uint8Array(buf.slice(0))}).promise;
    const id = uid();
    const order = [];
    for(let i=0;i<pdf.numPages;i++){
      const p = await pdf.getPage(i+1);
      const base = p.getViewport({scale:1});
      const vp = p.getViewport({scale: CANON_W/base.width});
      const pid = id + '#' + i;
      order.push(pid);
      await dbPut('pages',{pid, docId:id, kind:'pdf', src:i,
        w:Math.round(vp.width), h:Math.round(vp.height), strokes:[], stickers:[]});
    }
    const title = (file.name || 'ملف PDF').replace(/\.pdf$/i,'').slice(0,60) || 'ملف PDF';
    const doc = {id, title, kind:'pdf', order, createdAt:Date.now(), updatedAt:Date.now(), lastPage:0, thumb:null};
    await dbPut('docs', doc);
    await dbPut('blobs', {id:'pdf:'+id, data:buf});
    await openDoc(id);
  }catch(e){
    console.error(e);
    toast('الملف مش راضي يفتح، جربي ملف تاني');
    renderLibrary();
  }
}

async function newPhotoDoc(file){
  try{
    const id = uid();
    const buf = await file.arrayBuffer();
    const blob = new Blob([buf], {type: file.type || 'image/jpeg'});
    const img = await loadImage(blob);
    const pid = id + '#0';
    const h = Math.round(CANON_W * img.height / img.width);
    await dbPut('blobs', {id:'img:'+pid, data:buf, type:blob.type});
    await dbPut('pages', {pid, docId:id, kind:'photo', src:0, w:CANON_W, h, strokes:[], stickers:[], blobId:'img:'+pid});
    const doc = {id, title:'صورة', kind:'photo', order:[pid], createdAt:Date.now(), updatedAt:Date.now(), lastPage:0, thumb:null};
    await dbPut('docs', doc);
    await openDoc(id);
  }catch(e){
    console.error(e);
    toast('الصورة مش راضية تفتح');
  }
}

async function addPhotoToDoc(file){
  if(!S.doc) return;
  try{
    const buf = await file.arrayBuffer();
    const blob = new Blob([buf], {type: file.type || 'image/jpeg'});
    const img = await loadImage(blob);
    const pid = uid() + '#p';
    const h = Math.round(CANON_W * img.height / img.width);
    await dbPut('blobs', {id:'img:'+pid, data:buf, type:blob.type});
    await dbPut('pages', {pid, docId:S.doc.id, kind:'photo', src:0, w:CANON_W, h, strokes:[], stickers:[], blobId:'img:'+pid});
    S.doc.order.splice(S.pageIdx+1, 0, pid);
    await dbPut('docs', S.doc);
    await goPage(S.pageIdx+1);
    toast('الصورة اتضافت، اكتب عليها براحتك');
  }catch(e){
    console.error(e);
    toast('الصورة مش راضية تفتح');
  }
}

async function shrinkImage(file, maxW){
  const url = URL.createObjectURL(file);
  try{
    const img = await loadImg(url);
    const scale = Math.min(1, maxW / img.naturalWidth);
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0,0,w,h);
    g.drawImage(img, 0, 0, w, h);
    return await new Promise(res => c.toBlob(b => res(b), 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}
function loadImg(src){
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}
async function newBlankDoc(opts){
  opts = opts || {};
  const id = uid();
  const pid = id + '#0';
  const pattern = opts.paper || 'lined';
  const tint = opts.tint || 'white';
  const doc = {id, title: (opts.title || 'دفتر جديد').trim() || 'دفتر جديد', kind:'blank', order:[pid],
               createdAt:Date.now(), updatedAt:Date.now(), lastPage:0, thumb:null,
               cover: opts.cover || 'clay', paper: pattern, tint: tint};
  if(opts.paperFile){
    try{
      const blob = await shrinkImage(opts.paperFile, 1400);
      if(blob){
        await dbPut('blobs', {id:'paper:' + id, data: blob, type:'image/jpeg'});
        doc.paperImgKey = 'paper:' + id;
        doc.paper = 'image';
      }
    }catch(e){ console.error(e); toast('الصورة مش راضية تتحفظ، هنفتح بورق عادي'); }
  }
  await dbPut('pages', {pid, docId:id, kind:'blank', src:0, w:CANON_W, h:Math.round(CANON_W*1.4142),
                        strokes:[], stickers:[], images:[], paper: doc.paper, tint: tint});
  await dbPut('docs', doc);
  await openDoc(id);
  if(isDarkTint(tint)){ S.color = '#ffffff'; syncColors(); setTool('pen'); }
}

/* ---------------- فتح الدفتر ---------------- */
async function openDoc(id){
  const doc = await dbGet('docs', id);
  if(!doc) return;
  S.doc = doc;
  S.pdf = null;
  S.paperImg = null;
  if(doc.paperImgKey){
    const pr = await dbGet('blobs', doc.paperImgKey);
    if(pr && pr.data){
      const u = URL.createObjectURL(pr.data);
      try{ S.paperImg = await loadImg(u); }catch(e){ console.error(e); }
      setTimeout(()=>URL.revokeObjectURL(u), 20000);
    }
  }
  if(doc.kind === 'pdf'){
    const rec = await dbGet('blobs', 'pdf:' + doc.id);
    if(rec){
      try{
        S.pdf = await pdfjsLib.getDocument({data: new Uint8Array(rec.data.slice(0))}).promise;
      }catch(e){ console.error(e); toast('الـ PDF مش راضي يفتح'); }
    }
  }
  $('doc-title').textContent = doc.title || 'بدون اسم';
  $('library').classList.add('hidden');
  $('reader').classList.remove('hidden');
  await goPage(clamp(doc.lastPage || 0, 0, doc.order.length-1));
  fitPage();
}

/* ---------------- الصفحات ---------------- */
async function goPage(i){
  if(!S.doc) return;
  const order = S.doc.order;
  i = clamp(i, 0, order.length-1);
  S.pageIdx = i;
  $('loading').classList.remove('hidden');
  let rec = await dbGet('pages', order[i]);
  if(!rec){
    rec = {pid:order[i], docId:S.doc.id, kind:'blank', src:0, w:CANON_W, h:Math.round(CANON_W*1.4142), strokes:[], stickers:[]};
  }
  rec.strokes = rec.strokes || [];
  rec.stickers = rec.stickers || [];
  rec.images = rec.images || [];
  S.page = rec;
  const stageEl = $('stage');
  if(stageEl) stageEl.classList.toggle('dark', isDarkTint(rec.tint || (S.doc && S.doc.tint) || 'white'));
  S.strokes = rec.strokes;
  S.stickers = rec.stickers;
  S.undo = [];
  S.redo = [];
  await drawBackground();
  await preloadImages();
  sizeLayers();
  redrawAll();
  updatePager();
  await buildTextLayer();
  if(S.zoomOn) renderZoom();
  $('loading').classList.add('hidden');
  S.doc.lastPage = i;
  dbPut('docs', S.doc);
  clearTimeout(window.__thumbT);
  window.__thumbT = setTimeout(()=>{ if(S.page) makeThumb(); }, 1600);
}

async function drawBackground(){
  const rec = S.page;
  const g = cv.bg.getContext('2d');
  if(rec.kind === 'pdf' && S.pdf){
    const p = await S.pdf.getPage(rec.src + 1);
    const base = p.getViewport({scale:1});
    const vp = p.getViewport({scale: CANON_W/base.width});
    rec.w = Math.round(vp.width);
    rec.h = Math.round(vp.height);
    cv.bg.width = rec.w; cv.bg.height = rec.h;
    const tmp = document.createElement('canvas');
    tmp.width = rec.w; tmp.height = rec.h;
    const tctx = tmp.getContext('2d');
    tctx.fillStyle = '#fff'; tctx.fillRect(0,0,rec.w,rec.h);
    try{ await p.getOperatorList(); }catch(e){}
    if(document.fonts && document.fonts.ready){
      try{ await document.fonts.ready; }catch(e){}
    }
    await p.render({canvasContext:tctx, viewport:vp}).promise;
    g.drawImage(tmp, 0, 0);
  }else if(rec.kind === 'photo' && rec.blobId){
    const brec = await dbGet('blobs', rec.blobId);
    const img = brec ? await loadImage(blobOf(brec)) : null;
    const w = CANON_W;
    const h = img ? Math.round(CANON_W * img.height / img.width) : Math.round(CANON_W*1.4142);
    rec.w = w; rec.h = h;
    cv.bg.width = w; cv.bg.height = h;
    g.fillStyle = '#fff'; g.fillRect(0,0,w,h);
    if(img) g.drawImage(img,0,0,w,h);
  }else{
    rec.w = CANON_W;
    rec.h = Math.round(CANON_W*1.4142);
    cv.bg.width = rec.w; cv.bg.height = rec.h;
    drawPaper(g, rec);
  }
}

function sizeLayers(){
  const rec = S.page;
  cv.st.width = rec.w; cv.st.height = rec.h;
  cv.hl.width = rec.w; cv.hl.height = rec.h;
  cv.ink.width = rec.w; cv.ink.height = rec.h;
  fitPage();
}

function fitPage(){
  const rec = S.page;
  if(!rec) return;
  const st = $('stage').getBoundingClientRect();
  const availW = st.width - 16;
  const availH = st.height - 16;
  if(availW <= 0 || availH <= 0) return;
  const k = Math.min(availW/rec.w, availH/rec.h);
  S.baseScale = k;
  if(!S.vz) S.vz = 1;
  if(!S.vx) S.vx = rec.w/2;
  if(!S.vy) S.vy = rec.h/2;
  const s2 = k * S.vz;
  S.scale = s2;
  const wrap = $('page-wrap');
  wrap.style.width = rec.w + 'px';
  wrap.style.height = rec.h + 'px';
  const dx = st.width/2 - S.vx*s2;
  const dy = st.height/2 - S.vy*s2;
  wrap.style.transformOrigin = '0 0';
  wrap.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + s2 + ')';
  const tl = $('text-layer');
  tl.style.width = rec.w + 'px';
  tl.style.height = rec.h + 'px';
  tl.style.transform = 'scale(1)';
  renderView();
}

/* ===== عرض الصفحة بجودة كاملة عند أي تكبير ===== */
let viewRAF = 0, viewTok = 0;
function queueView(){
  if(viewRAF) return;
  viewRAF = requestAnimationFrame(()=>{ viewRAF = 0; renderView(); });
}
function viewRect(){
  const rec = S.page || {w:CANON_W, h:CANON_W*1.4142};
  const st = $('stage').getBoundingClientRect();
  const s2 = Math.max(0.02, (S.baseScale || 0.25) * (S.vz || 1));
  const w = st.width / s2, h = st.height / s2;
  let x0 = (S.vx || rec.w/2) - w/2;
  let y0 = (S.vy || rec.h/2) - h/2;
  x0 = clamp(x0, -w*0.35, Math.max(-w*0.35, rec.w - w*0.65));
  y0 = clamp(y0, -h*0.35, Math.max(-h*0.35, rec.h - h*0.65));
  return {st, s:s2, x0, y0, w, h};
}
async function renderView(){
  if(!S.page) return;
  if(G.active) return;   // أثناء اللمس بنحوّل الصورة بس، مفيش إعادة رسم
  const tok = ++viewTok;
  const v = viewRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.max(1, Math.round(v.st.width * dpr));
  const H = Math.max(1, Math.round(v.st.height * dpr));
  const cvv = cv.view;
  if(!cvv) return;
  if(cvv.width !== W || cvv.height !== H){ cvv.width = W; cvv.height = H; }
  const px = W / v.w;
  const ctx = cvv.getContext('2d');
  ctx.setTransform(1,0,0,1,0,0);
  const dark = isDarkTint((S.page && S.page.tint) || 'white');
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bx = base.getContext('2d');
  bx.fillStyle = dark ? tintOf('dark').bg : '#e9e2d4';
  bx.fillRect(0,0,W,H);
  try{
    if(S.page.kind === 'pdf' && S.pdf){
      const pg = await S.pdf.getPage(S.page.src + 1);
      const v0 = pg.getViewport({scale:1});
      const k = (CANON_W / v0.width) * px;
      const vp = pg.getViewport({scale:k});
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.ceil(vp.width));
      off.height = Math.max(1, Math.ceil(vp.height));
      const offc = off.getContext('2d');
      await pg.render({canvasContext: offc, viewport: vp}).promise;
      bx.setTransform(1,0,0,1,0,0);
      bx.drawImage(off, -v.x0*px, -v.y0*px);
    }else if(S.page.kind === 'photo' && S.page.blobId){
      const brec = await dbGet('blobs', S.page.blobId);
      const im = brec ? await loadImage(blobOf(brec)) : null;
      bx.setTransform(1,0,0,1,-v.x0*px,-v.y0*px);
      if(im) bx.drawImage(im, 0, 0, S.page.w, S.page.h);
      bx.setTransform(1,0,0,1,0,0);
    }else{
      bx.setTransform(px,0,0,px,-v.x0*px,-v.y0*px);
      drawPaper(bx, S.page);
      bx.setTransform(1,0,0,1,0,0);
    }
  }catch(e){ console.error(e); }
  if(tok !== viewTok) return;
  const ic = base.getContext('2d');
  ic.setTransform(px,0,0,px,-v.x0*px,-v.y0*px);
  for(const im of (S.page.images||[])){
    const img = imgCache.get(im.blobId);
    if(img) ic.drawImage(img, im.x, im.y, im.w, im.h);
  }
  for(const sk of (S.stickers||[])) drawSticker(ic, sk, sk.x, sk.y, sk.size);
  const hl = document.createElement('canvas'); hl.width = W; hl.height = H;
  const hx = hl.getContext('2d'); hx.setTransform(px,0,0,px,-v.x0*px,-v.y0*px);
  const ink = document.createElement('canvas'); ink.width = W; ink.height = H;
  const ix = ink.getContext('2d'); ix.setTransform(px,0,0,px,-v.x0*px,-v.y0*px);
  for(const st of (S.strokes||[])){
    if(st.tool === 'highlighter') paintStroke(hx, st); else paintStroke(ix, st);
  }
  if(tok !== viewTok) return;
  ctx.drawImage(base, 0, 0);
  ctx.globalAlpha = dark ? .34 : .42;
  ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';
  ctx.drawImage(hl, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(ink, 0, 0);
  if(S.sel && S.sel.length){ drawLassoOverlay(ctx, v, px); }
}

function drawLassoOverlay(ctx, v, px){
  try{
    const b = selBounds();
    if(!b) return;
    ctx.save();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.strokeStyle = 'rgba(201,111,74,.9)';
    ctx.setLineDash([6,4]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect((b.x0 - v.x0)*px, (b.y0 - v.y0)*px, (b.x1-b.x0)*px, (b.y1-b.y0)*px);
    ctx.restore();
  }catch(e){}
}

/* ===== إدارة صفحات الدفتر ===== */
/* ===== نسخة احتياطية ===== */
function abToB64(ab){
  const bytes = new Uint8Array(ab);
  let bin = '';
  const step = 8192;
  for(let i=0;i<bytes.length;i+=step) bin += String.fromCharCode.apply(null, bytes.subarray(i, i+step));
  return btoa(bin);
}
function b64ToAb(b64){
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
async function exportBackup(){
  toast('بنجهّز النسخة…');
  try{
    const [docs, pages, blobs, folders] = await Promise.all([dbAll('docs'), dbAll('pages'), dbAll('blobs'), dbAll('folders')]);
    const pack = {
      app: 'daftar', v: 1, at: new Date().toISOString(),
      docs: docs.filter(d => !d.thumb || true).map(d => { const c = Object.assign({}, d); delete c.thumb; return c; }),
      pages, folders,
      blobs: blobs.map(b => ({id: b.id, type: b.type || '', data: abToB64(b.data)}))
    };
    const blob = new Blob([JSON.stringify(pack)], {type:'application/json'});
    const d = new Date();
    const stamp = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'نسخة احتياطية ' + stamp + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 20000);
    toast('النسخة نزلت في التنزيلات');
  }catch(e){ console.error(e); toast('مش قادرة أجهّز النسخة'); }
}
async function importBackup(file){
  toast('بنرجّع النسخة…');
  try{
    const pack = JSON.parse(await file.text());
    if(!pack || pack.app !== 'daftar' || !pack.docs){ toast('الملف ده مش نسخة من التطبيق'); return; }
    for(const b of (pack.blobs||[])){
      const have = await dbGet('blobs', b.id);
      if(!have) await dbPut('blobs', {id: b.id, type: b.type || 'application/octet-stream', data: b64ToAb(b.data)});
    }
    for(const p of (pack.pages||[])){ const have = await dbGet('pages', p.pid); if(!have) await dbPut('pages', p); }
    for(const f of (pack.folders||[])){ const have = await dbGet('folders', f.id); if(!have) await dbPut('folders', f); }
    let added = 0;
    for(const d of (pack.docs||[])){
      const have = await dbGet('docs', d.id);
      if(!have){ await dbPut('docs', d); added++; }
    }
    await renderLibrary();
    toast(added ? 'رجعت ' + added + ' دفتر' : 'كل الدفاتر موجودة بالفعل');
  }catch(e){ console.error(e); toast('الملف مش راضي يتقرأ'); }
}

/* ===== تصدير الدفتر PDF ===== */
async function pageToCanvas(rec, targetW){
  const scale = targetW / rec.w;
  const w = Math.round(rec.w * scale), h = Math.round(rec.h * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0,0,w,h);
  if(rec.kind === 'pdf' && S.pdf){
    try{
      const pg = await S.pdf.getPage(rec.src + 1);
      const v0 = pg.getViewport({scale:1});
      const vp = pg.getViewport({scale: (w / v0.width)});
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.ceil(vp.width));
      off.height = Math.max(1, Math.ceil(vp.height));
      await pg.render({canvasContext: off.getContext('2d'), viewport: vp}).promise;
      g.drawImage(off, 0, 0, w, h);
    }catch(e){ console.error(e); }
  }else if(rec.kind === 'photo' && rec.blobId){
    const brec = await dbGet('blobs', rec.blobId);
    const im = brec ? await loadImage(blobOf(brec)) : null;
    if(im) g.drawImage(im, 0, 0, w, h);
  }else{
    g.save(); g.scale(scale, scale);
    drawPaper(g, rec);
    g.restore();
  }
  g.save(); g.scale(scale, scale);
  for(const im of (rec.images||[])){
    let img = imgCache.get(im.blobId);
    if(!img){
      const b = await dbGet('blobs', im.blobId);
      if(b){ try{ img = await loadImage(blobOf(b)); imgCache.set(im.blobId, img); }catch(e){} }
    }
    if(img) g.drawImage(img, im.x, im.y, im.w, im.h);
  }
  for(const sk of (rec.stickers||[])) drawSticker(g, sk, sk.x, sk.y, sk.size);
  g.restore();
  const hl = document.createElement('canvas'); hl.width = w; hl.height = h;
  const hx = hl.getContext('2d'); hx.save(); hx.scale(scale, scale);
  const ink = document.createElement('canvas'); ink.width = w; ink.height = h;
  const ix = ink.getContext('2d'); ix.save(); ix.scale(scale, scale);
  for(const st of (rec.strokes||[])){
    if(st.tool === 'highlighter') paintStroke(hx, st); else paintStroke(ix, st);
  }
  const dark = isDarkTint(rec.tint || 'white');
  g.globalAlpha = dark ? .34 : .42;
  g.globalCompositeOperation = dark ? 'screen' : 'multiply';
  g.drawImage(hl, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.drawImage(ink, 0, 0);
  return c;
}

function jpegBytes(canvas){
  return new Promise(res => canvas.toBlob(async (blob)=>{
    const buf = await blob.arrayBuffer();
    res(new Uint8Array(buf));
  }, 'image/jpeg', 0.85));
}

function buildPdf(pages){   /* pages: [{jpeg:Uint8Array, w, h}] */
  const enc = new TextEncoder();
  const parts = [];
  let len = 0;
  const put = (x) => { const b = (typeof x === 'string') ? enc.encode(x) : x; parts.push(b); len += b.length; return b.length; };
  const offsets = [0];
  const obj = (n, body) => { offsets[n] = len; put(n + ' 0 obj\n'); put(body); put('\nendobj\n'); };
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  const kids = [];
  let num = 3;
  for(let i=0;i<n;i++){ kids.push(num + ' 0 R'); num += 3; }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
  num = 3;
  for(const pg of pages){
    const pw = 595, ph = Math.round(595 * pg.h / pg.w);
    const pageNum = num, imgNum = num + 1, cntNum = num + 2;
    obj(pageNum, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 ' + imgNum + ' 0 R >> >> /Contents ' + cntNum + ' 0 R >>');
    offsets[imgNum] = len;
    put(imgNum + ' 0 obj\n');
    put('<< /Type /XObject /Subtype /Image /Width ' + pg.w + ' /Height ' + pg.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.jpeg.length + ' >>\nstream\n');
    put(pg.jpeg);
    put('\nendstream\nendobj\n');
    const cs = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q';
    obj(cntNum, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
    num += 3;
  }
  const xrefPos = len;
  let xref = 'xref\n0 ' + (num) + '\n0000000000 65535 f \n';
  for(let i=1;i<num;i++){
    const o = String(offsets[i] || 0).padStart(10, '0');
    xref += o + ' 00000 n \n';
  }
  put(xref);
  put('trailer\n<< /Size ' + num + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');
  const out = new Uint8Array(len);
  let p = 0;
  for(const b of parts){ out.set(b, p); p += b.length; }
  return out;
}

async function exportDocPdf(){
  if(!S.doc) return;
  toast('بنجهّز الـ PDF…');
  try{
    const pages = [];
    for(const pid of S.doc.order){
      const rec = await dbGet('pages', pid);
      if(!rec) continue;
      rec.strokes = rec.strokes || []; rec.stickers = rec.stickers || []; rec.images = rec.images || [];
      const c = await pageToCanvas(rec, 1240);
      const jpeg = await jpegBytes(c);
      pages.push({jpeg, w: c.width, h: c.height});
    }
    if(!pages.length){ toast('مفيش صفحات تتصدّر'); return; }
    const bytes = buildPdf(pages);
    const blob = new Blob([bytes], {type:'application/pdf'});
    const name = (S.doc.title || 'notebook').replace(/[\\/:*?"<>|]+/g, ' ') + '.pdf';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 20000);
    toast('الـ PDF جاهز في التنزيلات');
  }catch(e){ console.error(e); toast('التصدير مش راضي يكمّل'); }
}

function newPid(){ return S.doc.id + '#' + Date.now().toString(36) + Math.random().toString(36).slice(2,5); }
async function addBlankPageAfter(){
  if(!S.doc) return;
  const pid = newPid();
  const paper = (S.page && S.page.paper === 'image') ? 'image' : ((S.page && S.page.paper) || S.doc.paper || 'lined');
  const tint = (S.page && S.page.tint) || S.doc.tint || 'white';
  const rec = {pid, docId:S.doc.id, kind:'blank', src:0, w:CANON_W, h:Math.round(CANON_W*1.4142),
               strokes:[], stickers:[], images:[], paper, tint};
  await dbPut('pages', rec);
  const at = S.pageIdx + 1;
  S.doc.order.splice(at, 0, pid);
  S.doc.updatedAt = Date.now();
  await dbPut('docs', S.doc);
  await goPage(at);
  updatePager();
  toast('صفحة فاضية اتضافت');
}
async function duplicatePage(){
  if(!S.doc || !S.page) return;
  const copy = JSON.parse(JSON.stringify(S.page));
  copy.pid = newPid();
  copy.docId = S.doc.id;
  if(copy.images && copy.images.length) copy.images = copy.images.map(im=>Object.assign({}, im, {id:uid()}));
  await dbPut('pages', copy);
  const at = S.pageIdx + 1;
  S.doc.order.splice(at, 0, copy.pid);
  S.doc.updatedAt = Date.now();
  await dbPut('docs', S.doc);
  await goPage(at);
  updatePager();
  toast('الصفحة اتنسخت');
}
async function deletePage(){
  if(!S.doc || !S.page) return;
  if(S.doc.order.length <= 1){ toast('لازم تفضل صفحة واحدة على الأقل'); return; }
  const pid = S.doc.order[S.pageIdx];
  await dbDel('pages', pid);
  S.doc.order.splice(S.pageIdx, 1);
  S.doc.updatedAt = Date.now();
  await dbPut('docs', S.doc);
  await goPage(Math.max(0, S.pageIdx - 1));
  updatePager();
  toast('الصفحة اتمسحت');
}
async function movePage(dir){
  if(!S.doc) return;
  const i = S.pageIdx, j = i + dir;
  if(j < 0 || j >= S.doc.order.length) return;
  const a = S.doc.order;
  const t = a[i]; a[i] = a[j]; a[j] = t;
  S.doc.updatedAt = Date.now();
  await dbPut('docs', S.doc);
  await goPage(j);
  updatePager();
  toast('الصفحة اتحركت');
}

function updatePager(){
  const n = S.doc ? S.doc.order.length : 1;
  $('page-label').textContent = (S.pageIdx+1) + ' من ' + n;
  $('btn-prev').disabled = S.pageIdx <= 0;
  $('btn-next').disabled = S.pageIdx >= n-1;
}

/* ---------------- الحفظ ---------------- */
function setSave(state){
  const box = $('save-state');
  const txt = $('save-text');
  if(state === 'saving'){ box.classList.add('saving'); txt.textContent = 'بيتحفظ…'; }
  else { box.classList.remove('saving'); txt.textContent = 'اتحفظ'; }
}
function scheduleSave(){
  if(!S.page) return;
  setSave('saving');
  clearTimeout(S.saveT);
  S.saveT = setTimeout(()=>{ saveNow(); }, 320);
}
async function saveNow(){
  if(!S.page || !S.doc) return;
  clearTimeout(S.saveT);
  S.page.strokes = S.strokes;
  S.page.stickers = S.stickers;
  try{
    await dbPut('pages', S.page);
    S.doc.updatedAt = Date.now();
    S.doc.lastPage = S.pageIdx;
    await dbPut('docs', S.doc);
    setSave('saved');
  }catch(e){ console.error(e); }
}

async function makeThumb(){
  const rec = S.page;
  if(!rec || !S.doc) return;
  try{
    const w = 240;
    const h = Math.round(240 * rec.h / rec.w);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0,0,w,h);
    g.drawImage(cv.bg, 0,0,w,h);
    g.drawImage(cv.st, 0,0,w,h);
    g.globalAlpha = .42;
    g.drawImage(cv.hl, 0,0,w,h);
    g.globalAlpha = 1;
    g.drawImage(cv.ink, 0,0,w,h);
    S.doc.thumb = c.toDataURL('image/jpeg', .72);
    await dbPut('docs', S.doc);
  }catch(e){ console.error(e); }
}

async function backToLibrary(){
  await saveNow();
  await makeThumb();
  S.doc = null; S.pdf = null; S.page = null;
  S.strokes = []; S.stickers = [];
  setTranslateMode(false);
  $('reader').classList.add('hidden');
  $('library').classList.remove('hidden');
  await renderLibrary();
}

async function deleteDoc(id){
  const doc = await dbGet('docs', id);
  if(!doc) return;
  for(const pid of (doc.order||[])){
    const rec = await dbGet('pages', pid);
    if(rec && rec.blobId) await dbDel('blobs', rec.blobId);
    await dbDel('pages', pid);
  }
  await dbDel('blobs', 'pdf:' + id);
  await dbDel('docs', id);
  await renderLibrary();
  toast('الدفتر اتمسح');
}

/* ============================================================
   الرسم والكتابة
   ============================================================ */
function penWidth(){
  return S.tool === 'highlighter' ? HL_SIZES[S.hlIdx] : SIZES[S.sizeIdx];
}
function layerFor(s){
  return s.tool === 'highlighter' ? cv.hl : cv.ink;
}
function drawSeg(ctx, a, b, color, width, style){
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(.6, width);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if(style === 'dash') ctx.setLineDash([Math.max(3,width*2.4), Math.max(2.5,width*1.8)]);
  if(style === 'pencil') ctx.globalAlpha = .82;
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  ctx.restore();
}
function paintStroke(ctx, s){
  const pts = s.pts;
  if(!pts || !pts.length) return;
  if(pts.length === 1){
    ctx.save();
    ctx.fillStyle = s.color;
    if(s.style === 'pencil') ctx.globalAlpha = .82;
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], Math.max(.8, pts[0][2]/2), 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
    return;
  }
  for(let i=1;i<pts.length;i++){
    drawSeg(ctx, pts[i-1], pts[i], s.color, pts[i][2] || s.size, s.style);
  }
}
function redrawAll(){
  const rec = S.page;
  if(!rec) return;
  cv.hl.getContext('2d').clearRect(0,0,rec.w,rec.h);
  cv.ink.getContext('2d').clearRect(0,0,rec.w,rec.h);
  drawStickers();
  for(const s of S.strokes) paintStroke(layerFor(s).getContext('2d'), s);
  if(S.zoomOn) queueZoomRender();
}
function pagePoint(ev){
  const v = viewRect();
  const r = v.st;
  return [ v.x0 + (ev.clientX - r.left) / v.s,
           v.y0 + (ev.clientY - r.top) / v.s ];
}
function pressureOf(ev){
  if(ev.pointerType === 'pen' && ev.pressure > 0) return clamp(.4 + ev.pressure, .4, 1.4);
  return 1;
}

let cur = null;
function beginAt(p, pressure){
  if(S.tool === 'eraser'){ cur = {erase:true}; eraseAt(p[0], p[1]); return; }
  const w = penWidth() * pressure;
  const st = {tool:S.tool, color:S.color, size:penWidth(), style:S.style, pts:[[p[0],p[1],w]]};
  cur = {stroke:st};
  const ctx = layerFor(st).getContext('2d');
  ctx.save();
  ctx.fillStyle = st.color;
  if(st.style === 'pencil') ctx.globalAlpha = .82;
  ctx.beginPath();
  ctx.arc(p[0], p[1], Math.max(.8, w/2), 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}
function moveTo(p, pressure){
  if(!cur) return;
  if(cur.erase){ eraseAt(p[0], p[1]); return; }
  const st = cur.stroke;
  const last = st.pts[st.pts.length-1];
  const w = st.size * pressure;
  const pt = [p[0], p[1], w];
  st.pts.push(pt);
  drawSeg(layerFor(st).getContext('2d'), last, pt, st.color, w, st.style);
  queueView();
  if(S.zoomOn) queueZoomRender();
}
function finishStroke(){
  if(!cur) return;
  const c = cur;
  cur = null;
  if(c.erase){ scheduleSave(); return; }
  S.strokes.push(c.stroke);
  S.undo.push({type:'add'});
  S.redo = [];
  afterStroke(c.stroke);
}
function afterStroke(st){
  scheduleSave();
  if(S.zoomOn){
    const g = zoomGeom();
    const last = st.pts[st.pts.length-1];
    if(last && last[0] < g.x0 + g.halfW*2*0.17){
      S.zoomX = clamp(S.zoomX - g.halfW*0.9, 0, S.page.w);
      S.zoomY = clamp(last[1], 0, S.page.h);
    }
    renderZoom();
  }
}

/* ---------------- الممحاة ---------------- */
function hitStroke(s, x, y, r){
  const lim = r + s.size/2;
  const lim2 = lim*lim;
  const pts = s.pts;
  for(let i=0;i<pts.length;i++){
    const dx = pts[i][0]-x, dy = pts[i][1]-y;
    if(dx*dx + dy*dy <= lim2) return true;
    if(i>0){
      const ax=pts[i-1][0], ay=pts[i-1][1], bx=pts[i][0], by=pts[i][1];
      const vx=bx-ax, vy=by-ay;
      const len2 = vx*vx + vy*vy || 1;
      let t = ((x-ax)*vx + (y-ay)*vy)/len2;
      t = clamp(t,0,1);
      const px = ax+vx*t, py = ay+vy*t;
      const ddx = px-x, ddy = py-y;
      if(ddx*ddx + ddy*ddy <= lim2) return true;
    }
  }
  return false;
}
function eraseAt(x, y){
  const r = 24;
  const keep = [];
  const removed = [];
  for(let i=0;i<S.strokes.length;i++){
    const s = S.strokes[i];
    if(hitStroke(s, x, y, r)) removed.push({s, idx:i});
    else keep.push(s);
  }
  if(!removed.length) return;
  S.strokes = keep;
  S.undo.push({type:'erase', items:removed});
  S.redo = [];
  redrawAll();
  scheduleSave();
}

/* ---------------- تراجع / إعادة ---------------- */
function undo(){
  const a = S.undo.pop();
  if(!a) return;
  if(a.type === 'add'){
    const st = S.strokes.pop();
    if(st) S.redo.push({type:'add', stroke:st});
  }else{
    const items = a.items.slice().sort((p,q)=>p.idx-q.idx);
    for(const it of items) S.strokes.splice(it.idx, 0, it.s);
    S.redo.push({type:'erase', items});
  }
  redrawAll();
  scheduleSave();
}
function redo(){
  const a = S.redo.pop();
  if(!a) return;
  if(a.type === 'add'){
    if(a.stroke){ S.strokes.push(a.stroke); S.undo.push({type:'add'}); }
  }else{
    const set = new Set(a.items.map(it=>it.s));
    S.strokes = S.strokes.filter(s=>!set.has(s));
    S.undo.push({type:'erase', items:a.items});
  }
  redrawAll();
  scheduleSave();
}

/* ============================================================
   مربع التكبير
   ============================================================ */
let zoomRAF = 0;
function queueZoomRender(){
  if(zoomRAF) return;
  zoomRAF = requestAnimationFrame(()=>{ zoomRAF = 0; renderZoom(); });
}
function zoomGeom(){
  const r = cv.zoom.getBoundingClientRect();
  const s = Math.max(.05, (S.scale || .25) * S.zoomZ);
  const halfW = Math.max(1, (r.width/2)/s);
  const halfH = Math.max(1, (r.height/2)/s);
  const rec = S.page || {w:CANON_W, h:CANON_W*1.4142};
  const x0 = clamp(S.zoomX - halfW, 0, Math.max(0, rec.w - 2*halfW));
  const y0 = clamp(S.zoomY - halfH, 0, Math.max(0, rec.h - 2*halfH));
  return {r, s, halfW, halfH, x0, y0};
}
function renderZoom(){
  if(!S.page || !S.zoomOn) return;
  const g = zoomGeom();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.max(1, Math.round(g.r.width * dpr));
  const H = Math.max(1, Math.round(g.r.height * dpr));
  if(cv.zoom.width !== W || cv.zoom.height !== H){ cv.zoom.width = W; cv.zoom.height = H; }
  const ctx = cv.zoom.getContext('2d');
  const sw = g.halfW*2, sh = g.halfH*2;
  const dark = isDarkTint((S.page && S.page.tint) || 'white');
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle = dark ? tintOf('dark').bg : '#fff';
  ctx.fillRect(0,0,W,H);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(cv.bg, g.x0, g.y0, sw, sh, 0, 0, W, H);
  ctx.drawImage(cv.st, g.x0, g.y0, sw, sh, 0, 0, W, H);
  ctx.globalAlpha = dark ? .34 : .42;
  ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';
  ctx.drawImage(cv.hl, g.x0, g.y0, sw, sh, 0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(cv.ink, g.x0, g.y0, sw, sh, 0, 0, W, H);
  ctx.strokeStyle = 'rgba(47,93,80,.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, H*0.66);
  ctx.lineTo(W, H*0.66);
  ctx.stroke();
  positionZoomMap();
  scheduleZoomCrisp(g, W, H, dark);
}

/* إعادة رسم حادة عند التكبير العالي: الورق والخطوط من البيانات مش من صورة مكبّرة */
let zoomCrispT = 0, zoomCrispTok = 0;
function scheduleZoomCrisp(g, W, H, dark){
  if((S.zoomZ || 1) < 2.2) return;
  clearTimeout(zoomCrispT);
  const tok = ++zoomCrispTok;
  zoomCrispT = setTimeout(()=>{ renderZoomCrisp(g, W, H, dark, tok); }, 190);
}
async function renderZoomCrisp(g, W, H, dark, tok){
  if(!S.page || !S.zoomOn || tok !== zoomCrispTok) return;
  const px = W / (g.halfW*2);
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bx = base.getContext('2d');
  bx.fillStyle = dark ? tintOf('dark').bg : '#fff';
  bx.fillRect(0,0,W,H);
  try{
    if(S.page.kind === 'pdf' && S.pdf){
      const pg = await S.pdf.getPage(S.page.src + 1);
      const v0 = pg.getViewport({scale:1});
      const k = (CANON_W / v0.width) * px;
      const vp = pg.getViewport({scale:k});
      bx.setTransform(1,0,0,1,-g.x0*px,-g.y0*px);
      await pg.render({canvasContext: bx, viewport: vp}).promise;
      bx.setTransform(1,0,0,1,0,0);
    }else{
      bx.setTransform(px,0,0,px,-g.x0*px,-g.y0*px);
      drawPaper(bx, S.page);
      bx.setTransform(1,0,0,1,0,0);
    }
    if(tok !== zoomCrispTok) return;
    const imgCtx = base.getContext('2d');
    imgCtx.setTransform(px,0,0,px,-g.x0*px,-g.y0*px);
    for(const im of (S.page.images||[])){
      const img = imgCache.get(im.blobId);
      if(img) imgCtx.drawImage(img, im.x, im.y, im.w, im.h);
    }
    for(const sk of S.stickers) drawSticker(imgCtx, sk, sk.x, sk.y, sk.size);
    const hl = document.createElement('canvas');
    hl.width = W; hl.height = H;
    const hx = hl.getContext('2d');
    hx.setTransform(px,0,0,px,-g.x0*px,-g.y0*px);
    const ink = document.createElement('canvas');
    ink.width = W; ink.height = H;
    const ix = ink.getContext('2d');
    ix.setTransform(px,0,0,px,-g.x0*px,-g.y0*px);
    for(const st of S.strokes){
      if(st.tool === 'highlighter') paintStroke(hx, st); else paintStroke(ix, st);
    }
    if(tok !== zoomCrispTok) return;
    const ctx = cv.zoom.getContext('2d');
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle = dark ? tintOf('dark').bg : '#fff';
    ctx.fillRect(0,0,W,H);
    ctx.drawImage(base, 0, 0);
    ctx.globalAlpha = dark ? .34 : .42;
    ctx.globalCompositeOperation = dark ? 'screen' : 'multiply';
    ctx.drawImage(hl, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(ink, 0, 0);
    ctx.strokeStyle = 'rgba(47,93,80,.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H*0.66);
    ctx.lineTo(W, H*0.66);
    ctx.stroke();
  }catch(e){ console.error(e); }
}

function positionZoomMap(){
  const m = $('zoom-map');
  if(!S.zoomOn || !S.page){ m.classList.add('hidden'); return; }
  const g = zoomGeom();
  m.classList.remove('hidden');
  m.style.left = (g.x0 / S.page.w * 100) + '%';
  m.style.top = (g.y0 / S.page.h * 100) + '%';
  m.style.width = (g.halfW*2 / S.page.w * 100) + '%';
  m.style.height = (g.halfH*2 / S.page.h * 100) + '%';
}
function zoomPoint(ev){
  const g = zoomGeom();
  const r = g.r;
  const px = (ev.clientX - r.left) / r.width;
  const py = (ev.clientY - r.top) / r.height;
  return [ g.x0 + px * g.halfW*2, g.y0 + py * g.halfH*2 ];
}
function setZoomOn(on){
  S.zoomOn = !!on;
  $('zoom-panel').classList.toggle('hidden', !S.zoomOn);
  $('btn-zoom').classList.toggle('on', S.zoomOn);
  if(S.zoomOn){
    if(!S.zoomX || !S.zoomY){ S.zoomX = S.page.w/2; S.zoomY = S.page.h*0.3; }
    fitPage();
    const hint = document.querySelector('.zoom-hint');
    if(hint){
      hint.style.opacity = '1';
      clearTimeout(window.__hintT);
      window.__hintT = setTimeout(()=>{ hint.style.opacity = '0'; }, 4000);
    }
    requestAnimationFrame(()=>renderZoom());
  }else{
    $('zoom-map').classList.add('hidden');
    fitPage();
  }
}
function setZoomLevel(z){
  S.zoomZ = clamp(z, 1.5, 12);
  $('zoom-level').textContent = (Math.round(S.zoomZ*10)/10) + '×';
  $('zoom-level').title = 'دوس للتكبير الأقصى';
  renderZoom();
}

/* ============================================================
   الستيكرز
   ============================================================ */
const STICKERS = [
  {key:'star'}, {key:'heart'}, {key:'check'}, {key:'cross'},
  {key:'arrowL'}, {key:'arrowR'}, {key:'flag'}, {key:'bulb'},
  {key:'badge', text:'مهم', color:'#b5372a'},
  {key:'badge', text:'احفظ', color:'#1f6f5c'},
  {key:'badge', text:'امتحان', color:'#3b3fa0'},
  {key:'num', text:'1'}, {key:'num', text:'2'}, {key:'num', text:'3'},
  {key:'tape'}, {key:'question'}
];

function drawSticker(ctx, sk, cx, cy, size){
  const s = size;
  ctx.save();
  ctx.translate(cx, cy);
  if(sk.rot) ctx.rotate(sk.rot);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const key = sk.key;
  if(key === 'star'){
    const R = s/2, r = R*0.46;
    ctx.beginPath();
    for(let i=0;i<10;i++){
      const a = -Math.PI/2 + i*Math.PI/5;
      const rad = i%2 ? r : R;
      const x = Math.cos(a)*rad, y = Math.sin(a)*rad;
      i ? ctx.lineTo(x,y) : ctx.moveTo(x,y);
    }
    ctx.closePath();
    ctx.fillStyle = '#f5c04a'; ctx.fill();
    ctx.strokeStyle = '#d69a1f'; ctx.lineWidth = s*0.045; ctx.stroke();
  }else if(key === 'heart'){
    const R = s/2;
    ctx.beginPath();
    ctx.moveTo(0, R*0.72);
    ctx.bezierCurveTo(-R*1.5, -R*0.25, -R*0.62, -R*1.15, 0, -R*0.42);
    ctx.bezierCurveTo(R*0.62, -R*1.15, R*1.5, -R*0.25, 0, R*0.72);
    ctx.closePath();
    ctx.fillStyle = '#d9534f'; ctx.fill();
  }else if(key === 'check' || key === 'cross'){
    const R = s/2;
    ctx.beginPath(); ctx.arc(0,0,R*0.92,0,Math.PI*2);
    ctx.fillStyle = key === 'check' ? '#3f9d6a' : '#c0392b'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = s*0.13;
    if(key === 'check'){
      ctx.beginPath(); ctx.moveTo(-R*0.42, 0); ctx.lineTo(-R*0.08, R*0.36); ctx.lineTo(R*0.46, -R*0.36); ctx.stroke();
    }else{
      ctx.beginPath(); ctx.moveTo(-R*0.34,-R*0.34); ctx.lineTo(R*0.34,R*0.34);
      ctx.moveTo(R*0.34,-R*0.34); ctx.lineTo(-R*0.34,R*0.34); ctx.stroke();
    }
  }else if(key === 'arrowL' || key === 'arrowR'){
    const R = s/2, dir = key === 'arrowL' ? -1 : 1;
    ctx.fillStyle = '#2f6fb5';
    ctx.beginPath();
    ctx.moveTo(dir*R, 0);
    ctx.lineTo(dir*R*0.1, -R*0.42);
    ctx.lineTo(dir*R*0.1, -R*0.16);
    ctx.lineTo(-dir*R, -R*0.16);
    ctx.lineTo(-dir*R, R*0.16);
    ctx.lineTo(dir*R*0.1, R*0.16);
    ctx.lineTo(dir*R*0.1, R*0.42);
    ctx.closePath();
    ctx.fill();
  }else if(key === 'flag'){
    const R = s/2;
    ctx.strokeStyle = '#5b5f66'; ctx.lineWidth = s*0.07;
    ctx.beginPath(); ctx.moveTo(-R*0.45,-R*0.85); ctx.lineTo(-R*0.45,R*0.9); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-R*0.45,-R*0.82);
    ctx.lineTo(R*0.7,-R*0.5);
    ctx.lineTo(-R*0.45,-R*0.14);
    ctx.closePath();
    ctx.fillStyle = '#b5372a'; ctx.fill();
  }else if(key === 'bulb'){
    const R = s/2;
    ctx.beginPath(); ctx.arc(0,-R*0.14,R*0.58,Math.PI*0.15,Math.PI*0.85,true);
    ctx.fillStyle = '#f5c04a'; ctx.fill();
    ctx.fillStyle = '#8a8f98';
    ctx.fillRect(-R*0.24, R*0.4, R*0.48, R*0.14);
    ctx.fillRect(-R*0.18, R*0.58, R*0.36, R*0.12);
  }else if(key === 'badge'){
    const txt = sk.text || 'مهم';
    ctx.font = '700 ' + (s*0.42) + 'px "IBM Plex Sans Arabic", system-ui, sans-serif';
    const w = Math.max(s*0.9, ctx.measureText(txt).width + s*0.34);
    const h = s*0.62;
    const x = -w/2, y = -h/2, r = h*0.28;
    ctx.beginPath();
    ctx.moveTo(x+r, y);
    ctx.arcTo(x+w, y, x+w, y+h, r);
    ctx.arcTo(x+w, y+h, x, y+h, r);
    ctx.arcTo(x, y+h, x, y, r);
    ctx.arcTo(x, y, x+w, y, r);
    ctx.closePath();
    ctx.fillStyle = sk.color || '#b5372a';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 0, h*0.03);
  }else if(key === 'num'){
    const R = s/2;
    ctx.beginPath(); ctx.arc(0,0,R*0.9,0,Math.PI*2);
    ctx.fillStyle = '#2f5d50'; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + (s*0.62) + 'px "IBM Plex Sans Arabic", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(sk.text || '1', 0, s*0.02);
  }else if(key === 'question'){
    const R = s/2;
    ctx.beginPath(); ctx.arc(0,0,R*0.9,0,Math.PI*2);
    ctx.fillStyle = '#e8952f'; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + (s*0.6) + 'px "IBM Plex Sans Arabic", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('؟', 0, s*0.02);
  }else if(key === 'tape'){
    const w = s*1.1, h = s*0.42;
    ctx.save();
    ctx.rotate(-.06);
    ctx.fillStyle = 'rgba(240,201,60,.55)';
    ctx.fillRect(-w/2, -h/2, w, h);
    ctx.strokeStyle = 'rgba(214,154,31,.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-w/2, -h/2, w, h);
    ctx.restore();
  }
  ctx.restore();
}

function drawStickers(){
  const rec = S.page;
  if(!rec) return;
  const ctx = cv.st.getContext('2d');
  ctx.clearRect(0,0,rec.w,rec.h);
  for(const sk of S.stickers) drawSticker(ctx, sk, sk.x, sk.y, sk.size);
}

function buildStickers(){
  const box = $('sticker-list');
  box.innerHTML = '';
  for(const def of STICKERS){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sticker-item';
    b.setAttribute('aria-label', 'ستيكر');
    const c = document.createElement('canvas');
    c.width = 88; c.height = 88;
    const ctx = c.getContext('2d');
    drawSticker(ctx, {key:def.key, text:def.text, color:def.color}, 44, 44, 64);
    b.appendChild(c);
    b.addEventListener('click', ()=>addSticker(def));
    box.appendChild(b);
  }
}

function addSticker(def){
  if(!S.page) return;
  const st = {
    id: uid(), key: def.key, text: def.text || '', color: def.color || '',
    x: S.page.w/2, y: S.page.h*0.3, size: S.page.w*0.13, rot: 0
  };
  S.stickers.push(st);
  S.tool = 'sticker';
  setToolUI();
  drawStickers();
  scheduleSave();
  toast('اسحب الستيكر لمكانه على الصفحة');
}

function startStickerDrag(ev){
  const p = pagePoint(ev);
  for(let i=S.stickers.length-1;i>=0;i--){
    const sk = S.stickers[i];
    const halfW = sk.size*0.75, halfH = sk.size*0.6;
    if(Math.abs(p[0]-sk.x) < halfW && Math.abs(p[1]-sk.y) < halfH){
      S.dragSt = {sk, dx: sk.x - p[0], dy: sk.y - p[1]};
      cv.view.setPointerCapture(ev.pointerId);
      activePointer = ev.pointerId;
      return true;
    }
  }
  return false;
}

/* ============================================================
   الأشكال
   ============================================================ */
let shapeDef = 'rect';

function sampleShape(kind, a, b, w){
  const pts = [];
  const push = (x,y)=>pts.push([x,y,w]);
  const x0 = Math.min(a[0],b[0]), x1 = Math.max(a[0],b[0]);
  const y0 = Math.min(a[1],b[1]), y1 = Math.max(a[1],b[1]);
  if(kind === 'line'){
    for(let i=0;i<=24;i++){ const t=i/24; push(a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t); }
  }else if(kind === 'rect'){
    for(let i=0;i<=10;i++){ const t=i/10; push(x0+(x1-x0)*t, y0); }
    for(let i=0;i<=10;i++){ const t=i/10; push(x1, y0+(y1-y0)*t); }
    for(let i=0;i<=10;i++){ const t=i/10; push(x1-(x1-x0)*t, y1); }
    for(let i=0;i<=10;i++){ const t=i/10; push(x0, y1-(y1-y0)*t); }
  }else if(kind === 'ellipse'){
    const cx=(x0+x1)/2, cy=(y0+y1)/2, rx=Math.max(1,(x1-x0)/2), ry=Math.max(1,(y1-y0)/2);
    for(let i=0;i<=48;i++){ const t=i/48*Math.PI*2; push(cx+Math.cos(t)*rx, cy+Math.sin(t)*ry); }
  }else if(kind === 'arrow'){
    for(let i=0;i<=20;i++){ const t=i/20; push(a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t); }
    const ang = Math.atan2(b[1]-a[1], b[0]-a[0]);
    const hl = Math.max(18, w*4);
    for(const d of [Math.PI*0.82, -Math.PI*0.82]){
      for(let i=0;i<=8;i++){ const t=i/8; push(b[0]+Math.cos(ang+d)*hl*t, b[1]+Math.sin(ang+d)*hl*t); }
    }
  }
  return pts;
}

function paintShape(ctx, s){
  const a = s.a, b = s.b;
  if(!a || !b) return;
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.lineWidth = Math.max(1, s.size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if(s.style === 'dash') ctx.setLineDash([s.size*2.4, s.size*1.8]);
  if(s.style === 'pencil') ctx.globalAlpha = .82;
  ctx.beginPath();
  if(s.shape === 'rect'){
    ctx.rect(Math.min(a[0],b[0]), Math.min(a[1],b[1]), Math.abs(b[0]-a[0]), Math.abs(b[1]-a[1]));
  }else if(s.shape === 'ellipse'){
    const cx=(a[0]+b[0])/2, cy=(a[1]+b[1])/2;
    ctx.ellipse(cx, cy, Math.max(1,Math.abs(b[0]-a[0])/2), Math.max(1,Math.abs(b[1]-a[1])/2), 0, 0, Math.PI*2);
  }else{
    ctx.moveTo(a[0],a[1]);
    ctx.lineTo(b[0],b[1]);
    if(s.shape === 'arrow'){
      const ang = Math.atan2(b[1]-a[1], b[0]-a[0]);
      const hl = Math.max(18, s.size*4);
      ctx.moveTo(b[0]+Math.cos(ang+Math.PI*0.82)*hl, b[1]+Math.sin(ang+Math.PI*0.82)*hl);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(b[0]+Math.cos(ang-Math.PI*0.82)*hl, b[1]+Math.sin(ang-Math.PI*0.82)*hl);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function paintAny(ctx, s){
  if(s.tool === 'shape') paintShape(ctx, s);
  else paintStroke(ctx, s);
}

/* ============================================================
   اللاسو
   ============================================================ */
function pointInPoly(x, y, poly){
  let inside = false;
  for(let i=0, j=poly.length-1; i<poly.length; j=i++){
    const xi=poly[i][0], yi=poly[i][1], xj=poly[j][0], yj=poly[j][1];
    if(((yi>y) !== (yj>y)) && (x < (xj-xi)*(y-yi)/((yj-yi)||1e-9)+xi)) inside = !inside;
  }
  return inside;
}
function strokeInPoly(s, poly){
  const pts = s.pts || [];
  if(!pts.length) return false;
  let n = 0;
  const step = Math.max(1, Math.floor(pts.length/40));
  let total = 0;
  for(let i=0;i<pts.length;i+=step){ total++; if(pointInPoly(pts[i][0], pts[i][1], poly)) n++; }
  return total > 0 && n/total >= .45;
}
function selBounds(){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const s of S.sel){
    for(const p of (s.pts||[])){
      if(p[0]<x0)x0=p[0]; if(p[0]>x1)x1=p[0];
      if(p[1]<y0)y0=p[1]; if(p[1]>y1)y1=p[1];
    }
  }
  if(x0===Infinity) return null;
  const pad = 14;
  return {x0:x0-pad, y0:y0-pad, x1:x1+pad, y1:y1+pad};
}
function paintSelection(ctx){
  const b = selBounds();
  if(!b) return;
  ctx.save();
  ctx.setLineDash([10,8]);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#2f5d70';
  ctx.strokeRect(b.x0, b.y0, b.x1-b.x0, b.y1-b.y0);
  ctx.restore();
}

/* ============================================================
   صور على الصفحة
   ============================================================ */
const imgCache = new Map();

async function preloadImages(){
  const rec = S.page;
  if(!rec || !rec.images) return;
  for(const im of rec.images){
    if(imgCache.has(im.blobId)) continue;
    const b = await dbGet('blobs', im.blobId);
    if(b){ try{ imgCache.set(im.blobId, await loadImage(blobOf(b))); }catch(e){} }
  }
}
function drawImages(){
  const rec = S.page;
  if(!rec || !rec.images) return;
  const ctx = cv.st.getContext('2d');
  for(const im of rec.images){
    const img = imgCache.get(im.blobId);
    if(img) ctx.drawImage(img, im.x, im.y, im.w, im.h);
    else { ctx.fillStyle = '#f0ece1'; ctx.fillRect(im.x, im.y, im.w, im.h); }
  }
}
function drawStickers(){
  const rec = S.page;
  if(!rec) return;
  const ctx = cv.st.getContext('2d');
  ctx.clearRect(0,0,rec.w,rec.h);
  drawImages();
  for(const sk of S.stickers) drawSticker(ctx, sk, sk.x, sk.y, sk.size);
}

async function insertPhotoOnPage(file){
  if(!S.page) return;
  try{
    const buf = await file.arrayBuffer();
    const type = file.type || 'image/jpeg';
    const blob = new Blob([buf], {type});
    const img = await loadImage(blob);
    const blobId = 'img:' + uid();
    await dbPut('blobs', {id:blobId, data:buf, type});
    imgCache.set(blobId, img);
    const rec = S.page;
    rec.images = rec.images || [];
    const w = Math.round(rec.w * 0.46);
    const h = Math.round(w * img.height / img.width);
    rec.images.push({id:uid(), blobId, x: Math.round((rec.w-w)/2), y: Math.round(rec.h*0.10), w, h});
    S.tool = 'sticker';
    setToolUI();
    drawStickers();
    queueView();
    scheduleSave();
    toast('الصورة نزلت على الصفحة، اسحبها لمكانها واكتب فوقها');
  }catch(e){
    console.error(e);
    toast('الصورة مش راضية تنزل');
  }
}

/* ============================================================
   ورق الصفحة
   ============================================================ */
function drawPaper(g, rec){
  const pattern = rec.paper || 'lined';
  const t = tintOf(rec.tint || 'white');
  if(pattern === 'image'){
    g.fillStyle = t.bg; g.fillRect(0,0,rec.w,rec.h);
    const im = S.paperImg;
    if(im){
      const s0 = Math.max(rec.w / im.naturalWidth, rec.h / im.naturalHeight);
      const w = im.naturalWidth * s0, h = im.naturalHeight * s0;
      g.drawImage(im, (rec.w - w)/2, (rec.h - h)/2, w, h);
    }
    return;
  }
  g.fillStyle = t.bg;
  g.fillRect(0,0,rec.w,rec.h);
  if(pattern === 'plain') return;
  const step = pattern === 'wide' ? 64 : (pattern === 'graph' ? 30 : 46);
  if(pattern === 'dots'){
    g.fillStyle = t.line;
    for(let y=step;y<rec.h;y+=step){
      for(let x=step;x<rec.w;x+=step){
        g.beginPath(); g.arc(x,y,2.2,0,Math.PI*2); g.fill();
      }
    }
    return;
  }
  g.strokeStyle = t.line;
  g.lineWidth = 2;
  for(let y=step;y<rec.h;y+=step){
    g.beginPath(); g.moveTo(0,y); g.lineTo(rec.w,y); g.stroke();
  }
  if(pattern === 'grid' || pattern === 'graph'){
    for(let x=step;x<rec.w;x+=step){
      g.beginPath(); g.moveTo(x,0); g.lineTo(x,rec.h); g.stroke();
    }
  }
}

/* ============================================================
   المجلدات
   ============================================================ */
let activeFolder = null;

async function renderFolders(){
  const folders = await dbAll('folders');
  const box = $('folders');
  box.innerHTML = '';
  const mk = (label, id, add) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (add ? ' add' : '') + (!add && activeFolder === id ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', async () => {
      if(add){ askText('اسم المجلد الجديد', '', async (name)=>{
        if(!name) return;
        await dbPut('folders', {id:uid(), name, createdAt:Date.now()});
        await renderFolders(); await renderLibrary();
      }); return; }
      activeFolder = id;
      await renderFolders(); await renderLibrary();
    });
    box.appendChild(b);
  };
  mk('الكل', null, false);
  for(const f of folders) mk(f.name, f.id, false);
  mk('+ مجلد', null, true);
}

/* ============================================================
   طبقة النص + الترجمة
   ============================================================ */
async function buildTextLayer(){
  const layer = $('text-layer');
  layer.innerHTML = '';
  const rec = S.page;
  if(!rec || rec.kind !== 'pdf' || !S.pdf) return;
  try{
    const p = await S.pdf.getPage(rec.src + 1);
    const base = p.getViewport({scale:1});
    const vp = p.getViewport({scale: CANON_W/base.width});
    const tc = await p.getTextContent();
    const mc = document.createElement('canvas').getContext('2d');
    for(const it of tc.items){
      if(!it.str || !it.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(vp.transform, it.transform);
      const fh = Math.hypot(tx[2], tx[3]);
      if(!fh || !isFinite(fh)) continue;
      const span = document.createElement('span');
      span.textContent = it.str;
      span.style.left = tx[4].toFixed(1) + 'px';
      span.style.top = (tx[5] - fh).toFixed(1) + 'px';
      span.style.fontSize = fh.toFixed(1) + 'px';
      mc.font = fh + 'px sans-serif';
      const mw = mc.measureText(it.str).width || 1;
      const target = (it.width || mw) * vp.scale;
      span.style.transform = 'scaleX(' + (target/mw).toFixed(3) + ')';
      layer.appendChild(span);
    }
  }catch(e){ console.error(e); }
}

function setTranslateMode(on){
  S.trMode = !!on;
  $('text-layer').classList.toggle('on', S.trMode);
  document.body.classList.toggle('tr-mode', S.trMode);
  $('tr-bar').classList.toggle('hidden', !S.trMode);
  $('btn-translate').classList.toggle('on', S.trMode);
  if(S.trMode){
    closeShelf();
    toast('علّم على كلمة في الصفحة، أو اكتبها في الخانة وترجمها');
  }else{
    const out = $('tr-out');
    out.textContent = '';
    out.classList.remove('err');
  }
}

function isArabicText(t){ return /[\u0600-\u06FF]/.test(t); }

async function translateToArabic(text){
  const target = isArabicText(text) ? 'en' : 'ar';
  try{
    const u = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + target +
              '&dt=t&q=' + encodeURIComponent(text);
    const r = await fetch(u, {cache:'no-store'});
    if(r.ok){
      const j = await r.json();
      const t = (j && j[0] || []).map(seg => seg && seg[0]).filter(Boolean).join(' ').trim();
      if(t) return t;
    }
  }catch(e){}
  const pair = target === 'ar' ? 'en|ar' : 'ar|en';
  const r2 = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) +
                         '&langpair=' + pair, {cache:'no-store'});
  if(!r2.ok) throw new Error('translate http ' + r2.status);
  const j2 = await r2.json();
  const t2 = j2 && j2.responseData && j2.responseData.translatedText;
  if(t2 && !/MYMEMORY WARNING/i.test(t2)) return t2;
  throw new Error('no translation');
}

async function translateNow(){
  const out = $('tr-out');
  const q = ($('tr-input').value || '').trim();
  out.classList.remove('err');
  if(!q){
    out.textContent = 'علّم على كلمة في الصفحة الأول، أو اكتبها هنا.';
    out.classList.add('err');
    return;
  }
  if(!navigator.onLine){
    out.textContent = 'الترجمة هي الحاجة الوحيدة اللي محتاجة نت. باقي التطبيق شغال عادي.';
    out.classList.add('err');
    return;
  }
  out.textContent = 'بيدور على المعنى…';
  try{
    const ar = await translateToArabic(q);
    out.textContent = ar;
  }catch(e){
    console.error(e);
    out.textContent = navigator.onLine
      ? 'الترجمة مش راضية تشتغل دلوقتي، جرب تاني بعد شوية.'
      : 'النت واقف، والترجمة محتاجة نت.';
    out.classList.add('err');
  }
}

/* ============================================================
   الأحداث
   ============================================================ */
let activePointer = null;

function redrawAllWith(extra){
  const rec = S.page;
  if(!rec) return;
  cv.hl.getContext('2d').clearRect(0,0,rec.w,rec.h);
  const ictx = cv.ink.getContext('2d');
  ictx.clearRect(0,0,rec.w,rec.h);
  drawStickers();
  for(const s of S.strokes) paintAny(layerFor(s).getContext('2d'), s);
  if(extra) paintAny(ictx, extra);
  if(S.sel && S.sel.length) paintSelection(ictx);
  if(S.zoomOn) queueZoomRender();
}
function redrawAll(){ redrawAllWith(null); queueView(); }

function drawLassoPath(){
  if(!cur || !cur.lasso) return;
  const ctx = cv.ink.getContext('2d');
  const p = cur.lasso;
  if(p.length < 2) return;
  ctx.save();
  ctx.setLineDash([9,7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#2f5d70';
  ctx.beginPath();
  ctx.moveTo(p[0][0], p[0][1]);
  for(let i=1;i<p.length;i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.stroke();
  ctx.restore();
}

/* ===== رفض راحة اليد ===== */
const PALM = {penDown:false, lastPenAt:0, lastTouchAt:0, rejected:0, why:'', drawn:0};
window.PALM = PALM;
function abortStroke(){
  if(cur && cur.stroke){
    const i = S.strokes.indexOf(cur.stroke);
    if(i >= 0) S.strokes.splice(i,1);
  }
  cur = null; activePointer = null;
  try{ redrawAll(); }catch(e){}
  scheduleSave();
}
function palmVerdict(ev){
  const now = performance.now();
  const t = ev.pointerType || 'mouse';
  if(t === 'pen'){ PALM.penDown = true; PALM.lastPenAt = now; return 'ok'; }
  if(t === 'mouse') return 'ok';
  if(PALM.penDown || (now - PALM.lastPenAt) < 700){ PALM.rejected++; PALM.why = 'pen-near'; return 'no'; }
  const w = ev.width || 0, h = ev.height || 0;
  if(Math.max(w, h) >= 30){ PALM.rejected++; PALM.why = 'big-contact'; return 'no'; }
  if(ev.isPrimary === false){ PALM.rejected++; PALM.why = 'secondary'; return 'no'; }
  if(activePointer !== null && (now - PALM.lastTouchAt) < 160){ abortStroke(); PALM.rejected += 2; PALM.why = 'multitouch'; return 'no'; }
  PALM.lastTouchAt = now;
  return 'ok';
}
/* ===== تكبير بالإصبعين وتحريك الصفحة ===== */
const G = {pts:new Map(), active:false, d0:1, z0:1, p0:null, mid0:null};
function gDist(){ const a=[...G.pts.values()]; if(a.length<2) return 1; return Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y) || 1; }
function gMid(){ const a=[...G.pts.values()]; if(a.length<2) return {x:0,y:0}; return {x:(a[0].x+a[1].x)/2, y:(a[0].y+a[1].y)/2}; }
function screenToPage(cx, cy){
  const v = viewRect();
  return {x: v.x0 + (cx - v.st.left)/v.s, y: v.y0 + (cy - v.st.top)/v.s};
}
function gestureBegin(){
  G.active = true;
  G.d0 = gDist(); G.z0 = S.vz || 1;
  G.mid0 = gMid();
  G.p0 = screenToPage(G.mid0.x, G.mid0.y);
  // الصورة اللي على الشاشة دلوقتي هي المرجع: بنحوّلها بس، من غير إعادة رسم
  G.snap = {s: (S.baseScale || 0.25) * (S.vz || 1), vx: S.vx, vy: S.vy, vz: S.vz || 1};
  viewTok++;                       // أي رسم قديم في الطريق يتلغي
  const cvv = cv.view;
  if(cvv){ cvv.style.transformOrigin = '50% 50%'; }
}
function gestureMove(){
  if(!G.active || G.pts.size < 2 || !G.p0) return;
  const st = $('stage').getBoundingClientRect();
  const scale = gDist() / (G.d0 || 1);
  S.vz = clamp((G.z0 || 1) * scale, 1, 8);
  const mid = gMid();
  const s2 = (S.baseScale || 0.25) * S.vz;
  // النقطة اللي تحت صوابعها تفضل هي هي بالظبط
  S.vx = G.p0.x - (mid.x - st.left - st.width/2) / s2;
  S.vy = G.p0.y - (mid.y - st.top - st.height/2) / s2;
  gestureTransform();
}
function gestureTransform(){
  const cvv = cv.view;
  if(!cvv || !G.snap) return;
  const s0 = G.snap.s || 1;
  const s1 = (S.baseScale || 0.25) * (S.vz || 1);
  const r = s1 / s0;
  const tx = (G.snap.vx - S.vx) * s1;
  const ty = (G.snap.vy - S.vy) * s1;
  cvv.style.transform = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + r.toFixed(5) + ')';
}
function gestureEnd(){
  const wasActive = G.active;
  G.pts.clear();
  G.active = false;
  G.p0 = null;
  if(wasActive){
    const cvv = cv.view;
    if(cvv) cvv.style.transform = 'none';
    G.snap = null;
    fitPage();          // رسمة واحدة حادة بالمقاس الجديد
  }
}
function onInkDown(ev){
  if(!S.page || S.trMode) return;
  if(ev.pointerType === 'touch'){
    G.pts.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
    if(G.pts.size >= 2){ abortStroke(); gestureBegin(); return; }
  }
  if(palmVerdict(ev) === 'no') return;
  if(activePointer !== null) return;
  if(S.zoomOn){
    activePointer = ev.pointerId;
    const p = pagePoint(ev);
    S.zoomX = p[0]; S.zoomY = p[1];
    renderZoom();
    return;
  }
  if(S.tool === 'sticker'){
    startStickerDrag(ev);
    return;
  }
  if(S.tool === 'lasso'){
    const p = pagePoint(ev);
    if(S.sel && S.sel.length){
      const b = selBounds();
      if(b && p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1){
        activePointer = ev.pointerId;
        cv.view.setPointerCapture(ev.pointerId);
        cur = {move:{start:p, items:S.sel.map(s=>({s, pts:s.pts.map(q=>[q[0],q[1],q[2]])}))}};
        return;
      }
    }
    S.sel = [];
    activePointer = ev.pointerId;
    cv.view.setPointerCapture(ev.pointerId);
    cur = {lasso:[p]};
    return;
  }
  if(S.tool === 'shape'){
    activePointer = ev.pointerId;
    cv.view.setPointerCapture(ev.pointerId);
    const p = pagePoint(ev);
    cur = {shape:{tool:'shape', shape:shapeDef, color:S.color, size:penWidth(), style:S.style, a:p, b:p, pts:[]}};
    return;
  }
  ev.preventDefault();
  activePointer = ev.pointerId;
  cv.view.setPointerCapture(ev.pointerId);
  beginAt(pagePoint(ev), pressureOf(ev));
}

function onInkMove(ev){
  if(G.pts.has(ev.pointerId)){
    G.pts.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
    if(G.active){ gestureMove(); return; }
  }
  if(activePointer !== ev.pointerId) return;
  if(S.zoomOn){
    const p = pagePoint(ev);
    S.zoomX = p[0]; S.zoomY = p[1];
    queueZoomRender();
    return;
  }
  if(S.dragSt){
    const p = pagePoint(ev);
    const o = S.dragSt.obj;
    o.x = p[0] + S.dragSt.dx;
    o.y = p[1] + S.dragSt.dy;
    drawStickers();
    return;
  }
  if(!cur) return;
  if(cur.move){
    const p = pagePoint(ev);
    const dx = p[0] - cur.move.start[0];
    const dy = p[1] - cur.move.start[1];
    for(const it of cur.move.items){
      it.s.pts = it.pts.map(q=>[q[0]+dx, q[1]+dy, q[2]]);
    }
    redrawAll();
    return;
  }
  if(cur.lasso){
    cur.lasso.push(pagePoint(ev));
    redrawAll();
    drawLassoPath();
    return;
  }
  if(cur.shape){
    cur.shape.b = pagePoint(ev);
    redrawAllWith(cur.shape);
    return;
  }
  const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
  for(const e of evs) moveTo(pagePoint(e), pressureOf(e));
}

function onInkUp(ev){
  if(G.pts.has(ev.pointerId)){
    G.pts.delete(ev.pointerId);
    if(G.pts.size < 2 && G.active) gestureEnd();
  }
  if((ev.pointerType || '') === 'pen'){ PALM.penDown = false; PALM.lastPenAt = performance.now(); }
  if(activePointer !== ev.pointerId) return;
  activePointer = null;
  if(S.zoomOn) return;
  if(S.dragSt){
    const p = pagePoint(ev);
    const o = S.dragSt.obj;
    o.x = p[0] + S.dragSt.dx;
    o.y = p[1] + S.dragSt.dy;
    drawStickers();
    return;
  }
  if(!cur) return;
  if(cur.move){ cur = null; scheduleSave(); return; }
  if(cur.lasso){
    const poly = cur.lasso;
    cur = null;
    if(poly.length > 3){
      S.sel = S.strokes.filter(s=>strokeInPoly(s, poly));
      redrawAll();
      toast(S.sel.length ? ('اتحدد ' + S.sel.length + ' خط، اسحبهم لمكانهم') : 'مفيش حاجة اتحددت');
    }else{
      S.sel = [];
      redrawAll();
    }
    return;
  }
  if(cur.shape){
    const s = cur.shape;
    cur = null;
    if(Math.hypot(s.b[0]-s.a[0], s.b[1]-s.a[1]) < 10){ redrawAll(); return; }
    s.pts = sampleShape(s.shape, s.a, s.b, s.size);
    S.strokes.push(s);
    S.undo.push({type:'add'});
    S.redo = [];
    redrawAll();
    scheduleSave();
    return;
  }
  finishStroke();
}

function onZoomDown(ev){
  if(!S.page) return;
  if(palmVerdict(ev) === 'no') return;
  if(activePointer !== null) return;
  activePointer = ev.pointerId;
  cv.zoom.setPointerCapture(ev.pointerId);
  const p = zoomPoint(ev);
  if(S.tool === 'eraser'){ cur = {erase:true}; eraseAt(p[0], p[1]); return; }
  beginAt(p, pressureOf(ev));
}
function onZoomMove(ev){
  if(activePointer !== ev.pointerId || !cur) return;
  const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
  for(const e of evs) moveTo(zoomPoint(e), pressureOf(e));
  queueZoomRender();
}
function onZoomUp(ev){
  if((ev.pointerType || '') === 'pen'){ PALM.penDown = false; PALM.lastPenAt = performance.now(); }
  if(activePointer !== ev.pointerId) return;
  activePointer = null;
  finishStroke();
  renderZoom();
}

/* ---------------- الرف ---------------- */
function openShelf(kind){
  const shelf = $('shelf');
  const body = $('shelf-body');
  const label = $('shelf-label');
  shelf.classList.remove('hidden');
  body.innerHTML = '';
  if(kind === 'stickers'){
    label.textContent = 'ستيكرز';
    buildStickerShelf(body);
  }else if(kind === 'shapes'){
    label.textContent = 'أشكال';
    buildShapeShelf(body);
  }else if(kind === 'paper'){
    label.textContent = 'نوع الورق';
    buildPaperShelf(body);
  }
}
function closeShelf(){ $('shelf').classList.add('hidden'); }

function buildStickerShelf(box){
  for(const def of STICKERS){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shelf-item';
    b.setAttribute('aria-label', 'ستيكر');
    const c = document.createElement('canvas');
    c.width = 88; c.height = 88;
    drawSticker(c.getContext('2d'), {key:def.key, text:def.text, color:def.color}, 44, 44, 64);
    b.appendChild(c);
    b.addEventListener('click', ()=>{ addSticker(def); closeShelf(); });
    box.appendChild(b);
  }
}

const SHAPES = [
  {key:'line', label:'خط', svg:'<path d="M4 20L20 4"/>'},
  {key:'rect', label:'مستطيل', svg:'<rect x="4" y="6" width="16" height="12" rx="1.5"/>'},
  {key:'ellipse', label:'دايرة', svg:'<circle cx="12" cy="12" r="8"/>'},
  {key:'arrow', label:'سهم', svg:'<path d="M4 20L19 5M19 5h-6M19 5v6"/>'}
];
function buildShapeShelf(box){
  for(const sh of SHAPES){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shelf-item' + (shapeDef === sh.key ? ' on' : '');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + sh.svg + '</svg>';
    b.setAttribute('aria-label', sh.label);
    b.addEventListener('click', ()=>{
      shapeDef = sh.key;
      S.tool = 'shape';
      S.sel = [];
      setToolUI();
      redrawAll();
      closeShelf();
      toast('اسحب على الصفحة ترسم ' + sh.label);
    });
    box.appendChild(b);
  }
}
const PAPER_PATTERNS = [
  {key:'plain', label:'سادة'},
  {key:'lined', label:'مسطر ضيق'},
  {key:'wide',  label:'مسطر واسع'},
  {key:'grid',  label:'مربعات'},
  {key:'graph', label:'مربعات صغيرة'},
  {key:'dots',  label:'نقط'}
];
const TINTS = [
  {key:'white', label:'أبيض',  bg:'#ffffff', line:'#dbe4ec'},
  {key:'cream', label:'كريمي', bg:'#fdf7ea', line:'#e8dcc4'},
  {key:'rose',  label:'وردي',  bg:'#fdf1f0', line:'#efd7d4'},
  {key:'mint',  label:'نعناعي',bg:'#eef8f2', line:'#d3e8db'},
  {key:'sky',   label:'سماوي', bg:'#eef4fc', line:'#d5e2f3'},
  {key:'sand',  label:'رملي',  bg:'#f8f2e7', line:'#e6dbc7'},
  {key:'dark',  label:'أسود',  bg:'#1c1c20', line:'#4d4d5a'}
];
const COVERS = [
  {key:'clay',   label:'طيني',   c1:'#e8b9a3', c2:'#d99b7f'},
  {key:'rose',   label:'وردي',   c1:'#f2c4cb', c2:'#e3a3ae'},
  {key:'mint',   label:'نعناعي', c1:'#bfe0cd', c2:'#9dc9b0'},
  {key:'sky',    label:'سماوي',  c1:'#bcd4ee', c2:'#9bbadc'},
  {key:'lilac',  label:'بنفسجي', c1:'#d3c7ea', c2:'#b7a6d8'},
  {key:'honey',  label:'عسلي',   c1:'#f0d79b', c2:'#e2c176'}
];
const PAPERS = PAPER_PATTERNS;
function tintOf(key){ return TINTS.find(t=>t.key===key) || TINTS[0]; }
function isDarkTint(key){ return tintOf(key).key === 'dark'; }
function paperCSS(pattern, tintKey){
  const t = tintOf(tintKey);
  if(pattern === 'image') return 'background:' + t.bg;
  if(pattern === 'plain') return 'background:' + t.bg;
  if(pattern === 'dots') return 'background-color:' + t.bg + ';background-image:radial-gradient(circle,' + t.line + ' 1px,transparent 1.3px);background-size:11px 11px';
  const gap = pattern === 'wide' ? 17 : (pattern === 'graph' ? 8 : 12);
  if(pattern === 'lined' || pattern === 'wide') return 'background-color:' + t.bg + ';background-image:repeating-linear-gradient(to bottom,transparent 0 ' + (gap-1) + 'px,' + t.line + ' ' + (gap-1) + 'px ' + gap + 'px)';
  return 'background-color:' + t.bg + ';background-image:repeating-linear-gradient(to bottom,transparent 0 ' + (gap-1) + 'px,' + t.line + ' ' + (gap-1) + 'px ' + gap + 'px),repeating-linear-gradient(to right,transparent 0 ' + (gap-1) + 'px,' + t.line + ' ' + (gap-1) + 'px ' + gap + 'px)';
}
function buildPaperShelf(box){
  for(const pp of PAPERS){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'shelf-item wide' + ((S.page && (S.page.paper||'lined') === pp.key) ? ' on' : '');
    b.textContent = pp.label;
    b.addEventListener('click', ()=>{
      if(!S.page) return;
      S.page.paper = pp.key;
      drawBackground().then(()=>{ redrawAll(); scheduleSave(); closeShelf(); });
    });
    box.appendChild(b);
  }
}

/* ---------------- أدوات ---------------- */
function setTool(tool){
  S.tool = tool;
  if(tool !== 'lasso') S.sel = [];
  setToolUI();
  if(S.page) redrawAll();
}
function setToolUI(){
  document.querySelectorAll('#tools button').forEach(b=>{
    b.classList.toggle('on', b.dataset.tool === S.tool);
  });
  const st = $('btn-stickers'), sh = $('btn-shapes'), zo = $('btn-zoom'), tr = $('btn-translate');
  if(st) st.classList.toggle('on', S.tool === 'sticker');
  if(sh) sh.classList.toggle('on', S.tool === 'shape');
  if(zo) zo.classList.toggle('on', S.zoomOn);
  if(tr) tr.classList.toggle('on', S.trMode);
}

function buildColors(){
  const box = $('colors');
  box.innerHTML = '';
  for(const c of PALETTE){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sw';
    b.style.background = c;
    b.dataset.color = c;
    b.setAttribute('aria-label', 'لون');
    b.addEventListener('click', ()=>{
      S.color = c;
      if(S.tool === 'eraser' || S.tool === 'sticker' || S.tool === 'lasso') S.tool = 'pen';
      syncColors();
      setToolUI();
    });
    box.appendChild(b);
  }
  const lab = document.createElement('label');
  lab.className = 'sw sw-custom';
  lab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><input type="color" value="#1f1f24" aria-label="لون تاني">';
  const inp = lab.querySelector('input');
  inp.addEventListener('input', (e)=>{
    S.color = e.target.value;
    if(S.tool !== 'pen' && S.tool !== 'highlighter' && S.tool !== 'shape') S.tool = 'pen';
    syncColors();
    setToolUI();
  });
  box.appendChild(lab);
  syncColors();
}
function syncColors(){
  document.querySelectorAll('#colors .sw[data-color]').forEach(b=>{
    b.classList.toggle('on', b.dataset.color === S.color);
  });
}

const STYLES = [
  {key:'solid', d:'M3 12h18'},
  {key:'dash', d:'M3 12h5M11 12h5M19 12h2'},
  {key:'pencil', d:'M3 12h18'}
];
let styleIdx = 0;
function cycleStyle(){
  styleIdx = (styleIdx + 1) % STYLES.length;
  S.style = STYLES[styleIdx].key;
  $('style-line').setAttribute('d', STYLES[styleIdx].d);
  if(S.style === 'dash') $('style-line').setAttribute('stroke-dasharray', '4 3');
  else $('style-line').removeAttribute('stroke-dasharray');
  if(S.style === 'pencil') $('style-line').setAttribute('stroke-width', '3');
  else $('style-line').setAttribute('stroke-width', '2');
  toast(S.style === 'dash' ? 'خط متقطع' : (S.style === 'pencil' ? 'خط قلم رصاص' : 'خط متصل'));
}

function pickFile(accept, cb){
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept;
  inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';
  document.body.appendChild(inp);
  inp.addEventListener('change', ()=>{
    const f = inp.files && inp.files[0];
    if(f) cb(f);
    setTimeout(()=>inp.remove(), 1000);
  });
  inp.click();
}

/* ---------------- الشيت والمودال ---------------- */
function openSheet(id){
  sheetId = id;
  $('sheet-title').textContent = 'خيارات الدفتر';
  $('sheet').classList.remove('hidden');
}
function closeSheet(){ $('sheet').classList.add('hidden'); }

/* modalCb already declared above */
function resetModal(){
  $('modal-input').style.display = '';
  $('modal-ok').style.display = '';
  $('modal-list').innerHTML = '';
}
function askText(title, value, cb){
  resetModal();
  $('modal-title').textContent = title;
  $('modal-input').value = value || '';
  modalCb = cb;
  $('modal').classList.remove('hidden');
  setTimeout(()=>{ $('modal-input').focus(); $('modal-input').select(); }, 60);
}
function openNewNotebook(){
  resetModal();
  $('modal-title').textContent = 'دفتر جديد';
  const nameInp = $('modal-input');
  nameInp.style.display = '';
  nameInp.type = 'text';
  nameInp.value = 'دفتر جديد';
  nameInp.placeholder = 'اسم الدفتر';
  const list = $('modal-list');
  list.innerHTML = '';

  const coverWrap = document.createElement('div');
  coverWrap.className = 'np-section';
  coverWrap.innerHTML = '<div class="np-label">لون الغلاف</div>';
  const coverRow = document.createElement('div');
  coverRow.className = 'np-covers';
  let pickedCover = 'clay';
  for(const cv of COVERS){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'np-cover' + (cv.key === pickedCover ? ' on' : '');
    b.title = cv.label;
    b.setAttribute('aria-label', cv.label);
    b.style.background = 'linear-gradient(160deg,' + cv.c1 + ',' + cv.c2 + ')';
    b.addEventListener('click', ()=>{
      pickedCover = cv.key;
      [...coverRow.children].forEach(c=>c.classList.toggle('on', c === b));
    });
    coverRow.appendChild(b);
  }
  coverWrap.appendChild(coverRow);
  list.appendChild(coverWrap);

  const paperWrap = document.createElement('div');
  paperWrap.className = 'np-section';
  paperWrap.innerHTML = '<div class="np-label">شكل الورق</div>';
  const grid = document.createElement('div');
  grid.className = 'np-grid';
  let pickedPaper = 'lined', pickedTint = 'white';
  const tiles = [];
  for(const tn of TINTS){
    for(const pt of PAPER_PATTERNS){
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'np-tile';
      b.setAttribute('aria-label', pt.label + ' ' + tn.label);
      const pv = document.createElement('span');
      pv.className = 'np-prev';
      pv.setAttribute('style', paperCSS(pt.key, tn.key));
      const cap = document.createElement('span');
      cap.className = 'np-cap';
      cap.textContent = pt.label + ' · ' + tn.label;
      b.appendChild(pv); b.appendChild(cap);
      b.dataset.pattern = pt.key; b.dataset.tint = tn.key;
      if(pt.key === pickedPaper && tn.key === pickedTint) b.classList.add('on');
      b.addEventListener('click', ()=>{
        pickedPaper = pt.key; pickedTint = tn.key;
        tiles.forEach(t=>t.classList.toggle('on', t === b));
      });
      tiles.push(b);
      grid.appendChild(b);
    }
  }
  const mine = document.createElement('button');
  mine.type = 'button';
  mine.className = 'np-tile np-mine';
  mine.innerHTML = '<span class="np-prev np-prev-mine"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M4 15l4-4 3 3 3-4 6 6"/><circle cx="9" cy="9" r="1.4"/></svg></span><span class="np-cap">ورق من عندي</span>';
  mine.addEventListener('click', ()=>{
    pickFile('image/*', async (file)=>{
      closeModal();
      await newBlankDoc({paper:'image', tint:pickedTint, cover:pickedCover, title:nameInp.value, paperFile:file});
    });
  });
  grid.appendChild(mine);
  paperWrap.appendChild(grid);
  list.appendChild(paperWrap);

  const ok = $('modal-ok');
  ok.style.display = '';
  ok.textContent = 'افتح الدفتر';
  ok.onclick = async ()=>{
    closeModal();
    await newBlankDoc({paper:pickedPaper, tint:pickedTint, cover:pickedCover, title:nameInp.value});
  };
  $('modal').classList.remove('hidden');
  setTimeout(()=>{ const on = grid.querySelector('.np-tile.on'); if(on) on.scrollIntoView({block:'center'}); }, 60);
}

function askChoice(title, items, cb){
  resetModal();
  $('modal-title').textContent = title;
  $('modal-input').style.display = 'none';
  $('modal-ok').style.display = 'none';
  const list = $('modal-list');
  for(const it of items){
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = it.label;
    b.addEventListener('click', ()=>{ closeModal(); cb(it.value); });
    list.appendChild(b);
  }
  $('modal').classList.remove('hidden');
}
function closeModal(){ $('modal').classList.add('hidden'); modalCb = null; }

/* ---------------- التشغيل ---------------- */
function wire(){
  cv.bg = $('cv-bg');
  cv.st = $('cv-st');
  cv.hl = $('cv-hl');
  cv.ink = $('cv-ink');
  cv.zoom = $('cv-zoom');
  cv.view = $('cv-view');

  cv.view.addEventListener('pointerdown', onInkDown);
  cv.view.addEventListener('pointermove', onInkMove);
  cv.view.addEventListener('pointerup', onInkUp);
  cv.view.addEventListener('pointercancel', onInkUp);
  cv.view.addEventListener('wheel', (ev)=>{
    if(!S.page) return;
    ev.preventDefault();
    const v = viewRect();
    const p = screenToPage(ev.clientX, ev.clientY);
    const z = clamp((S.vz || 1) * Math.exp(-ev.deltaY * 0.0015), 1, 8);
    S.vz = z;
    const s2 = (S.baseScale || 0.25) * S.vz;
    S.vx = p.x - (ev.clientX - v.st.left - v.st.width/2) / s2;
    S.vy = p.y - (ev.clientY - v.st.top - v.st.height/2) / s2;
    fitPage();
  }, {passive:false});
  cv.view.addEventListener('pointerleave', (ev)=>{ if(activePointer === ev.pointerId) onInkUp(ev); });

  cv.zoom.addEventListener('pointerdown', onZoomDown);
  cv.zoom.addEventListener('pointermove', onZoomMove);
  cv.zoom.addEventListener('pointerup', onZoomUp);
  cv.zoom.addEventListener('pointercancel', onZoomUp);

  document.querySelectorAll('#tools button').forEach(b=>{
    b.addEventListener('click', ()=>{
      setTool(b.dataset.tool);
      if(b.dataset.tool === 'pen' || b.dataset.tool === 'highlighter') closeShelf();
    });
  });
  $('sizes').addEventListener('click', (ev)=>{
    const b = ev.target.closest('button');
    if(!b) return;
    S.sizeIdx = +b.dataset.size;
    if(S.tool === 'highlighter') S.hlIdx = Math.min(S.sizeIdx, HL_SIZES.length-1);
    document.querySelectorAll('#sizes button').forEach(x=>x.classList.toggle('on', x === b));
    if(S.tool === 'eraser' || S.tool === 'sticker' || S.tool === 'lasso') setTool('pen');
  });
  $('btn-style').addEventListener('click', cycleStyle);

  $('btn-shapes').addEventListener('click', ()=> openShelf('shapes'));
  $('btn-stickers').addEventListener('click', ()=> openShelf('stickers'));
  $('btn-photo-page').addEventListener('click', ()=> pickFile('image/*', insertPhotoOnPage));
  $('btn-zoom').addEventListener('click', ()=> setZoomOn(!S.zoomOn));
  $('btn-translate').addEventListener('click', ()=> setTranslateMode(!S.trMode));
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('btn-paper').addEventListener('click', ()=> openShelf('paper'));
  $('shelf-close').addEventListener('click', closeShelf);

  $('zoom-in').addEventListener('click', ()=> setZoomLevel(S.zoomZ + 1));
  $('zoom-level').addEventListener('click', ()=>{
    const steps = [4, 8, 12];
    const nxt = steps.find(v => v > S.zoomZ + 0.2);
    setZoomLevel(nxt || 12);
    toast('تكبير ' + (Math.round(S.zoomZ*10)/10) + '×');
  });
  $('zoom-level').style.cursor = 'pointer';
  $('zoom-out').addEventListener('click', ()=> setZoomLevel(S.zoomZ - 1));

  $('btn-back').addEventListener('click', backToLibrary);
  $('btn-prev').addEventListener('click', ()=>{ saveNow(); goPage(S.pageIdx - 1); });
  $('btn-next').addEventListener('click', ()=>{ saveNow(); goPage(S.pageIdx + 1); });
  $('btn-pages').addEventListener('click', ()=>{ saveNow(); $('page-sheet').classList.remove('hidden'); });
  $('pg-cancel').addEventListener('click', ()=>{ $('page-sheet').classList.add('hidden'); });
  $('pg-add').addEventListener('click', async ()=>{ $('page-sheet').classList.add('hidden'); await addBlankPageAfter(); });
  $('pg-dup').addEventListener('click', async ()=>{ $('page-sheet').classList.add('hidden'); await duplicatePage(); });
  $('pg-del').addEventListener('click', async ()=>{ $('page-sheet').classList.add('hidden'); await deletePage(); });
  $('pg-move-back').addEventListener('click', async ()=>{ $('page-sheet').classList.add('hidden'); await movePage(-1); });
  $('pg-move-fwd').addEventListener('click', async ()=>{ $('page-sheet').classList.add('hidden'); await movePage(1); });

  $('file-pdf').addEventListener('change', (ev)=>{
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if(f) importPdfFile(f);
  });
  $('file-photo').addEventListener('change', (ev)=>{
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if(f) newPhotoDoc(f);
  });
  $('btn-blank').addEventListener('click', openNewNotebook);

  $('sheet-rename').addEventListener('click', ()=>{
    const id = sheetId;
    closeSheet();
    dbGet('docs', id).then(doc=>{
      if(!doc) return;
      askText('اسم الدفتر', doc.title, async (name)=>{
        if(!name) return;
        doc.title = name;
        await dbPut('docs', doc);
        await renderLibrary();
      });
    });
  });
  $('sheet-folder').addEventListener('click', async ()=>{
    const id = sheetId;
    closeSheet();
    const folders = await dbAll('folders');
    const items = [{label:'بدون مجلد', value:''}].concat(folders.map(f=>({label:f.name, value:f.id})));
    items.push({label:'+ مجلد جديد', value:'__new'});
    askChoice('انقل لمجلد', items, async (val)=>{
      if(val === '__new'){
        askText('اسم المجلد الجديد', '', async (name)=>{
          if(!name) return;
          const fid = uid();
          await dbPut('folders', {id:fid, name, createdAt:Date.now()});
          const doc = await dbGet('docs', id);
          doc.folderId = fid;
          await dbPut('docs', doc);
          await renderFolders(); await renderLibrary();
        });
        return;
      }
      const doc = await dbGet('docs', id);
      if(!doc) return;
      doc.folderId = val || null;
      await dbPut('docs', doc);
      await renderFolders(); await renderLibrary();
    });
  });
  $('sheet-add-photo').addEventListener('click', ()=>{
    closeSheet();
    pickFile('image/*', addPhotoToDoc);
  });
  $('btn-backup').addEventListener('click', ()=>{ $('bk-sheet').classList.remove('hidden'); });
  $('bk-close').addEventListener('click', ()=>{ $('bk-sheet').classList.add('hidden'); });
  $('bk-save').addEventListener('click', exportBackup);
  $('bk-file').addEventListener('change', async (e)=>{ const f = e.target.files && e.target.files[0]; e.target.value = ''; if(f) await importBackup(f); });
  $('sheet-export').addEventListener('click', async ()=>{
    const id = sheetId;
    $('sheet').classList.add('hidden');
    if(!S.doc && id){
      await openDoc(id);
      for(let i=0;i<25 && !S.pdf && S.doc && S.doc.kind === 'pdf';i++) await new Promise(r=>setTimeout(r,200));
    }
    await exportDocPdf();
  });
  $('sheet-delete').addEventListener('click', ()=>{
    const id = sheetId;
    closeSheet();
    askChoice('تمسح الدفتر؟', [{label:'امسح', value:1}, {label:'لا، سيبها', value:0}], (v)=>{
      if(v) deleteDoc(id);
    });
  });
  $('sheet-cancel').addEventListener('click', closeSheet);
  $('sheet').addEventListener('click', (ev)=>{ if(ev.target === $('sheet')) closeSheet(); });

  $('modal-ok').addEventListener('click', ()=>{
    const v = $('modal-input').value.trim();
    const cb = modalCb;
    closeModal();
    if(cb) cb(v);
  });
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-input').addEventListener('keydown', (ev)=>{ if(ev.key === 'Enter') $('modal-ok').click(); });

  $('tr-go').addEventListener('click', translateNow);
  $('tr-close').addEventListener('click', ()=> setTranslateMode(false));
  $('tr-input').addEventListener('keydown', (ev)=>{ if(ev.key === 'Enter') translateNow(); });

  document.addEventListener('selectionchange', ()=>{
    if(!S.trMode) return;
    const sel = window.getSelection();
    const txt = sel ? sel.toString().replace(/\s+/g,' ').trim() : '';
    if(txt && txt.length <= 200) $('tr-input').value = txt;
  });

  const ro = new ResizeObserver(()=>{ if(S.page){ fitPage(); if(S.zoomOn) renderZoom(); } });
  ro.observe($('stage'));
  ro.observe($('zoom-panel'));

  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) saveNow(); });
  window.addEventListener('pagehide', ()=> saveNow());
  window.addEventListener('beforeunload', ()=> saveNow());
  window.addEventListener('online', ()=>{});
}

async function init(){
  wire();
  if(window.pdfjsLib){
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  }
  buildColors();
  await renderFolders();
  await renderLibrary();
  try{
    if(navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }catch(e){}
  if('serviceWorker' in navigator && location.protocol === 'https:'){
    const hadController = !!navigator.serviceWorker.controller;
    let swapped = false;
    navigator.serviceWorker.addEventListener('controllerchange', ()=>{
      if(!hadController || swapped) return;
      swapped = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).then((reg)=>{
      reg.update().catch(()=>{});
    }).catch(()=>{});
  }
}

init();

/* ============================================================
   تحسينات الرسم: خط سلس وسمك متغير مع السرعة
   ============================================================ */
let lastMoveT = 0;

function beginAt(p, pressure){
  lastMoveT = performance.now();
  if(S.tool === 'eraser'){ cur = {erase:true}; eraseAt(p[0], p[1]); return; }
  const base = penWidth();
  const w = S.tool === 'highlighter' ? base : base * (pressure === 1 ? 1.1 : pressure);
  const st = {tool:S.tool, color:S.color, size:base, style:S.style, pts:[[p[0],p[1],w]]};
  cur = {stroke:st};
  const ctx = layerFor(st).getContext('2d');
  ctx.save();
  ctx.fillStyle = st.color;
  if(st.style === 'pencil') ctx.globalAlpha = .82;
  ctx.beginPath();
  ctx.arc(p[0], p[1], Math.max(.9, w/2), 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}

function moveTo(p, pressure){
  if(!cur) return;
  if(cur.erase){ eraseAt(p[0], p[1]); return; }
  const st = cur.stroke;
  const last = st.pts[st.pts.length-1];
  const dx = p[0]-last[0], dy = p[1]-last[1];
  const dist = Math.sqrt(dx*dx + dy*dy);
  if(dist < .7) return;
  const now = performance.now();
  const dt = Math.max(4, now - (lastMoveT || now - 16));
  lastMoveT = now;
  let w;
  if(st.tool === 'highlighter'){
    w = st.size;
  }else if(pressure !== 1){
    w = st.size * pressure;
  }else{
    const speed = dist / dt;
    const vf = clamp(1.5 - speed*0.6, .58, 1.32);
    w = st.size * vf;
  }
  const prevW = last[2] || st.size;
  w = prevW*0.55 + w*0.45;
  const pt = [p[0], p[1], w];
  st.pts.push(pt);
  drawSeg(layerFor(st).getContext('2d'), last, pt, st.color, w, st.style);
  queueView();
  if(S.zoomOn) queueZoomRender();
}

function paintStroke(ctx, s){
  const pts = s.pts;
  if(!pts || !pts.length) return;
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if(s.style === 'pencil') ctx.globalAlpha = .82;
  if(pts.length === 1){
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], Math.max(.9, (pts[0][2]||s.size)/2), 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
    return;
  }
  if(s.style === 'dash'){
    for(let i=1;i<pts.length;i++){
      drawSeg(ctx, pts[i-1], pts[i], s.color, pts[i][2]||s.size, 'dash');
    }
    ctx.restore();
    return;
  }
  for(let i=1;i<pts.length-1;i++){
    const p0 = pts[i-1], p1 = pts[i], p2 = pts[i+1];
    const m1 = [(p0[0]+p1[0])/2, (p0[1]+p1[1])/2];
    const m2 = [(p1[0]+p2[0])/2, (p1[1]+p2[1])/2];
    ctx.lineWidth = Math.max(.6, p1[2] || s.size);
    ctx.beginPath();
    if(i === 1) ctx.moveTo(p0[0], p0[1]);
    else ctx.moveTo(m1[0], m1[1]);
    ctx.quadraticCurveTo(p1[0], p1[1], m2[0], m2[1]);
    ctx.stroke();
  }
  const a = pts[pts.length-2], b = pts[pts.length-1];
  ctx.lineWidth = Math.max(.6, b[2] || s.size);
  ctx.beginPath();
  ctx.moveTo((a[0]+b[0])/2, (a[1]+b[1])/2);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  ctx.restore();
}

function startStickerDrag(ev){
  const p = pagePoint(ev);
  for(let i=S.stickers.length-1;i>=0;i--){
    const sk = S.stickers[i];
    if(Math.abs(p[0]-sk.x) < sk.size*0.8 && Math.abs(p[1]-sk.y) < sk.size*0.65){
      S.dragSt = {obj:sk, dx: sk.x-p[0], dy: sk.y-p[1]};
      cv.view.setPointerCapture(ev.pointerId);
      activePointer = ev.pointerId;
      return true;
    }
  }
  const ims = (S.page && S.page.images) || [];
  for(let i=ims.length-1;i>=0;i--){
    const im = ims[i];
    if(p[0] >= im.x && p[0] <= im.x+im.w && p[1] >= im.y && p[1] <= im.y+im.h){
      S.dragSt = {obj:im, dx: im.x-p[0], dy: im.y-p[1]};
      cv.view.setPointerCapture(ev.pointerId);
      activePointer = ev.pointerId;
      return true;
    }
  }
  return false;
}
