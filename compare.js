/* ---- manifest check ---- */
let mergeLog=true;try{if(localStorage.getItem("lpnmergelog")==="0")mergeLog=false}catch(e){}
let logLpns=null,logSrc=null,logPdfSrc=null,logSheets=null,cmpTrailer="";
const norm=v=>String(v).toUpperCase().replace(/[^A-Z0-9]/g,"");
const cmpMsg=t=>{$("cmpMsg").textContent=t};
// Prefixes only matter for photo reading's tidy-up and PDFs; with photos switched off the hidden list is ignored.
function getPfx(){if(!feat("manifestPhotos"))return [];return [...new Set(($("cmpPfx").value||"").toUpperCase().split(/[^A-Z]+/).filter(Boolean))]}
function okPfx(t){
  const pf=getPfx();if(!pf.length)return true;
  const u=String(t).toUpperCase().replace(/\s+/g,"");
  return pf.some(p=>u.startsWith(p)&&/^[0-9]/.test(u.slice(p.length)));
}
function lpnHint(){
  const pf=getPfx();
  return " Each LPN is one of these letter prefixes followed by 9 or 10 digits: "+(pf.length?pf.join(", "):"1 to 3 capital letters")+". Only list entries that start with one of those prefixes.";
}
async function loadExcel(){
  const t=()=>window.ExcelJS;
  try{await loadScript("https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js",t)}
  catch(e){await loadScript("https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",t)}
}
function lpnsFromGrid(g){
  let col=-1,start=-1;
  g.forEach((row,i)=>{if(col>=0)return;row.forEach((c,k)=>{if(col<0&&String(c).trim().toUpperCase()==="LPN"){col=k;start=i}})});
  if(col<0)throw new Error("Couldn't find an LPN column in that file.");
  const out=[];
  for(let i=start+1;i<g.length;i++){const t=String(g[i][col]==null?"":g[i][col]).trim();if(!t||/^Made with /.test(t))break;out.push(t)}
  return out;
}
function cellText(v){return v==null?"":v instanceof Date?v.toISOString().slice(0,10):typeof v==="object"?(v.richText?v.richText.map(x=>x.text).join(""):(v.text||v.result||"")):v}
/* One sheet as a grid of text. A merged block is read once, from its top-left cell, so a line that spans
   the table (like "Made with ...") doesn't repeat in every column. Used by both spreadsheet importers. */
function sheetGrid(ws){
  const grid=[];
  ws.eachRow({includeEmpty:true},row=>{
    const vals=(row.values||[]).slice(1).map(cellText);
    row.eachCell({includeEmpty:true},(cell,col)=>{if(cell.isMerged&&cell.master&&cell.master!==cell)vals[col-1]=""});
    grid.push(vals);
  });
  return grid;
}
function trimGrid(g){
  const rows=g.map(r=>r.map(c=>c==null?"":c));
  const empty=r=>r.every(c=>String(c).trim()==="");
  while(rows.length&&empty(rows[0]))rows.shift();
  while(rows.length&&empty(rows[rows.length-1]))rows.pop();
  let nc=0;rows.forEach(r=>{for(let i=r.length-1;i>=0;i--){if(String(r[i]).trim()!==""){nc=Math.max(nc,i+1);break}}});
  return rows.map(r=>{const o=r.slice(0,nc);while(o.length<nc)o.push("");return o});
}
function logGridFrom(rows,d,who){
  // Counted the same way as the log's own export: refused pallets are left out of the total and counted on their own.
  const t=typeCounts(rows),c=t.c;
  const side=[["Pallet Type","Count"],["Brown box (BB)",c.BB],["FMCG",c.FMCG],["FPP",c.FPP],["Mixed",c.Mixed],["Total",t.total],["FSDU (not in total)",t.fsdu]].concat(t.refused?[["Refused (not in total)",t.refused]]:[]).concat([["",""],["Delivery Details",""],["Date",d||""],["Received by",who||""]]);
  const n=Math.max(rows.length+1,side.length),g=[];
  for(let i=0;i<n;i++){
    const left=i===0?["LPN","Pallet Type","FSDU"]:rows[i-1]?[rows[i-1].lpn,rows[i-1].type,rows[i-1].fsdu?"Yes":"No"]:["","",""];
    g.push([...left,"",...(side[i]||["",""])]);
  }
  return g;
}
async function readLog(f){
  logSrc=null;logPdfSrc=null;logSheets=null;cmpTrailer="";
  const name=f.name.toLowerCase();
  if(name.endsWith(".pdf"))return readLogPdf(f,m=>cmpMsg("Reading log PDF: "+m));
  if(name.endsWith(".xlsx")){
    await loadExcel();
    const ab=await f.arrayBuffer();const wb=new ExcelJS.Workbook();await wb.xlsx.load(ab);
    if(!wb.worksheets.length)throw new Error("That file has no sheets.");
    const sheets=wb.worksheets.map(ws=>({name:ws.name,grid:sheetGrid(ws)}));
    const lp=lpnsFromGrid(sheets[0].grid);
    logSrc={buf:ab.slice(0),name:f.name};logSheets=sheets;return lp;
  }
  const text=await f.text();
  let g;
  if(/<table/i.test(text)){const doc=new DOMParser().parseFromString(text,"text/html");g=[...doc.querySelectorAll("tr")].map(tr=>[...tr.children].map(c=>c.textContent.trim()))}
  else g=text.split(/\r?\n/).map(l=>l.split(",").map(x=>x.replace(/^"|"$/g,"").trim()));
  const lp=lpnsFromGrid(g);logSheets=[{name:"Log copy",grid:g}];return lp;
}
async function shrink(f){
  const b=await createImageBitmap(f);
  const sc=Math.min(1,1800/Math.max(b.width,b.height));
  const cv=document.createElement("canvas");cv.width=Math.round(b.width*sc);cv.height=Math.round(b.height*sc);
  cv.getContext("2d").drawImage(b,0,0,cv.width,cv.height);
  return new Promise(res=>cv.toBlob(res,"image/jpeg",0.85));
}
function extractLpns(text,any){
  const pf=any?[]:getPfx().sort((a,b)=>b.length-a.length);
  const fix=p=>p.replace(/[OD]/g,"0").replace(/[IL]/g,"1").replace(/S/g,"5").replace(/B/g,"8").replace(/Z/g,"2");
  const scan=(alt,dg)=>{const re=new RegExp("\\b("+alt+")[ \\t]?("+(dg||"[0-9ODILSBZ]{8,12}")+")\\b","gi"),o=[];let m;
    // "LPN" is the label printed before each number, never a prefix ("LPN 0013323651" when the V wasn't read).
    while((m=re.exec(text))){const part=m[2].toUpperCase();if((part.match(/[0-9]/g)||[]).length<6||m[1].toUpperCase()==="LPN")continue;o.push(m[1].toUpperCase()+fix(part))}
    return o};
  const out=scan(pf.length?pf.join("|"):"[A-Z]{1,3}");
  // Only numbers with an LPN's digit count (lpnDigitsOk) count as possibly left out, so PO, phone and reference numbers aren't flagged.
  out.skipped=pf.length?skippedOf(scan("[A-Z]{1,3}","[0-9]{9,11}").filter(maybeLpn),out,pf):[];
  return out;
}
/* Numbers that look like LPNs but whose letters aren't in the prefix list, so they weren't added. */
/* Worth naming as left out: an LPN's digit count, or an IM number one digit short (probably a misread). */
function maybeLpn(x){return lpnDigitsOk(x)||/^IM\d{9}$/.test(x)}
function skippedOf(all,kept,pf){
  const k=new Set(kept),seen=new Set();
  return all.filter(x=>{if(k.has(x)||seen.has(x)||pf.some(p=>x.startsWith(p)&&/^[0-9]/.test(x.slice(p.length))))return false;seen.add(x);return true});
}
/* Gets a photo ready for the reader: grey, at a good size, then black ink on white. Each pixel is compared with
   the paper around it (a blurred copy of the photo), not with the whole page, so shade across the sheet and
   paper grain don't turn into text. A whole-page stretch did that on photos of plain paper with no dark edge. */
async function prep(f){
  const b=await createImageBitmap(f);
  const long=Math.max(b.width,b.height);
  const sc=long<2400?Math.min(3,2400/long):Math.min(1,3200/long);
  const cv=document.createElement("canvas");cv.width=Math.round(b.width*sc);cv.height=Math.round(b.height*sc);
  const ctx=cv.getContext("2d",{willReadFrequently:true});ctx.imageSmoothingQuality="high";ctx.drawImage(b,0,0,cv.width,cv.height);
  if(b.close)b.close();
  const im=ctx.getImageData(0,0,cv.width,cv.height),d=im.data;
  for(let i=0;i<d.length;i+=4){const g=(d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114)|0;d[i]=d[i+1]=d[i+2]=g}
  // The paper around each point: the average grey of cells about 1/20 of the page across, blended smoothly
  // between cell centres. Worked out here rather than by shrinking a canvas, so every browser gives the same
  // result and no second full-size image is needed.
  const W=cv.width,H=cv.height,cell=Math.max(8,Math.round(Math.max(W,H)/20));
  const cw=Math.ceil(W/cell),ch=Math.ceil(H/cell),sum=new Float64Array(cw*ch),cnt=new Uint32Array(cw*ch);
  for(let y=0;y<H;y++){const cy=((y/cell)|0)*cw;for(let x=0;x<W;x++){const k=cy+((x/cell)|0);sum[k]+=d[(y*W+x)*4];cnt[k]++}}
  for(let k=0;k<sum.length;k++)sum[k]/=cnt[k]||1;
  for(let y=0;y<H;y++){
    const fy=Math.min(ch-1,Math.max(0,(y+0.5)/cell-0.5)),y0=fy|0,y1=Math.min(ch-1,y0+1),ty=fy-y0;
    for(let x=0;x<W;x++){
      const fx=Math.min(cw-1,Math.max(0,(x+0.5)/cell-0.5)),x0=fx|0,x1=Math.min(cw-1,x0+1),tx=fx-x0;
      const bgv=(sum[y0*cw+x0]*(1-tx)+sum[y0*cw+x1]*tx)*(1-ty)+(sum[y1*cw+x0]*(1-tx)+sum[y1*cw+x1]*tx)*ty;
      const i=(y*W+x)*4,v=d[i]<bgv*0.85?0:255;d[i]=d[i+1]=d[i+2]=v;
    }
  }
  ctx.putImageData(im,0,0);return cv;
}
function cropScaled(cv,bb){
  const pad=6,x=Math.max(0,bb.x0-pad),y=Math.max(0,bb.y0-pad);
  const w=Math.max(1,Math.min(cv.width-x,bb.x1-bb.x0+2*pad)),h=Math.max(1,Math.min(cv.height-y,bb.y1-bb.y0+2*pad));
  const sc=Math.min(4,Math.max(1,110/h)),m=16;
  const c=document.createElement("canvas");c.width=Math.round(w*sc)+2*m;c.height=Math.round(h*sc)+2*m;
  const ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
  ctx.imageSmoothingQuality="high";ctx.drawImage(cv,x,y,w,h,m,m,Math.round(w*sc),Math.round(h*sc));
  return c;
}
/* The photo reader's own files (worker, engine, language data) load in a way that can't be checked, so a failed
   download could be kept in the offline store. If the reader won't start, those saved copies are cleared so the
   next try downloads them again. */
const OCR_MSG="The photo reader couldn’t load. Check you’re online and try again, or type the numbers in the box instead. (Reading photos needs iOS 16 or newer on an iPhone.)";
async function dropOcrCache(){try{for(const n of await caches.keys()){if(!/^lpn-libs/.test(n))continue;const c=await caches.open(n);for(const r of await c.keys())if(/tesseract|tessdata/.test(r.url))await c.delete(r)}}catch(e){}}
/* Tidies the numbers read from one photo. Each page's LPNs share a prefix and a digit count (VLT + 9 digits), so
   a reading that doesn't fit is checked against the others: the reading that fits is used (the first read or the
   close-up re-read), a letter read as a look-alike digit is put back (VL1004040355 → VLT004040355), and an O read
   as an extra 0 after the prefix is dropped (RUNO01… read as RUN0001…). Readings with nothing to compare against
   are kept as read. */
/* LPN prefixes known to be real even though they differ from most: IM is used for a full pallet pick. */
const KNOWN_PFX=["IM"];
/* Single-letter prefixes that real LPNs use (V0013323651, in the app's first prefix list as V, R and Q): kept among
   longer prefixes when they have an LPN's digit count and were printed after an "LPN:" label (a speck read as
   R014908200 is not). */
const KNOWN_ONE=["V","R","Q"];
const LOOK={"0":"ODQU","1":"ILTJ","2":"Z","5":"S","6":"G","8":"B"};
function tidyReads(items){
  const split=x=>{const m=/^([A-Z]+)([0-9]+)$/.exec(x||"");return m?{p:m[1],d:m[2]}:null};
  // Each number votes once for each shape it could be: as read, and, when the raw text had a letter O, D or Q
  // straight after the prefix letters, also with that letter left out (an O seen between the prefix and the 0s).
  const tally={},once=new Set();
  const dropO=(x,raw)=>{const s=split(x),m=/^([A-Z]{1,3})[ODQ]/.exec(raw);if(!s||!m||s.p!==m[1]||!/^0/.test(s.d)||s.d.length<10)return null;return s.p+s.d.slice(1)};
  items.forEach(it=>{
    const key=it.again||it.first;if(once.has(key))return;once.add(key);
    const raw=String(it.raw||"").replace(/\s+/g,"").toUpperCase(),shapes={};
    // A first read taken straight from clean text (no letters turned into digits) counts double, so a tie between
    // two shapes goes to what was printed plainly.
    const add=(y,w)=>{const s=split(y);if(s){const k=s.p+"#"+s.d.length;shapes[k]=Math.max(shapes[k]||0,w)}};
    [it.first,it.again].filter(Boolean).forEach(x=>{add(x,x===it.first&&raw===it.first&&!it.whole?2:1);add(dropO(x,raw),1)});
    Object.keys(shapes).forEach(k=>{const t=tally[k]||(tally[k]={w:0,n:0});t.w+=shapes[k];t.n++});
  });
  // For each prefix, the shape most numbers have (seen in at least two numbers) is the page's pattern.
  const all=Object.keys(tally).filter(k=>tally[k].n>=2).map(k=>({p:k.split("#")[0],n:+k.split("#")[1],c:tally[k].w}));
  const pats=all.filter(q=>!all.some(o=>o.p===q.p&&o.c>q.c)).sort((a,b)=>b.c-a.c);
  const fits=x=>{const s=split(x);return !!s&&pats.some(q=>q.p===s.p&&q.n===s.d.length)};
  const mend=x=>{
    if(!x)return null;
    for(const q of pats){
      const len=q.p.length+q.n;
      // a letter of the prefix read as a look-alike digit
      if(x.length===len&&/^[0-9]+$/.test(x.slice(len-q.n))&&[...q.p].every((ch,i)=>x[i]===ch||(LOOK[x[i]]||"").indexOf(ch)>=0))return q.p+x.slice(q.p.length);
      // the right prefix with one 0 too many straight after it
      if(x.length===len+1&&x.startsWith(q.p+"0")&&/^[0-9]+$/.test(x.slice(q.p.length)))return q.p+x.slice(q.p.length+1);
    }
    return null;
  };
  const firsts=new Set(items.map(it=>it.first)),mended=[];
  const res=items.map(it=>{
    // Nothing on the page to compare with: the close-up wins, except when it only adds a 0 straight after the prefix
    // to a number read plainly from clean text (RUN001840861 printed, close-up RUN0001840861).
    if(!pats.length){const raw=String(it.raw||"").replace(/\s+/g,"").toUpperCase(),a=split(it.again),f=split(it.first);
      if(a&&f&&!it.whole&&raw===it.first&&a.p===f.p&&a.d==="0"+f.d){mended.push(it.first);return it.first}
      return it.again||it.first}
    // When both readings fit the page, the first is kept: the close-up is of the black-and-white image.
    const c=[it.first,it.again].filter(Boolean);
    for(const x of c)if(fits(x))return x;
    const raw=String(it.raw||"").replace(/\s+/g,"").toUpperCase();
    for(const x of [it.again,it.first].filter(Boolean)){
      const m=mend(x);if(!m||firsts.has(m)&&m!==it.first)continue;
      // An extra 0 is only dropped when the raw text really had a letter straight after the prefix.
      if(m.length===x.length){mended.push(m);return m}
      const q=pats.find(q=>m.startsWith(q.p));if(q&&raw.startsWith(q.p)&&/^[ODQ]/.test(raw.slice(q.p.length))){mended.push(m);return m}
    }
    return it.again||it.first;
  });
  // Speckles on the paper can read as a made-up code (DFA 51400180 on a page of VLT numbers). When the page has
  // a clear pattern, a reading with a prefix seen nowhere else on it and not 9 or 10 digits is left out.
  const out=[];out.ignored=[];out.mended=mended;
  // Also left out: a prefix of a different length from every prefix on the page (CO…, RR…, L… among VLT numbers).
  // Known prefixes are always kept, however the rest of the page looks (IM: full pallet picks, two letters).
  // A page with nothing to compare with (one LPN on it): readings printed after an "LPN:" label set the prefixes, and
  // an unlabelled reading with another prefix (print showing through from the back of the page) is left out.
  const labP=new Set();if(!pats.length)res.forEach((x,i)=>{const s=split(x);if(s&&items[i]&&items[i].lab)labP.add(s.p)});
  const stray=(x,i)=>{const s=split(x);return !pats.length&&labP.size&&s&&!(items[i]&&items[i].lab)&&!labP.has(s.p)&&KNOWN_PFX.indexOf(s.p)<0&&!(KNOWN_ONE.indexOf(s.p)>=0&&lpnDigitsOk(x))};
  res.forEach((x,i)=>{const s=split(x);if(stray(x,i))out.ignored.push(x);else if(pats.length&&s&&!(KNOWN_ONE.indexOf(s.p)>=0&&lpnDigitsOk(x)&&items[i]&&items[i].lab)&&KNOWN_PFX.indexOf(s.p)<0&&!pats.some(q=>q.p===s.p)&&(!lpnDigitsOk(x)||!pats.some(q=>q.p.length===s.p.length)))out.ignored.push(x);else out.push(x)});
  return out;
}
/* Tidies one photo's readings, then keeps those with a prefix in the list; the rest that look like LPNs are
   reported as left out. */
function photoLpns(items){
  const pf=getPfx(),out=[],skipped=[],t=tidyReads(items);
  if(t.ignored&&t.ignored.length)diag("ocr","Ignored as not looking like this page's LPNs: "+t.ignored.join(" "));
  // Left out, but with 9 or 10 digits they could be real, so the note lists them for the user to check.
  const odd=(t.ignored||[]).filter(lpnDigitsOk);
  t.forEach(x=>{if(!pf.length||okPfx(x))out.push(x);else if(maybeLpn(x))skipped.push(x)});
  out.skipped=[...new Set(skipped)];out.odd=odd;
  // Numbers changed to match the rest of the page, so the note can ask for them to be checked.
  out.mended=[...new Set(t.mended||[])].filter(x=>out.includes(x));
  return out;
}
/* One photo reader is started for a batch of photos (or PDF pages) and reused, then closed 15 seconds after the
   last photo to free its memory. Starting it takes a second or more per photo on a phone. Reads take turns
   (ocrQ), so two batches started together never share the reader at the same moment. A reader that fails or
   hangs is closed straight away, and the next photo gets a fresh one. */
let ocrW=null,ocrIdle=0,ocrQ=Promise.resolve();
async function ocrWorker(){
  clearTimeout(ocrIdle);
  if(!ocrW){
    // 90 seconds: the first use downloads the language data, which can be slow on a weak signal.
    const start=Tesseract.createWorker("eng");
    ocrW=Promise.race([start,new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),90000))]);
    // A reader that only finishes starting after the time limit is closed rather than left running.
    ocrW.catch(()=>{start.then(w=>{try{Promise.resolve(w.terminate()).catch(()=>{})}catch(e){}},()=>{})});
  }
  const mine=ocrW;
  try{return await mine}catch(e){if(ocrW===mine)ocrW=null;await dropOcrCache();throw new Error(OCR_MSG)}
}
function ocrDone(w,ok){
  const mine=ocrW;
  const close=()=>{if(ocrW===mine)ocrW=null;try{Promise.resolve(w.terminate()).catch(()=>{})}catch(e){}};
  clearTimeout(ocrIdle);
  if(!ok)close();else ocrIdle=setTimeout(close,15000);
}
/* A read that never finishes (the phone stopped the reader in the background) fails after this long. */
const OCR_READ_MS=120000;
const ocrRead=(w,img)=>Promise.race([w.recognize(img),new Promise((_,rej)=>setTimeout(()=>rej(Object.assign(new Error("The photo reader stopped. Try the photo again."),{stuck:true})),OCR_READ_MS))]);
function ocrLpns(f){const run=ocrQ.then(()=>ocrLpnsNow(f));ocrQ=run.catch(()=>{});return run}
let ocrSay=null; // set while manifest photos are read, to show "turning the photo" on screen
/* A copy of the canvas turned by 90, 180 or 270 degrees, for manifest photos taken sideways or upside down. */
function turnCanvas(cv,deg){
  const side=deg%180!==0,c=document.createElement("canvas");c.width=side?cv.height:cv.width;c.height=side?cv.width:cv.height;
  const x=c.getContext("2d");x.imageSmoothingEnabled=false;x.translate(c.width/2,c.height/2);x.rotate(deg*Math.PI/180);x.drawImage(cv,-cv.width/2,-cv.height/2);
  return c;
}
async function ocrLpnsNow(f){
  try{await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",()=>window.Tesseract)}catch(e){await dropOcrCache();throw new Error(OCR_MSG)}
  let cv=await prep(f),tc=null;
  const w=await ocrWorker();let ok=false;
  try{
    let got=await ocrCanvas(w,cv),turned=0;
    // Nothing at all that looks like an LPN: the photo may be sideways or upside down, so turn it and read again
    // (both sideways turns first, as phones are more often held that way, then upside down).
    const none=o=>!o.length&&!o.skipped.length&&!(o.odd||[]).length;
    for(const deg of [90,270,180]){
      if(!none(got.out))break;
      if(ocrSay)ocrSay("No numbers found, so turning the photo to try again…");
      tc=turnCanvas(cv,deg);const g=await ocrCanvas(w,tc);
      diag("ocr","Nothing found, so the photo was turned "+deg+"° and read again: "+g.out.length+" LPNs found.");
      if(!none(g.out)){got=g;turned=deg;cv.width=cv.height=0;cv=tc}else tc.width=tc.height=0;
      tc=null;
    }
    const out=got.out,r=got.r;
    if(turned)out.turned=turned;
    window.__ocrItems=got.items; // kept for the photo reading check (tools/ocr-check)
    diag("ocr","Photo text read: "+(r.words||[]).length+" words, "+out.length+" LPNs found"+(turned?" (turned "+turned+"°)":"")+(out.skipped.length?", skipped for prefix: "+out.skipped.slice(0,10).join(" "):"")+". Text start: "+String(r.text||"").replace(/\s+/g," ").slice(0,150));
    ok=true;return out;
  }finally{
    ocrDone(w,ok);
    // Free the full-size copies now: phones (Safari above all) give canvas memory back late.
    cv.width=cv.height=0;if(tc)tc.width=tc.height=0;
  }
}
/* The words of a page read that are one LPN each: {raw, first, bbox, lab}. Shared with tools/ocr-check.
   lab: printed straight after an "LPN:" label (the reader may lose the colon).
   A number read with a gap in it (QUB00191 1625), the prefix with too few digits then a word of digits only, is
   joined when together they make an LPN.
   out.noLetters: digits after an "LPN:" label with an LPN's digit count but no letters (the V of V0013323651 not
   read), so the note can name them instead of losing them. */
function ocrWordCands(words){
  const out=[],nl=[];
  for(let k=0;k<words.length;k++){
    const wd=words[k],lab=k>0&&/^LPN:?$/i.test(String(words[k-1].text||"").trim());
    let text=String(wd.text||"").trim(),bb=wd.bbox,found=extractLpns(text,true);
    // Only straight after an "LPN:" label: specks elsewhere on the page (L044101 0054) must not be joined into an LPN.
    if(lab&&!found.length&&k+1<words.length&&/^[A-Z]{1,3}[0-9]{2,8}$/i.test(text)&&/^[0-9]{1,8}$/.test(String(words[k+1].text||"").trim())){
      const j=text+String(words[k+1].text).trim(),nb=words[k+1].bbox;
      // Only on the same line and close together: the two boxes overlap by most of the word height, and the gap is
      // under one word height (a short code in the next column or on the next line is never joined on).
      const h=Math.max(1,Math.min(bb.y1-bb.y0,nb.y1-nb.y0)),ov=Math.min(bb.y1,nb.y1)-Math.max(bb.y0,nb.y0),gap=nb.x0-bb.x1;
      if(lpnDigitsOk(j)&&ov>=h*0.6&&gap>=-h&&gap<=h){text=j;found=extractLpns(j,true);bb={x0:Math.min(bb.x0,nb.x0),y0:Math.min(bb.y0,nb.y0),x1:Math.max(bb.x1,nb.x1),y1:Math.max(bb.y1,nb.y1)};k++}
    }
    if(found.length===1)out.push({raw:text,first:found[0],bbox:bb,lab:lab});
    else if(lab&&/^[0-9]{9,10}$/.test(text))nl.push(text);
  }
  out.noLetters=nl;
  return out;
}
/* Reads one prepared canvas: the whole page, then a close-up of each number found. */
async function ocrCanvas(w,cv){
  // Mode 11 (sparse text) finds every number on a manifest page; the default page layout mode skipped whole
  // parts of a page broken up by ruled lines.
  await w.setParameters({tessedit_char_whitelist:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ",preserve_interword_spaces:"1",tessedit_pageseg_mode:"11"});
  const r=(await ocrRead(w,cv)).data;
  // Read with any prefix first, so a reading with a look-alike prefix letter can still be tidied; the prefix
  // list is applied afterwards.
  const items=[],orig=new Set();
  await w.setParameters({tessedit_pageseg_mode:"7"});
  const cands=ocrWordCands(r.words||[]);
  for(const c of cands){
    orig.add(c.first);
    let again=null;
    try{const a=extractLpns((await ocrRead(w,cropScaled(cv,c.bbox))).data.text.replace(/\s+/g,""),true);if(a.length===1)again=a[0]}catch(e){if(e&&e.stuck)throw e}
    items.push({raw:c.raw,first:c.first,again:again,lab:c.lab});
  }
  extractLpns(r.text,true).forEach(x=>{if(!orig.has(x))items.push({raw:x,first:x,again:null,whole:true})});
  const out=photoLpns(items);
  if(cands.noLetters.length){out.odd=[...out.odd,...cands.noLetters.map(d=>"LPN "+d)];diag("ocr","Read after LPN: without its letters: "+cands.noLetters.join(" "))}
  return {out:out,items:items,r:r};
}
async function readPhoto(f){return ocrLpns(f)}
async function readLogPhoto(f){return ocrLpns(f)}
async function sendFile(buf,name,mime){return deliver(buf,name,mime)}
function oddNote(id){
  const odd=$(id).value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).filter(x=>!isNoLpn(x)).filter(x=>/^[A-Z]+\d+$/i.test(x.replace(/\s+/g,""))?!lpnDigitsOk(x):(()=>{const m=x.match(/\d+$/),n=m?m[0].length:0;return n!==9&&n!==10})());
  return odd.length?" These have an unusual number of digits, so check them against the paper copy: "+odd.slice(0,8).join(", ")+(odd.length>8?" and "+(odd.length-8)+" more":"")+".":"";
}
function addNums(a,id){
  id=id||"cmpNums";
  const cur=$(id).value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const seen=new Set(cur.map(norm));
  let added=0,dup=0;
  a.forEach(x=>{x=String(x).trim();if(!x)return;if(seen.has(norm(x))){dup++;return}seen.add(norm(x));cur.push(x);added++});
  $(id).value=cur.join("\n");
  return {added:added,dup:dup};
}
/* One line per file read: what was found, what was new, and what was left out because of the prefix list. */
function readNote(tag,a,r,pdf,tap){
  const sk=(a&&a.skipped)||[];
  let t=tag+": found "+a.length+" LPN"+(a.length===1?"":"s")+", "+r.added+" new"+(r.dup?", "+r.dup+" already in the list":"")+".";
  if(!a.length&&!sk.length)t+=pdf?" No LPNs could be read from this PDF.":" No LPNs could be read: try a closer, sharper photo in good light.";
  if(sk.length){const px=[...new Set(sk.map(x=>x.match(/^[A-Z]+/)[0]))];
    t+=" "+sk.length+" other number"+(sk.length===1?"":"s")+" ("+sk.slice(0,4).join(", ")+(sk.length>4?"…":"")+") start with "+px.join(", ")+", which "+(px.length===1?"isn’t":"aren’t")+" in the prefix list. If "+(sk.length===1?"it is an LPN":"they are LPNs")+", "+(tap?"tap Add "+px.join(", ")+" below to add "+(px.length===1?"it":"them")+" to the prefix list.":"add "+px.join(", ")+" under Prefix presets (or clear the prefixes) and read the "+(pdf?"PDF":"photo")+" again.")}
  if(a&&a.turned)t+=a.turned===180?" The photo was upside down, so it was turned to read it.":" The photo was sideways, so it was turned to read it.";
  const md=(a&&a.mended)||[];
  // True both for a number mended to match the page and for a page with one LPN where the close-up's extra 0 was dropped.
  if(md.length)t+=" "+md.length+(md.length===1?" number looked misread, so it was":" numbers looked misread, so they were")+" corrected ("+md.slice(0,4).join(", ")+(md.length>4?"…":"")+"): check "+(md.length===1?"it":"them")+" against the paper.";
  const lost=((a&&a.odd)||[]).filter(x=>/^LPN \d/.test(x)).map(x=>x.slice(4)),od=((a&&a.odd)||[]).filter(x=>!/^LPN \d/.test(x));
  if(lost.length)t+=" "+(lost.length===1?"A number":lost.length+" numbers")+" after “LPN:” ("+lost.slice(0,4).join(", ")+(lost.length>4?"…":"")+") "+(lost.length===1?"was":"were")+" read without "+(lost.length===1?"its":"their")+" letters: check the paper and type "+(lost.length===1?"it":"them")+" in with the letters at the start.";
  if(od.length)t+=" "+od.length+" other reading"+(od.length===1?"":"s")+" ("+od.slice(0,4).join(", ")+(od.length>4?"…":"")+") didn’t look like the other LPNs on this page, so "+(od.length===1?"it was":"they were")+" left out. If one is a real LPN, type it in the box.";
  return t;
}
$("cmpLogBtn").onclick=()=>{$("cmpLogFile").value="";$("cmpLogFile").click()};
$("cmpLogFile").onchange=async e=>{
  const f=e.target.files&&e.target.files[0];if(!f)return;
  cmpMsg("Reading log…");
  try{const l=await readLog(f);$("cmpLogNums").value=l.join("\n");$("cmpLogName").textContent=f.name+": "+l.filter(x=>!isNoLpn(x)).length+" LPNs found"+(l.some(isNoLpn)?" and "+l.filter(isNoLpn).length+" with no LPN":"")+(logSrc&&mergeLog?". The comparison will be added to this file as a new tab.":"");cmpMsg(/\.pdf$/i.test(f.name)?"Read from PDF. Check the log numbers are correct, then compare."+oddNote("cmpLogNums"):"")}
  catch(err){$("cmpLogName").textContent="";cmpMsg(err.message||"Couldn't read that file.")}
};
$("cmpLogPhotoBtn").onclick=()=>{$("cmpLogPhotoFile").value="";$("cmpLogPhotoFile").click()};
$("cmpLogPhotoFile").onchange=async e=>{
  const files=[...(e.target.files||[])];if(!files.length)return;
  const notes=[];
  for(let i=0;i<files.length;i++){
    cmpMsg("Reading log photo "+(i+1)+" of "+files.length+"…");
    try{const a=await readLogPhoto(files[i]),r=addNums(a,"cmpLogNums");notes.push(readNote("Log photo "+(i+1),a,r));diag("manifest","Log photo "+(i+1)+": found "+a.length+", added "+r.added)}
    catch(err){const m=(err&&err.message)||"error";notes.push("Log photo "+(i+1)+": couldn’t be read ("+m+"). You can type the numbers in the box instead.");diag("manifest","Log photo "+(i+1)+" failed: "+m)}
  }
  logSrc=null;logPdfSrc=null;logSheets=null;cmpTrailer="";$("cmpLogName").textContent="Read from photo of printed log";
  cmpMsg(notes.join(" ")+" Check the log numbers are correct, then compare."+oddNote("cmpLogNums"));
};
/* pdf.js 6 (the "legacy" build, made for older browsers and phones). It is an ES module, so it's loaded with
   import() rather than a script tag. Only jsDelivr and unpkg host the legacy build. The worker can come from
   another site: pdf.js wraps it itself. */
const PDFJS_SRC=[
  ["https://cdn.jsdelivr.net/npm/pdfjs-dist@6.4.299/legacy/build/pdf.min.mjs","https://cdn.jsdelivr.net/npm/pdfjs-dist@6.4.299/legacy/build/pdf.worker.min.mjs"],
  ["https://unpkg.com/pdfjs-dist@6.4.299/legacy/build/pdf.min.mjs","https://unpkg.com/pdfjs-dist@6.4.299/legacy/build/pdf.worker.min.mjs"]
];
const PDF_LOAD_MSG="The PDF reader couldn’t load. Check you’re online, then reload the page and try again. Very old phones can’t read PDFs: type the numbers in the box instead.";
async function loadPdfJs(){
  if(window.pdfjsLib&&window.pdfjsLib.getDocument)return;
  for(const [lib,worker] of PDFJS_SRC){
    try{
      const m=await Promise.race([import(lib),new Promise((_,rej)=>setTimeout(()=>rej(new Error("lib")),15000))]);
      m.GlobalWorkerOptions.workerSrc=worker;window.pdfjsLib=m;return;
    }catch(e){}
  }
  throw new Error(PDF_LOAD_MSG);
}
/* Opens a PDF with pdf.js. Supplier PDFs come from outside, so the pdf.js version matters: 6.4.299 is past the
   known flaws where a crafted PDF could run code (CVE-2024-4367, fixed in 4.2.67; CVE-2026-16633, which affected
   5.6.83 up to 6.2.108). pdf.js 6 no longer compiles anything from a file, and this app never runs a PDF's own
   scripts (that needs the pdf.js viewer, which isn't used). Every PDF that pdf.js reads goes through here, and a
   check makes sure the version stays outside the known bad ranges. pdf-lib, used to merge PDFs, only copies
   objects and never runs anything from a file. */
function openPdf(bytes){return pdfjsLib.getDocument({data:bytes}).promise}
function lpnsFromText(text){
  const pf=getPfx().sort((a,b)=>b.length-a.length);
  const scan=(alt,dg)=>{const re=new RegExp("\\b("+alt+")[ \\t]?("+(dg||"[0-9]{8,12}")+")\\b","gi"),o=[];let m;
    while((m=re.exec(text)))o.push(m[1].toUpperCase()+m[2]);return o};
  const out=scan(pf.length?pf.join("|"):"[A-Z]{1,3}");
  out.skipped=pf.length?skippedOf(scan("[A-Z]{1,3}","[0-9]{9,11}").filter(maybeLpn),out,pf):[];
  return out;
}
async function readPdf(f,say){
  await loadPdfJs();
  const pdf=await openPdf(new Uint8Array(await f.arrayBuffer()));
  let text="";
  for(let p=1;p<=pdf.numPages;p++){
    const tc=await (await pdf.getPage(p)).getTextContent();
    text+=tc.items.map(i=>i.str+(i.hasEOL?"\n":" ")).join("")+"\n";
  }
  const found=lpnsFromText(text);
  diag("pdf",f.name+": "+pdf.numPages+" pages, "+text.length+" characters of text, "+found.length+" LPNs"+(found.skipped.length?", skipped for prefix: "+found.skipped.slice(0,10).join(" "):""));
  if(found.length)return found;
  const out=[],n=Math.min(pdf.numPages,20);out.skipped=found.skipped.slice();
  for(let p=1;p<=n;p++){
    say("reading page "+p+" of "+n+"…");
    const page=await pdf.getPage(p),vp=page.getViewport({scale:2});
    const cv=document.createElement("canvas");cv.width=Math.round(vp.width);cv.height=Math.round(vp.height);
    await page.render({canvasContext:cv.getContext("2d"),viewport:vp}).promise;
    const blob=await new Promise(r=>cv.toBlob(r,"image/jpeg",0.85));
    const got=await readPhoto(blob);out.push(...got);if(got.skipped)out.skipped.push(...got.skipped);
  }
  out.skipped=[...new Set(out.skipped)];
  return out;
}
async function readLogPdf(f,say){
  await loadPdfJs();
  const ab=await f.arrayBuffer();
  logPdfSrc={buf:ab.slice(0),name:f.name};
  const pdf=await openPdf(new Uint8Array(ab.slice(0)));
  try{
    const meta=await pdf.getMetadata();
    const kw=(meta&&meta.info&&meta.info.Keywords)||"";
    if(kw.indexOf("LPNLOG2:")===0){
      try{
        const o=JSON.parse(decodeURIComponent(kw.slice(8)));
        // Read as plain text only: edited hidden data must not become a spreadsheet formula or link.
        const tx=v=>isTxt(v)?String(v).slice(0,2000):"";
        const rw=(Array.isArray(o.rows)?o.rows:[]).filter(r=>Array.isArray(r)&&isTxt(r[0])&&String(r[0]).trim()).map(r=>({lpn:String(r[0]).trim().slice(0,100),type:tx(r[1]),fsdu:!!r[2],ref:r[5]===1||r[5]===true}));
        if(rw.length){logSheets=[{name:"Log copy",grid:logGridFrom(rw,tx(o.d),tx(o.r))}];return rw.map(r=>r.lpn)}
      }catch(e){}
    }
    if(kw.indexOf("LPNLOG|")===0){const l=kw.slice(7).split("|").map(s=>s.trim()).filter(Boolean);if(l.length)return l}
  }catch(e){}
  const col=[];
  for(let p=1;p<=pdf.numPages;p++){
    const items=(await (await pdf.getPage(p)).getTextContent()).items.filter(i=>i.str&&i.str.trim());
    const head=items.find(i=>i.str.trim()==="LPN");
    if(!head)continue;
    const x=head.transform[4],y=head.transform[5];
    // Build-67 PDFs draw each LPN whole and then its DC letters and last three digits again in bold on top, so a
    // piece that is part of a longer item on the same line is the bold copy, not another LPN.
    const cand=items.filter(i=>i!==head&&i.transform[5]<y-1&&Math.abs(i.transform[4]-x)<6);
    cand.forEach(i=>{const t=i.str.trim();if(!cand.some(o=>o!==i&&Math.abs(o.transform[5]-i.transform[5])<2&&o.str.trim().length>t.length&&o.str.trim().indexOf(t)>=0))col.push(t)});
  }
  if(col.length)return col;
  return readPdf(f,say);
}
$("cmpPdfBtn").onclick=()=>{$("cmpPdfFile").value="";$("cmpPdfFile").click()};
$("cmpPdfFile").onchange=async e=>{
  const files=[...(e.target.files||[])];if(!files.length)return;
  cmpForgetPhotos();
  let total=0;const fails=[],notes=[];
  for(let i=0;i<files.length;i++){
    const tag="PDF "+(i+1)+" of "+files.length;
    cmpMsg("Reading "+tag+"…");
    try{const found=await readPdf(files[i],m=>cmpMsg(tag+": "+m));total+=found.length;const r=addNums(found);notes.push(readNote(files[i].name,found,r,true,true));cmpSkipped.push(...(found.skipped||[]));diag("manifest",files[i].name+": found "+found.length+", added "+r.added+", already listed "+r.dup)}
    catch(err){diag("manifest",files[i].name+" failed: "+((err&&err.message)||"error"));if(err&&err.message===PDF_LOAD_MSG){cmpMsg(PDF_LOAD_MSG);return}fails.push(files[i].name+" ("+((err&&err.message)||"error")+")")}
  }
  cmpLastNote="Read "+(files.length-fails.length)+" of "+files.length+" PDFs and found "+total+" LPNs. "+notes.join(" ")+(fails.length?" Couldn’t read: "+fails.join(", ")+". You can type those numbers in the box instead.":"")+" Check the numbers below are correct, then compare."+oddNote("cmpNums");cmpMsg(cmpLastNote);
  showPfxAdd();
};
$("cmpPhotoBtn").onclick=()=>{$("cmpPhotoFile").value="";$("cmpPhotoFile").click()};
// Take manifest photo: opens the camera straight away (on phones); the photo is read like an uploaded one.
$("cmpCamBtn").onclick=()=>{$("cmpCamFile").value="";$("cmpCamFile").click()};
$("cmpCamFile").onchange=e=>$("cmpPhotoFile").onchange(e);
/* The last batch of manifest photos, kept in memory (not stored) so "Report a problem with these photos" can attach
   the one that read worst. */
let cmpLastPhotos=[];
$("cmpPhotoFile").onchange=async e=>{
  const files=[...(e.target.files||[])];if(!files.length)return;
  const notes=[];cmpForgetPhotos();
  diag("manifest","Reading "+files.length+" manifest photo(s). Prefixes: "+(getPfx().join(" ")||"any")+". Already listed: "+$("cmpNums").value.split(/\r?\n/).filter(s=>s.trim()).length);
  for(let i=0;i<files.length;i++){
    const tag="Photo "+(i+1),f=files[i];
    cmpMsg("Reading photo "+(i+1)+" of "+files.length+"…");
    diag("manifest","photo "+(i+1)+" of "+files.length+": "+(f.type||"?")+", "+Math.round((f.size||0)/1024)+" KB");
    ocrSay=t=>cmpMsg("Photo "+(i+1)+" of "+files.length+": "+t);
    try{const a=await readPhoto(f),r=addNums(a);notes.push(readNote(tag,a,r,false,true));cmpSkipped.push(...(a.skipped||[]));cmpLastPhotos.push({file:f,tag,found:a.length,odd:((a.skipped||[]).length+(a.odd||[]).length+(a.mended||[]).length)});diag("manifest",tag+": found "+a.length+", added "+r.added+", already listed "+r.dup+(a.skipped&&a.skipped.length?", skipped "+a.skipped.join(" "):"")+(a.odd&&a.odd.length?", left out as unlike the page "+a.odd.join(" "):"")+(a.mended&&a.mended.length?", corrected to match the page "+a.mended.join(" "):""))}
    catch(err){const m=(err&&err.message)||"error";notes.push(tag+": couldn’t be read ("+m+").");diag("manifest",tag+" failed: "+m);cmpLastPhotos.push({file:f,tag,found:-1,odd:0})}
    ocrSay=null;
  }
  cmpLastNote=notes.join(" ")+" Check the numbers below are correct, then compare."+oddNote("cmpNums");cmpMsg(cmpLastNote);
  $("cmpReport").hidden=!cmpLastPhotos.length||!feat("report");showPfxAdd();
};
// Opens the report box with the photo that read worst (couldn't be read, fewest numbers, or most corrected).
$("cmpReport").onclick=()=>{
  const w=cmpLastPhotos.slice().sort((a,b)=>(a.found<0?-1:0)-(b.found<0?-1:0)||a.found-b.found||b.odd-a.odd)[0];
  if(typeof openFeedback==="function")openFeedback({kind:"problem",hint:"What went wrong with "+(w?w.tag.toLowerCase():"the photos")+"? For example, which numbers were missing or wrong.",photo:w&&w.file,photoName:w&&w.tag});
};
function cmpForgetPhotos(){cmpLastPhotos=[];$("cmpReport").hidden=true;cmpSkipped=[];showPfxAdd()}
/* Numbers left out of the last photos or PDFs because their prefix isn't in the list. A button per prefix adds it
   to the list and adds those numbers straight away, so nothing needs reading again. */
let cmpSkipped=[],cmpLastNote="";
function showPfxAdd(){
  const box=$("cmpPfxAdd");box.innerHTML="";
  const pf=getPfx(),px=pf.length?[...new Set(cmpSkipped.map(x=>(x.match(/^[A-Z]+/)||[""])[0]).filter(Boolean))].filter(p=>!pf.includes(p)):[];
  box.hidden=!px.length;
  px.forEach(p=>{
    const b=document.createElement("button");b.type="button";b.textContent="Add "+p+" to the prefix list";
    b.onclick=()=>{
      $("cmpPfx").value=normList([...getPfx(),p]);savePfx();syncSelect();
      const nums=cmpSkipped.filter(x=>okPfx(x)),r=addNums(nums);
      cmpSkipped=cmpSkipped.filter(x=>!okPfx(x));
      diag("manifest","Prefix "+p+" added from the photo note: "+r.added+" numbers added");
      cmpMsg("Added "+p+" to the prefix list and "+r.added+" number"+(r.added===1?"":"s")+" starting with "+p+" to the manifest list"+(r.dup?" ("+r.dup+" already there)":"")+". Check them against the paper copy. "+cmpLastNote.replace(/ \d+ other numbers? \([^)]*\) start with .*? below to add (it|them) to the prefix list\./g,""));
      if(!$("cmpRes").hidden)refreshCmp();
      showPfxAdd();
      // The button pressed has gone, so keep keyboard focus nearby.
      const nx=$("cmpPfxAdd").querySelector("button");(nx||$("cmpNums")).focus();
    };
    box.appendChild(b);
  });
}
$("cmpClear").onclick=()=>{cmpForgetPhotos();cmpNoManKeep.clear();cmpFound.clear();cmpBooked.clear();saveBooked();$("cmpNotes").value="";saveCmpNotes();cmpTrailer="";logSrc=null;logPdfSrc=null;logSheets=null;$("cmpNums").value="";$("cmpLogNums").value="";$("cmpLogName").textContent="";$("cmpSum").innerHTML="";$("cmpRes").hidden=true;$("cmpRes").innerHTML="";cmpMsg("")};
/* Which DC a pallet comes from, by its LPN prefix (the letters before the numbers). Each DC has its own prefixes, with
   an extra one for its FPP pallets. A prefix not listed here counts as a DC of its own. */
const DCS={Vault:["VLT","V"],Runcorn:["RUN","R"],Qube:["QUB","Q"],Rugby:["RBY","IM"]};
const lpnPfx=n=>(String(n).toUpperCase().replace(/[\s-]+/g,"").match(/^[A-Z]+/)||[""])[0];
const dcOf=n=>{const p=lpnPfx(n);if(!p)return "";for(const d in DCS)if(DCS[d].indexOf(p)>=0)return d;return p};
/* Pallets per DC on a log, most first, with other prefixes together as "Other" at the end: "Vault 26 · Rugby 2".
   Pallets with no LPN aren't counted; refused pallets are, as they count towards the expected pallets. exp
   (expected per DC, set in the Android app) adds "of n" and a tick when they're all in (or "(all in)" in exports,
   whose PDF font has no tick), or "(n over)" when there are more than expected. Empty when no pallet is from a known DC
   (and nothing is expected), or when there are fewer than min groups. */
function dcLogText(list,exp,o){
  exp=exp||{};o=o||{};const c={};let known=0;
  (list||[]).forEach(r=>{if(!r||isNoLpn(r.lpn))return;const d=dcOf(r.lpn);if(!d)return;const k=DCS[d]?d:"Other";if(k!=="Other")known++;c[k]=(c[k]||0)+1});
  const hasExp=Object.keys(exp).some(k=>DCS[k]&&exp[k]>0);
  Object.keys(exp).forEach(k=>{if(DCS[k]&&exp[k]>0&&!c[k])c[k]=0});
  const keys=Object.keys(c).sort((a,b)=>(a==="Other")-(b==="Other")||c[b]-c[a]||a.localeCompare(b));
  if(!known&&!hasExp)return "";
  if(keys.length<(o.min||1)&&!hasExp)return "";
  return keys.map(k=>k+" "+c[k]+(exp[k]>0?" of "+exp[k]+(c[k]===exp[k]?(o.plain?" (all in)":" ✓"):c[k]>exp[k]?" ("+(c[k]-exp[k])+" over)":""):"")).join(" · ");
}
// The DC a pallet is counted under: Vault, Runcorn, Qube, Rugby, "Other" for any other prefix, "" for no letters.
const dcGroup=n=>{const d=dcOf(n);return !d?"":DCS[d]?d:"Other"};
/* Manifest check results per DC, when the pallets came from more than one DC: problems first, "Other" last. */
function cmpByDc(C){
  const g={};
  C.res.forEach(x=>{const d0=dcOf(x.n);if(!d0)return;const k=DCS[d0]?d0:"Other";const o=g[k]||(g[k]={dc:k,ok:0,missing:0,book:0,noman:0});o[C.kind(x)]++});
  const a=Object.keys(g).map(k=>g[k]);if(a.length<2)return [];
  const bad=o=>o.missing+o.book+o.noman;
  return a.sort((p,q)=>(p.dc==="Other")-(q.dc==="Other")||bad(q)-bad(p)||p.dc.localeCompare(q.dc));
}
const dcResText=(o,sep)=>{const p=[],bad=o.missing+o.book+o.noman;if(o.noman)p.push("no manifest ("+o.noman+" on the log)");if(o.missing)p.push(o.missing+" missing");if(o.book)p.push(o.book+" extra");if(o.ok)p.push(bad?o.ok+" matched":o.ok===1?"1 matched":"all "+o.ok+" matched");return p.join(sep||" · ")};
// DCs whose pallets were said to be on the manifest after all (Count as log only), until Clear.
const cmpNoManKeep=new Set();
// Missing pallets marked as found by hand (for example at the back of the trailer), by LPN, until Clear: they count as
// matched, and the results, Excel, PDF and shared list say they were found by hand.
const cmpFound=new Set();
// LPNs ticked as booked in on the results (any result), kept on this phone until Clear or Start new delivery. On the
// Excel and PDF the Booked in box is ticked for these and left blank for the rest, to fill in by hand on paper.
const cmpBooked=new Set((()=>{try{const a=JSON.parse(localStorage.getItem("lpncmpbooked")||"[]");return Array.isArray(a)?a.filter(x=>typeof x==="string").slice(0,5000):[]}catch(e){return []}})());
const saveBooked=()=>{try{if(cmpBooked.size)localStorage.setItem("lpncmpbooked",JSON.stringify([...cmpBooked]));else localStorage.removeItem("lpncmpbooked")}catch(e){}};
function cmpData(){
  const lines=id=>$(id).value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const uniq=a=>{const seen=new Set();return a.filter(x=>{const k=norm(x);if(!k||seen.has(k))return false;seen.add(k);return true})};
  // Pallets logged with no LPN can't be matched to the manifest: they're counted and shown on their own.
  const allLog=uniq(lines("cmpLogNums")),noLpn=allLog.filter(isNoLpn).length,logList=allLog.filter(x=>!isNoLpn(x)),manAll=lines("cmpNums"),man=uniq(manAll);
  // The same LPN more than once on the manifest (usually a typing mistake on the supplier's side): counted once, and listed.
  const mc={};manAll.forEach(x=>{const k=norm(x);if(k)mc[k]=(mc[k]||0)+1});
  const dups=man.filter(x=>mc[norm(x)]>1).map(x=>({n:x,times:mc[norm(x)]}));
  if(!logList.length&&!noLpn){cmpMsg("Add the LPN log first: use the current log, a saved delivery, an uploaded file or a photo of the printed copy.");return null}
  if(!man.length){cmpMsg("Add manifest photos or type the manifest numbers first.");return null}
  const ms=new Set(man.map(norm)),ls=new Set(logList.map(norm));
  const res=[];
  man.forEach(n=>{const log=ls.has(norm(n));res.push({n,man:true,log,found:!log&&cmpFound.has(norm(n))})});
  // A DC with pallets on the log but none at all on the manifest didn't send its manifest: those pallets are "No
  // manifest", not "log only" (unless that was turned off for it with Count as log only).
  const manDcs=new Set(man.map(dcOf).filter(Boolean));
  logList.forEach(n=>{if(!ms.has(norm(n))){const dc=dcOf(n);res.push({n,man:false,log:true,nm:dc&&!manDcs.has(dc)&&!cmpNoManKeep.has(dc)?dc:""})}});
  const kind=x=>x.man&&(x.log||x.found)?"ok":x.man?"missing":x.nm?"noman":"book";
  const cnt={ok:0,missing:0,book:0,noman:0,noLpn:noLpn};res.forEach(x=>cnt[kind(x)]++);
  const nmDcs=[];res.forEach(x=>{if(kind(x)!=="noman")return;const g=nmDcs.find(d=>d.dc===x.nm);if(g)g.n++;else nmDcs.push({dc:x.nm,n:1})});
  cnt.found=res.filter(x=>x.found).length;
  res.forEach(x=>{x.booked=cmpBooked.has(norm(x.n))});cnt.booked=res.filter(x=>x.booked).length;
  return {logList,man,res,cnt,kind,noLpn,nmDcs,dups};
}
function replaceLine(id,old,nv){
  const k=norm(old);
  const out=[];$(id).value.split(/\r?\n/).forEach(l=>{const t=l.trim();if(!t)return;if(norm(t)===k){if(nv)out.push(nv)}else out.push(t)});
  $(id).value=out.join("\n");
}
/* The Manifest check as it stands, to keep with a saved delivery (null when there is nothing to keep). */
function cmpSnapshot(){return cleanCmpSave({man:$("cmpNums").value,notes:$("cmpNotes").value,date:$("cmpDate").value,found:[...cmpFound],booked:[...cmpBooked],noman:[...cmpNoManKeep]})}
/* Put a saved Manifest check back, with the delivery's own pallets as its log, and show the results. */
function cmpRestore(c,h){
  c=cleanCmpSave(c);if(!c)return false;
  cmpForgetPhotos();cmpFound.clear();cmpBooked.clear();cmpNoManKeep.clear();
  c.found.forEach(k=>cmpFound.add(k));c.booked.forEach(k=>cmpBooked.add(k));c.noman.forEach(k=>cmpNoManKeep.add(k));saveBooked();
  $("cmpNums").value=c.man;$("cmpNotes").value=c.notes;saveCmpNotes();if(c.date)$("cmpDate").value=c.date;
  if(h&&h.rows&&h.rows.length)setLogFrom(h.rows.map(r=>r.lpn),h.rows,h.date,h.recv,"Saved delivery: "+(ukDate(h.date)||"No date")+", "+h.rows.length+(h.rows.length===1?" pallet":" pallets"),h.trailer);
  if(c.man.trim())refreshCmp();else{$("cmpRes").hidden=true;$("cmpSum").innerHTML=""}
  return true;
}
function refreshCmp(){const C=cmpData();if(C)renderCmp(C);else $("cmpRes").hidden=true}
/* The result as plain text, to send by WhatsApp, Teams, email or text from the phone's share menu. */
/* Notes for the check (for example "one DC didn't send a manifest"): kept on this phone until Clear, and put on the
   Excel and PDF (in Delivery Details) and the shared missing list. */
const cmpNotes=()=>String(($("cmpNotes")||{}).value||"").replace(/\s+/g," ").trim().slice(0,500);
const saveCmpNotes=()=>{try{const v=$("cmpNotes").value;if(v.trim())localStorage.setItem("lpncmpnotes",v.slice(0,500));else localStorage.removeItem("lpncmpnotes")}catch(e){}};
try{const v=localStorage.getItem("lpncmpnotes");if(v&&$("cmpNotes"))$("cmpNotes").value=String(v).slice(0,500)}catch(e){}
if($("cmpNotes"))$("cmpNotes").addEventListener("input",saveCmpNotes);
const dupText=a=>a.map(d=>d.n+(d.times>2?" ("+d.times+" times)":"")).join(", ");
const nmText=a=>a.map(d=>d.dc+" ("+d.n+(d.n===1?" pallet":" pallets")+")").join(", ");
function cmpShareText(C){
  const {res,cnt,man,kind}=C,d=$("cmpDate").value;
  const miss=res.filter(x=>kind(x)==="missing").map(x=>x.n),book=res.filter(x=>kind(x)==="book").map(x=>x.n);
  return ["Manifest check"+(d?" "+ukDate(d):"")+(cmpTrailer?", trailer "+cmpTrailer:""),
    "Missing from the log ("+miss.length+"): "+(miss.join(", ")||"none"),
    "On the log only, to book in ("+book.length+"): "+(book.join(", ")||"none"),
    ...(C.nmDcs&&C.nmDcs.length?["No manifest received: "+nmText(C.nmDcs)]:[]),
    "Matched: "+cnt.ok+" of "+man.length+" on the manifest"+(cnt.found?" ("+cnt.found+" found by hand: "+res.filter(x=>x.found).map(x=>x.n).join(", ")+")":""),
    ...(C.dups&&C.dups.length?["On the manifest more than once: "+dupText(C.dups)]:[]),
    ...(cnt.booked?["Booked in: "+cnt.booked+" of "+res.length]:[]),
    ...(cmpByDc(C).length?["By DC: "+cmpByDc(C).map(o=>o.dc+": "+dcResText(o,", ")).join("; ")]:[])].concat(C.noLpn?["Pallets with no LPN (check by hand): "+C.noLpn]:[]).concat(cmpNotes()?["Notes: "+cmpNotes()]:[]).join("\n");
}
async function shareCmp(C){
  const text=cmpShareText(C);
  diag("manifest","Share missing list: "+(navigator.share?"share menu":navigator.clipboard?"copy":"none"));
  if(navigator.share){
    try{await navigator.share({title:"Manifest check",text:text});cmpMsg("");return}
    catch(e){if(e&&e.name==="AbortError")return} // closed without sharing; anything else falls back to copying
  }
  const say=t=>{cmpMsg(t);try{$("cmpMsg").scrollIntoView({block:"nearest",behavior:"smooth"})}catch(e){}};
  try{await navigator.clipboard.writeText(text);say("The missing list was copied. Paste it into a message or email.");return}catch(e){}
  say("Sharing isn’t available here. The list is: "+text.replace(/\n/g," · "));
}
function renderCmp(C){
  const {res,cnt,man,kind}=C;
  // What to act on first: missing, log only, no manifest; then matched and the manifest total.
  $("cmpSum").innerHTML="<span>✗ Missing (report): <b>"+cnt.missing+"</b></span><span>⚠ On log only (book in): <b>"+cnt.book+"</b></span>"+(cnt.noman?"<span>⊘ No manifest: <b>"+cnt.noman+"</b></span>":"")+"<span>✓ Matched: <b>"+cnt.ok+"</b>"+(cnt.found?" ("+cnt.found+" by hand)":"")+"</span><span>On manifest: <b>"+man.length+"</b></span><span>Booked in: <b id=\"cmpBkN\">"+cnt.booked+"</b> of "+res.length+" LPNs</span>"+(C.noLpn?"<span>No LPN (check by hand): <b>"+C.noLpn+"</b></span>":"");
  const box=$("cmpRes");box.hidden=false;box.innerHTML="";
  if(feat("shareMissing")){
  const sh=document.createElement("div");sh.className="row";sh.style.margin="0 0 8px";
  const sb=document.createElement("button");sb.type="button";sb.id="cmpShare";sb.textContent="Share missing list";
  sb.onclick=()=>shareCmp(C);sh.appendChild(sb);box.appendChild(sh);testNote("shareMissing",box);
  }
  // A Booked in tick box for each LPN, whatever its result: ticking it doesn't redraw the results (so the Matched list
  // stays open), it only updates the count.
  // The tick box sits in a 44 px tap area (a label round it), so it's easy to hit with a thumb or a glove.
  const bkBox=x=>{const w=document.createElement("label");w.className="bkhit";const c=document.createElement("input");w.appendChild(c);const t=document.createElement("span");t.className="bktxt";t.textContent="Booked in";w.appendChild(t);c.type="checkbox";c.className="bkchk";c.checked=!!x.booked;c.setAttribute("aria-label",x.n+": booked in");c.title="Booked in";
    c.onchange=()=>{const k=norm(x.n);if(c.checked)cmpBooked.add(k);else cmpBooked.delete(k);x.booked=c.checked;saveBooked();const b=$("cmpBkN");if(b)b.textContent=String(res.filter(y=>cmpBooked.has(norm(y.n))).length)};return w};
  const bkRow=(x,extra)=>{const row=document.createElement("div");row.className="ri bkri";const l=document.createElement("span");l.className="l";if(extra)l.textContent=x.n+extra;else lpnShow(l,x.n);row.append(l,bkBox(x));return row};
  {const bh=document.createElement("p");bh.className="note bknote";bh.textContent="Tick Booked in as each pallet is booked in. Any not ticked are left blank on the Excel and PDF, to fill in by hand.";box.appendChild(bh)}
  const mk=(title,cls,items,src,hint,found)=>{
    const h=document.createElement("h3");h.className=cls;h.textContent=title+" ("+items.length+")";box.appendChild(h);
    const note=document.createElement("div");note.className="note";note.style.margin="0 0 4px";note.textContent=items.length?hint:"None";box.appendChild(note);
    items.forEach(x=>{
      const row=document.createElement("div");row.className="ri";
      const l=document.createElement("span");l.className="l";lpnShow(l,x.n);
      const fix=document.createElement("button");fix.textContent="Fix";fix.setAttribute("aria-label","Fix "+x.n);
      const del=document.createElement("button");del.className="d";del.textContent="✕";del.setAttribute("aria-label","Remove "+x.n);
      fix.onclick=()=>{
        const inp=document.createElement("input");inp.value=x.n;inp.setAttribute("autocapitalize","characters");inp.setAttribute("aria-label","Corrected LPN");
        row.replaceChild(inp,l);inp.focus();inp.select();
        let done=false;
        const fin=ok=>{if(done)return;done=true;const v=inp.value.trim();if(ok&&v&&v!==x.n)replaceLine(src,x.n,v);refreshCmp()};
        inp.onblur=()=>fin(true);
        inp.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();fin(true)}else if(e.key==="Escape")fin(false)};
      };
      del.onclick=()=>{replaceLine(src,x.n,"");refreshCmp()};
      let fb=null;if(found){fb=document.createElement("button");fb.type="button";fb.textContent="Found";fb.setAttribute("aria-label","Found "+x.n+" by hand");
        fb.onclick=()=>{cmpFound.add(norm(x.n));refreshCmp()}}
      // The buttons stay together, so on a narrow phone they move under the LPN as one group.
      // Booked in leads the button group: on a narrow phone the LPN has its own line and Booked in, Found, Fix and ✕ go under it.
      const bs=document.createElement("span");bs.className="ribtns";bs.appendChild(bkBox(x));if(found)bs.appendChild(fb);bs.append(fix,del);row.append(l,bs);
      box.appendChild(row);
    });
  };
  mk("✗ Missing from the log","m",res.filter(x=>kind(x)==="missing"),"cmpNums","Not in your log: report these. Tap Fix for a misread number, or Found if it turned up.",true);
  const fd=res.filter(x=>x.found);
  if(fd.length){
    const h=document.createElement("h3");h.className="fd";h.textContent="✓ Found by hand ("+fd.length+")";box.appendChild(h);
    const note=document.createElement("div");note.className="note";note.style.margin="0 0 4px";note.textContent="Counted as matched. Add them to your log too if they’re being booked in.";box.appendChild(note);
    fd.forEach(x=>{const row=document.createElement("div");row.className="ri";
      const l=document.createElement("span");l.className="l";lpnShow(l,x.n);
      const b=document.createElement("button");b.type="button";b.textContent="Not found";b.setAttribute("aria-label",x.n+": not found after all");
      b.onclick=()=>{cmpFound.delete(norm(x.n));refreshCmp()};const bs=document.createElement("span");bs.className="ribtns";bs.append(bkBox(x),b);row.append(l,bs);box.appendChild(row)});
  }
  if(C.dups.length){
    const h=document.createElement("h3");h.className="dp";h.textContent="⚠ On the manifest more than once ("+C.dups.length+")";box.appendChild(h);
    const note=document.createElement("div");note.className="note";note.style.cssText="margin:0 0 8px;overflow-wrap:anywhere";
    note.textContent="Usually a typing mistake on the supplier’s side, so check their manifest. Each is counted once: "+dupText(C.dups);box.appendChild(note);
  }
  if(C.nmDcs.length){
    const h=document.createElement("h3");h.className="nm";h.textContent="⊘ No manifest received ("+cnt.noman+")";box.appendChild(h);
    const note=document.createElement("div");note.className="note";note.style.margin="0 0 4px";
    note.textContent="None of these DCs’ pallets are on the manifest, so it probably wasn’t sent. If it was, tap Count as log only.";box.appendChild(note);
    C.nmDcs.forEach(g=>{
      const row=document.createElement("div");row.className="ri nmri";
      const l=document.createElement("span");l.className="l";l.textContent=g.dc+": "+g.n+(g.n===1?" pallet":" pallets")+" on the log";
      const b=document.createElement("button");b.type="button";b.textContent="Count as log only";b.setAttribute("aria-label",g.dc+": count as log only (its manifest was sent)");
      b.onclick=()=>{cmpNoManKeep.add(g.dc);refreshCmp()};
      row.append(l,b);box.appendChild(row);
      res.filter(x=>kind(x)==="noman"&&x.nm===g.dc).forEach(x=>box.appendChild(bkRow(x)));
    });
  }
  mk("⚠ On the log only","b",res.filter(x=>kind(x)==="book"),"cmpLogNums","Not on the manifest: book these in. Tap Fix for a mistyped number.");
  const ok=res.filter(x=>kind(x)==="ok");
  const det=document.createElement("details");
  const sm=document.createElement("summary");sm.textContent="✓ Matched ("+ok.length+")";det.appendChild(sm);
  if(!ok.length){const ml=document.createElement("div");ml.className="note";ml.style.margin="0";ml.textContent="None";det.appendChild(ml)}
  ok.forEach(x=>det.appendChild(bkRow(x,x.found?" (found by hand)":"")));
  box.appendChild(det);
}
function setLogFrom(list,rowsArr,d,recv,label,trailer){
  logSrc=null;logPdfSrc=null;cmpTrailer=trailer||"";
  logSheets=[{name:"Log copy",grid:logGridFrom(rowsArr,d,recv)}];
  $("cmpLogNums").value=list.join("\n");$("cmpLogName").textContent=label;
  cmpMsg("Log loaded. Add the manifest, then press Check results.");
  if(!$("cmpRes").hidden)refreshCmp();
}
$("cmpUseLog").onclick=()=>{
  if(!rows.length){cmpMsg("The log is empty. Add some pallets first, or upload a log.");return}
  setLogFrom(rows.map(r=>r.lpn),rows,$("date").value,$("recv").value,"Current log: "+rows.length+(rows.length===1?" pallet":" pallets"),$("trailer").value);
};
function fillCmpHist(){
  try{pruneHist()}catch(e){}
  const sel=$("cmpHist");sel.innerHTML="";sel.add(new Option(hist.length?"Or use a saved delivery…":"No saved deliveries yet",""));
  hist.forEach(h=>sel.add(new Option((ukDate(h.date)||"No date")+", "+h.rows.length+" pallets"+(h.recv?" ("+h.recv+")":""),h.id)));
}
$("cmpHist").addEventListener("pointerdown",fillCmpHist);$("cmpHist").addEventListener("focus",fillCmpHist);
$("cmpHist").onchange=()=>{
  const h=hist.find(x=>x.id===$("cmpHist").value);if(!h)return;
  setLogFrom(h.rows.map(r=>r.lpn),h.rows,h.date,h.recv,"Saved delivery: "+(ukDate(h.date)||"No date")+", "+h.rows.length+(h.rows.length===1?" pallet":" pallets"),h.trailer);
  // Its own saved check comes back too, unless there are manifest numbers here already (they're never overwritten).
  if(h.cmp&&!$("cmpNums").value.trim()&&cmpRestore(h.cmp,h))cmpMsg("Brought back this delivery’s saved Manifest check, with its Found marks and Booked in ticks.");
  $("cmpHist").value="";
};
$("cmpCheck").onclick=()=>{
  const C=cmpData();if(!C)return;
  renderCmp(C);cmpMsg("Check the results and fix anything that was misread. Then download or email the document.");
};
$("cmpLogNums").addEventListener("input",()=>{if(!$("cmpRes").hidden)refreshCmp()});
$("cmpNums").addEventListener("input",()=>{if(!$("cmpRes").hidden)refreshCmp()});
$("cmpGo").onclick=async()=>{
  const lines=id=>$(id).value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const uniq=a=>{const seen=new Set();return a.filter(x=>{const k=norm(x);if(!k||seen.has(k))return false;seen.add(k);return true})};
  const C=cmpData();if(!C)return;
  const {logList,man,res,cnt,kind}=C,notes=cmpNotes();
  renderCmp(C);
  cmpMsg("Preparing document…");
  try{
    await loadExcel();
    const d=$("cmpDate").value||"no-date";
    const merge=mergeLog,mergeSrc=merge?logSrc:null;
    await appVersion();
    const wb=new ExcelJS.Workbook();
    if(mergeSrc)await wb.xlsx.load(mergeSrc.buf);
    let tab="Manifest Check",tn=2;
    while(wb.getWorksheet(tab))tab="Manifest Check "+(tn++);
    const ws=wb.addWorksheet(tab);
    const lpnW=xlLpnWidth(res.map(x=>x.n),21);
    const ST={ok:{t:"✓ Matched",f:null},found:{t:"✓ BY HAND",f:null},missing:{t:"✗ MISSING",f:"FFA6A6A6"},book:{t:"⚠ LOG ONLY",f:"FFD0D0D0"},noman:{t:"⊘ NO MANIFEST",f:"FFE4E4E4"}};
    // The Result column fits the longest result on this sheet ("⚠ LOG ONLY", "⊘ NO MANIFEST") in bold 14 pt with its
    // indent, so nothing wraps out of sight (about 13.5 px a capital, 7 px a width unit).
    const stOf=x=>x.found?ST.found:ST[kind(x)];
    const resW=Math.max(19,...[...new Set(res.map(x=>stOf(x).t))].map(t=>Math.ceil((t.length*13.5+24)/7)));
    // A Booked in box on every LPN: ticked for those ticked in the app, blank for the rest (filled in by hand on paper).
    ws.columns=[{width:7},{width:lpnW},{width:18},{width:12},{width:resW},{width:14},{width:2},{width:21},{width:18}];
    const bc={argb:"FF000000"},med={style:"medium",color:bc};
    const border={top:med,left:med,bottom:med,right:med};
    let off=0;
    try{off=await xlLogo(wb,ws,Math.round((7+lpnW+18+12+resW+14)*7.1))}catch(e){off=0}
    const bd=cmpByDc(C);
    const side=[
      {v:["Summary","Count"],h:1},
      {v:["On manifest",man.length]},
      {v:["✓ Matched",cnt.ok]},
      ...(cnt.found?[{v:["✓ of which found by hand",cnt.found]}]:[]),
      {v:["✗ Missing",cnt.missing]},
      {v:["⚠ Log only",cnt.book]},
      ...(cnt.noman?[{v:["⊘ No manifest",cnt.noman]}]:[]),
      ...(cnt.noLpn?[{v:["No LPN pallets",cnt.noLpn]}]:[]),
      null,
      {v:["Delivery Details",""],h:1,merge:1},
      {v:["Date",ukDate(d)],l:1},
      ...(C.nmDcs.length?[{v:["No manifest from",C.nmDcs.map(g=>g.dc).join(", ")],l:1}]:[]),
      // Under its own label across both columns (as Notes), the first 30 then "and n more", so the row stays a sensible height.
      ...(C.dups.length?[{v:["On manifest more than once",""],l:1,merge:1},{v:[dupText(C.dups.slice(0,30))+(C.dups.length>30?" and "+(C.dups.length-30)+" more":""),""],merge:1,note:1}]:[]),
      ...(bd.length?[{v:["By DC",""],h:1,merge:1}].concat(bd.map(o=>({v:[o.dc,dcResText(o)],l:1}))):[]),
      ...(notes?[{v:["Notes",""],h:1,merge:1},{v:[notes,""],merge:1,note:1}]:[])
    ];
    const HD="FFE6E9ED";
    const n=Math.max(res.length,side.length-1);
    const H=xlTitle(ws,off,9,"Manifest check","Date: "+ukDate(d)+"     On manifest: "+man.length+"     Matched: "+cnt.ok+"     Missing: "+cnt.missing+"     Log only: "+cnt.book+(cnt.noman?"     No manifest: "+cnt.noman:"")+(cnt.noLpn?"     No LPN: "+cnt.noLpn:""));
    const nl=(cnt.noLpn?1:0)+(cnt.noman?1:0)+(cnt.found?1:0),lastL=H+res.length,s1=H+4+nl,s2a=H+6+nl,s2b=H+7+nl+(C.nmDcs.length?1:0)+(C.dups.length?2:0)+(bd.length?1+bd.length:0)+(notes?2:0);
    for(let i=-1;i<n;i++){
      const r=ws.getRow(H+i+1);
      const head=i<0,x=head?null:res[i],k0=x?kind(x):null,st=x?stOf(x):null;
      const left=head?["#","LPN","On manifest","On log","Result","Booked in"]:x?[i+1,x.n,x.man?"Yes":"No",x.log?"Yes":x.found?"By hand":"No",st.t,x.booked?"✓":""]:null;
      const right=side[i+1]||null;
      const put=(col,val,o)=>{
        const c=r.getCell(col);c.value=val;
        c.font={name:o.mono?"Courier New":"Arial",size:14,bold:!!o.bold,color:bc};
        c.border=o.box;
        c.alignment=o.center?{vertical:"middle",horizontal:"center",wrapText:true}:{vertical:"middle",horizontal:"left",indent:1,wrapText:true};
        if(o.fill)c.fill=xlFill(o.fill);
      };
      if(left)left.forEach((v,k)=>put(k+1,v,{bold:head||k0!=="ok"||x.found,mono:!head&&k===1,fill:head?HD:(st.f||(i%2?XL_ZEBRA:null)),center:k!==1&&k!==4,box:xlBox(1,6,H,lastL,k+1,r.number)}));
      if(right){
        const hd=!!right.h,inB1=i+1<=4+nl,bx=c=>inB1?xlBox(8,9,H,s1,c,r.number):xlBox(8,9,s2a,s2b,c,r.number);
        put(8,right.v[0],{bold:hd||!!right.l,fill:(hd||right.l)?HD:null,box:bx(8)});
        put(9,right.v[1],{bold:hd,fill:hd?HD:null,center:typeof right.v[1]==="number",box:bx(9)});
        if(right.merge)ws.mergeCells(r.number,8,r.number,9);
      }
      r.height=(head||(right&&right.h))?32:Math.min(409,Math.max(24,x?xlLpnLines(x.n,lpnW)*18+6:0,right&&typeof right.v[0]==="string"?xlLines(right.v[0],right.note?39:21)*18+6:0,right&&!right.merge&&typeof right.v[1]==="string"&&right.v[1]?xlLines(right.v[1],18)*18+6:0));
    }
    xlMadeWith(ws,H+n+2,9);
    xlPrint(ws,H);
    if(merge&&!logSrc){
      const sheets=logSheets&&logSheets.length?logSheets:[{name:"Log copy",grid:[["LPN"],...logList.map(n=>[n])]}];
      sheets.forEach(sh=>{
        const g=trimGrid(sh.grid);if(!g.length)return;
        let nm="Log copy",tk=2;while(wb.getWorksheet(nm))nm="Log copy "+(tk++);
        const lw=wb.addWorksheet(nm),nc=g[0].length,wd=[];
        for(let c=0;c<nc;c++){let m=0;g.forEach(r=>{const t=String(r[c]);if(t)m=Math.max(m,t.length)});wd.push(m?Math.min(40,Math.max(10,Math.round(m*1.25))):3)}
        lw.columns=wd.map(w=>({width:w}));
        g.forEach((r,i)=>r.forEach((v,c)=>{
          if(v===""||v==null)return;
          const cell=lw.getRow(i+1).getCell(c+1);cell.value=typeof v==="number"?v:String(v);
          cell.font={name:"Arial",size:14,bold:i===0,color:bc};cell.border=border;
          if(i===0)cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:HD}};
        }));
        lw.pageSetup={orientation:nc>4?"landscape":"portrait",paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:"1:1",margins:{left:0.4,right:0.4,top:0.6,bottom:0.6,header:0.3,footer:0.3}};
      });
    }
    const outName=mergeSrc?mergeSrc.name.replace(/\.xlsx$/i,"")+" (with manifest check).xlsx":"Manifest-check-"+d+fileTag(cmpTrailer)+".xlsx";
    pdfJob=()=>buildCmpPdf(res,cnt,man.length,d,merge?{list:logList,pdf:logPdfSrc,sheets:logSheets}:null,notes,C.nmDcs,cmpByDc(C),C.dups);
    await sendFile(await wb.xlsx.writeBuffer(),outName,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    cmpMsg("");
  }catch(err){
    if(err&&err.code==="declined"){cmpMsg("");return}
    cmpMsg("Couldn’t create the document: "+((err&&err.message)||"error"));
  }
};
// The manifest date starts as today's date (on this phone's clock) each time the app opens; it can still be changed.
$("cmpDate").value=localToday();
try{localStorage.removeItem("lpncmpdate")}catch(e){} // the date older builds remembered
/* ---- prefix presets ---- */
const PRESET_URL="presets.json";
const BUILTIN={"Standard":"RUN, QUB, VLT, RBY, IM, MDW, V, R, Q, M"};
let filePresets={},localPresets={};
const pfxMsg=t=>{$("pfxMsg").textContent=t};
const normList=v=>(Array.isArray(v)?v.join(","):String(v)).toUpperCase().split(/[^A-Z]+/).filter(Boolean).join(", ");
const presets=()=>({...(Object.keys(filePresets).length?filePresets:BUILTIN),...localPresets});
const savePfx=()=>{try{localStorage.setItem("lpncmppfx",$("cmpPfx").value)}catch(e){}};
const saveLocal=()=>{try{localStorage.setItem("lpnpresets",JSON.stringify(localPresets))}catch(e){}};
function fillPresets(){
  const s=$("cmpPreset");s.innerHTML="";
  const a=document.createElement("option");a.value="__all";a.textContent="All prefixes (leave blank)";s.appendChild(a);
  Object.keys(presets()).forEach(n=>{const o=document.createElement("option");o.textContent=n;s.appendChild(o)});
  const c=document.createElement("option");c.value="__custom";c.textContent="Custom (not saved as a preset)";s.appendChild(c);
  syncSelect();
}
function syncSelect(){
  const cur=normList($("cmpPfx").value),p=presets();
  if(!cur){$("cmpPreset").value="__all";if(typeof pfxSummary==="function")pfxSummary();return}
  const hit=Object.keys(p).find(n=>normList(p[n])===cur);
  $("cmpPreset").value=hit||"__custom";
  if(typeof pfxSummary==="function")pfxSummary();
}
function applyPreset(){
  const n=$("cmpPreset").value,p=presets();
  if(n==="__all"){$("cmpPfx").value="";savePfx();return}
  if(n==="__custom"||!p[n])return;
  $("cmpPfx").value=normList(p[n]);savePfx();
}
async function loadPresetFile(){
  if(!PRESET_URL)return;
  try{
    const r=await fetch(PRESET_URL,{cache:"no-store"});
    if(!r.ok)throw new Error("missing");
    const j=await r.json(),o={};
    Object.keys(j).forEach(k=>{if(k[0]!=="_"){const v=normList(j[k]);if(v)o[k]=v}});
    filePresets=o;pfxMsg("");
  }catch(e){pfxMsg("Couldn’t load "+PRESET_URL+", so the built-in preset is being used.")}
  fillPresets();
}
try{const p=JSON.parse(localStorage.getItem("lpnpresets")||"{}");localPresets={};if(p&&typeof p==="object"&&!Array.isArray(p))Object.keys(p).forEach(n=>{const l=normList(p[n]==null?"":p[n]);if(l)localPresets[n]=l})}catch(e){localPresets={}}
try{
  if(localStorage.getItem("lpncmppfxv")!=="3"){
    const old=normList(localStorage.getItem("lpncmppfx")||"");
    if(old==="RUN, QUB, VLT, RBY, IM, V, R, Q"||old==="RUN, QUB, VLT, RBY, IM, MDW, V, R, Q, M")localStorage.setItem("lpncmppfx","");
    localStorage.setItem("lpncmppfxv","3");
  }
}catch(e){}
try{$("cmpPfx").value=localStorage.getItem("lpncmppfx")||""}catch(e){}
fillPresets();loadPresetFile();
$("cmpPreset").onchange=()=>{applyPreset();pfxMsg("");showPfxAdd()};
$("cmpPfx").oninput=()=>{savePfx();syncSelect();showPfxAdd()};
$("pfxSave").onclick=()=>{
  const name=$("pfxName").value.trim().replace(/[\r\n]+/g," "),list=normList($("cmpPfx").value);
  if(!name){pfxMsg("Type a name for the preset first.");return}
  if(name[0]==="_"){pfxMsg("A preset name can’t start with an underscore.");return}
  if(!list){pfxMsg("Add some prefixes to the list first.");return}
  localPresets[name]=list;saveLocal();fillPresets();$("cmpPreset").value=name;$("pfxName").value="";
  pfxMsg("Saved “"+name+"”."+" It is saved in this browser. Use Download presets file to share it.");
};
$("pfxDel").onclick=()=>{
  const n=$("cmpPreset").value;
  if(n==="__custom"||n==="__all"){pfxMsg("Choose a saved preset to delete.");return}
  if(Object.prototype.hasOwnProperty.call(localPresets,n)){
    delete localPresets[n];saveLocal();fillPresets();
    pfxMsg("Deleted “"+n+"”."+(presets()[n]?" The version from the presets file is now used.":""));
  }else pfxMsg("“"+n+"” is built in or comes from the presets file, so it can’t be deleted here."+" Edit presets.json to remove it.");
};
$("pfxDl").onclick=()=>{
  const o={"_note":"Each preset is a name and a comma-separated list of LPN prefixes. Edit this file and upload it next to index.html."};
  const p=presets();Object.keys(p).forEach(n=>{o[n]=normList(p[n])});
  saveBlob(JSON.stringify(o,null,2)+"\n","application/json","presets.json");
  pfxMsg("Downloaded presets.json. Replace the file next to the app with it to share these presets.");
};
$("dlMail").onclick=()=>emailVia($("dl").onclick,"dlmsg");
$("expBtn").onclick=()=>{const m=$("expMenu");m.hidden=!m.hidden;$("expBtn").setAttribute("aria-expanded",!m.hidden);
  if(!m.hidden){const last=[...m.querySelectorAll("button")].filter(b=>!b.hidden).pop();if(last&&last.scrollIntoView)last.scrollIntoView({block:"nearest"})}}; // the last item clear of the entry bar
$("expMenu").addEventListener("click",e=>{if(e.target.closest("button")){$("expMenu").hidden=true;$("expBtn").setAttribute("aria-expanded","false")}});
async function printBuf(buf,fname,m){
  let printed=false;
  try{
    const url=URL.createObjectURL(new Blob([buf],{type:"application/pdf"}));
    const fr=document.createElement("iframe");fr.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    fr.onload=()=>{try{fr.contentWindow.focus();fr.contentWindow.print();printed=true}catch(e){}};
    fr.src=url;document.body.appendChild(fr);
    await new Promise(r=>setTimeout(r,1500));
    setTimeout(()=>{fr.remove();URL.revokeObjectURL(url)},60000);
  }catch(e){}
  if(printed){m.textContent="";return}
  await saveOnly(buf,fname,"application/pdf");
  m.textContent="Print view isn’t available here, so a PDF was saved instead. Open it to print.";
}
$("prn").onclick=async()=>{
  const m=$("dlmsg");m.textContent="";
  if(!rows.length){m.textContent="Add at least one LPN before printing.";return}
  if(!expectCheck(m))return;
  const d=$("date").value||"no-date";
  try{
    m.textContent="Preparing the print copy…";
    await printBuf(await buildLogPdf(d),"LPN-log-"+d+fileTag()+".pdf",m);
    markExported();
  }catch(e){m.textContent="Couldn’t prepare the print copy: "+((e&&e.message)||"unknown error")}
};
async function printTally(m){
  m.textContent="";
  try{m.textContent="Preparing the tally sheet…";await printBuf(await buildTallyPdf(),"LPN-tally-sheet.pdf",m)}
  catch(e){m.textContent="Couldn’t prepare the tally sheet: "+((e&&e.message)||"unknown error")}
}
$("tallyBtn").onclick=()=>printTally($("dlmsg"));
// With the pallet log switched off (only the Manifest check on the page), the tally sheet is in the Manifest check's step 1.
$("cmpTally").onclick=()=>printTally($("cmpMsg"));
$("cmpExpBtn").onclick=()=>{const m=$("cmpExpMenu");m.hidden=!m.hidden;$("cmpExpBtn").setAttribute("aria-expanded",!m.hidden)};
$("cmpExpMenu").addEventListener("click",e=>{if(e.target.closest("button")){$("cmpExpMenu").hidden=true;$("cmpExpBtn").setAttribute("aria-expanded","false")}});
// Escape closes an open Export menu and puts focus back on its button.
document.addEventListener("keydown",e=>{if(e.key!=="Escape")return;[["expMenu","expBtn"],["cmpExpMenu","cmpExpBtn"]].forEach(([mn,bt])=>{if(!$(mn).hidden){$(mn).hidden=true;$(bt).setAttribute("aria-expanded","false");$(bt).focus()}})});
$("cmpPrn").onclick=async()=>{
  const C=cmpData();if(!C)return;
  renderCmp(C);
  const d=$("cmpDate").value||"no-date",merge=mergeLog;
  try{
    cmpMsg("Preparing the print copy…");
    const buf=await buildCmpPdf(C.res,C.cnt,C.man.length,d,merge?{list:C.logList,pdf:logPdfSrc,sheets:logSheets}:null,cmpNotes(),C.nmDcs,cmpByDc(C),C.dups);
    await printBuf(buf,"Manifest-check-"+d+fileTag(cmpTrailer)+".pdf",{set textContent(t){cmpMsg(t)}});
  }catch(e){cmpMsg("Couldn’t prepare the print copy: "+((e&&e.message)||"error"))}
};
$("cmpMail").onclick=()=>emailVia($("cmpGo").onclick,"cmpMsg");
$("cmpToggle").onclick=()=>{
  if(document.documentElement.classList.contains("cmponly"))return; // the only thing on the page: it stays open
  fillCmpHist();
  const open=$("cmpBody").hidden;
  $("cmpBody").hidden=!open;$("cmpToggle").setAttribute("aria-expanded",open?"true":"false");
};

/* ---- live manifest tracking in the Pallet log ---- */
function manState(){
  const mp=new Map();
  // With the Manifest check switched off (config.js) or Simple view on, manifest numbers are ignored: no tracking or warnings.
  if(feat("manifestCheck")&&!cfg.simple)$("cmpNums").value.split(/\r?\n/).forEach(s=>{s=s.trim();const k=norm(s);if(k&&!mp.has(k))mp.set(k,s)});
  const logged=new Set(rows.map(r=>norm(r.lpn)));
  let found=0;const missing=[];
  mp.forEach((v,k)=>{if(logged.has(k))found++;else missing.push(v)});
  return {total:mp.size,found:found,missing:missing,extra:rows.filter(r=>!mp.has(norm(r.lpn))&&!isNoLpn(r.lpn)).length,has:x=>mp.has(norm(x))};
}
function manLive(){
  const box=$("manLive");if(!box)return null;
  const s=manState();
  if(!s.total||cfg.simple){box.hidden=true;return null}
  box.hidden=false;
  box.className="manlive "+(s.missing.length||s.extra?"bad":"ok");
  $("manTxt").textContent="Manifest: "+s.found+" of "+s.total+" found"+(s.missing.length?" · "+s.missing.length+" still to find":" ✓ all found")+(s.extra?" · "+s.extra+" not on manifest":"");
  $("manShow").hidden=!s.missing.length;
  const ub=$("manUseExp"),ex=($("expect").value||"").trim();
  ub.hidden=!!ex;ub.textContent="Use "+s.total+" as expected";
  if(!s.missing.length){$("manList").hidden=true;$("manShow").setAttribute("aria-expanded","false");$("manShow").textContent="Show missing"}
  $("manList").textContent=s.missing.join("\n");
  return s;
}
$("manShow").onclick=()=>{const open=$("manList").hidden;$("manList").hidden=!open;$("manShow").setAttribute("aria-expanded",String(open));$("manShow").textContent=open?"Hide missing":"Show missing"};
(function(){
  const el=$("cmpNums"),d=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value");
  const keep=()=>{try{localStorage.setItem("lpncmpman",d.get.call(el))}catch(e){}if(typeof summary==="function")summary()};
  Object.defineProperty(el,"value",{get(){return d.get.call(this)},set(v){d.set.call(this,v);keep()},configurable:true});
  el.addEventListener("input",keep);
  try{const v=localStorage.getItem("lpncmpman");if(v)d.set.call(el,v)}catch(e){}
  summary();
})();
$("manUseExp").onclick=()=>{const s=manState();if(!s.total)return;$("expect").value=String(s.total);save();summary();if(typeof updateDel==="function")updateDel()};
