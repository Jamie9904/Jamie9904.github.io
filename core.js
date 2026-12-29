/* First time on this phone: nothing of the app's is stored yet (checked before anything is saved). */
const FIRST_OPEN=(()=>{try{for(let i=0;i<localStorage.length;i++){if(/^lpn/.test(localStorage.key(i)))return false}return true}catch(e){return false}})();
/* Site settings from config.js (loaded before this file): which features are shown, and which carry a note that
   they are still being tested. A missing or broken config.js means every feature on and no notes. */
const FEATURES=["palletLog","report","manifestCheck","manifestPhotos","liveScan","scanByPhoto","photoUpload","torch","damage","refused","noLpn","fppDesc","palletDesc","exportReminder","twoPhones","tallySheet","shareMissing","findLpn","shareApp","welcome","whatsNew","newLook","apkDownload"];
/* Pallets that arrived without an LPN are logged as "No LPN 1", "No LPN 2", … (numbered within the delivery). */
const isNoLpn=v=>/^No LPN \d+$/i.test(String(v==null?"":v).trim());
const SITE=(()=>{
  const c=window.LPN_CONFIG&&typeof window.LPN_CONFIG==="object"?window.LPN_CONFIG:{},f=c.features||{},t=c.testing||{},on={},test={};
  const own=(o,k)=>o&&typeof o==="object"&&Object.prototype.hasOwnProperty.call(o,k)?o[k]:undefined; // only the file's own settings
  FEATURES.forEach(k=>{on[k]=own(f,k)!==false;test[k]=on[k]&&own(t,k)===true});
  // With the pallet log off, the parts that only work with it are off too (only the Manifest check is left).
  if(!on.palletLog)["liveScan","scanByPhoto","photoUpload","torch","damage","refused","noLpn","fppDesc","palletDesc","exportReminder","twoPhones","findLpn","welcome"].forEach(k=>{on[k]=false;test[k]=false});
  return {on,test};
})();
const feat=k=>SITE.on[k]!==false;
/* The "in testing" note for feature k, put into el (where: an insertAdjacentElement position). Returns it, or null. */
function testNote(k,el,where){
  if(!SITE.test[k]||!el)return null;
  const n=document.createElement("p");n.className="note testnote";n.dataset.test=k;
  const what={apkDownload:"The Android app download",newLook:"The new look",palletLog:"The pallet log",noLpn:"Logging pallets with no LPN",refused:"Marking pallets as refused",exportReminder:"The reminder about deliveries not exported",twoPhones:"Sharing the log",tallySheet:"The blank tally sheet",fppDesc:"Descriptions for FPP pallets",palletDesc:"Descriptions on any pallet",manifestCheck:"The Manifest check",manifestPhotos:"Reading photos",liveScan:"Live scan",scanByPhoto:"Scan by photo",photoUpload:"Upload photo",torch:"The torch",damage:"Marking damage",shareMissing:"Share missing list",findLpn:"Find an LPN",shareApp:"Share this app"}[k];
  n.textContent=k==="report"?"In testing: reports may not always arrive yet, so for anything urgent also use Download problem report in Settings."
    :k==="newLook"?"In testing: the new look is still being finished. If anything is hard to read, choose your own colours or a Quick theme below"+(feat("report")?", and use Report a problem to tell us.":".")
    :"In testing: "+what+" may not always work yet, so check what it gives you"+(feat("report")?", and use Report a problem if something goes wrong.":".");
  el.insertAdjacentElement(where||"beforeend",n);return n;
}
/* Help text with the parts for switched-off features taken out: data-f="x" is removed when x is off, data-nf="x"
   when x is on. Numbered headings ("1. …") are renumbered so the Guide has no gaps. */
function siteHtml(html){
  const t=document.createElement("template");t.innerHTML=html;
  // data-f="a|b": kept while either feature is on.
  t.content.querySelectorAll("[data-f]").forEach(e=>{if(!e.dataset.f.split("|").some(feat))e.remove()});
  t.content.querySelectorAll("[data-nf]").forEach(e=>{if(feat(e.dataset.nf))e.remove()});
  t.content.querySelectorAll("[data-f],[data-nf]").forEach(e=>{e.removeAttribute("data-f");e.removeAttribute("data-nf")});
  let n=0;t.content.querySelectorAll("h3").forEach(h=>{const m=h.textContent.match(/^\d+\. (.*)$/);if(m)h.textContent=(++n)+". "+m[1]});
  return t.innerHTML;
}
/* Problem log: the last 300 notable events (manifest reads, script errors) kept on this device, so a problem
   report can be downloaded from Settings and sent for troubleshooting. It only leaves the device when attached to a report the user sends (Settings > Report a problem or idea). */
function diag(kind,msg){
  try{
    let a=[];try{a=JSON.parse(localStorage.getItem("lpndiag")||"[]");if(!Array.isArray(a))a=[]}catch(e){a=[]}
    a.push({t:new Date().toISOString(),k:String(kind).slice(0,20),m:String(msg).slice(0,300)});
    if(a.length>300)a=a.slice(-300);
    localStorage.setItem("lpndiag",JSON.stringify(a));
  }catch(e){}
}
window.addEventListener("error",e=>diag("error",(e.message||"error")+(e.filename?" at "+String(e.filename).split("/").pop()+":"+e.lineno:"")));
window.addEventListener("unhandledrejection",e=>{let m="";try{const r=e.reason;m=(r&&r.message)||String(r)}catch(x){m="unknown"}diag("error","Unhandled: "+m)});
const TYPES=["BB","FMCG","FPP","Mixed"];
let rows=[];
let delCollapsed=false;
const DEL_F=["date","recv","notes","expect","trailer","sealIn","sealOut"];
/* Delivery details that Share log sends with the pallets (the trailer goes as t, as in every version), with their
   length limits and the names used in messages. */
const SHARE_DEL=["expect","sealIn","sealOut","notes"],SHARE_LIM={trailer:40,expect:4,sealIn:40,sealOut:40,notes:500};
const SHARE_NAME={trailer:"trailer",expect:"expected pallets",sealIn:"seal in",sealOut:"seal out",notes:"delivery notes"};
let exported=null;
function logSig(){let h=0;const s=rows.map(r=>r.lpn+"|"+r.type+"|"+(r.fsdu?1:0)+(r.dmg?"|"+r.dmg:"")+(r.desc?"|d:"+r.desc:"")+(r.ref?"|r":"")).join(",");for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return rows.length+":"+h}
/* "-TR4471" for file names: from the trailer box, or from the trailer given (the Manifest check passes the trailer of
   the delivery it checked, or "" when that isn't known). */
function fileTag(tr){
  const t=String((tr!==undefined?tr:$("trailer")&&$("trailer").value)||"").trim().replace(/[^A-Za-z0-9-]+/g,"-").replace(/-{2,}/g,"-").replace(/^-+|-+$/g,"").slice(0,20);
  return t?"-"+t:"";
}
function getDel(){const o={};DEL_F.forEach(k=>{o[k]=$(k).value});o.exp=exported;return o}
function setDel(o){o=o||{};shareDelOff();DEL_F.forEach(k=>{$(k).value=k==="date"?(o.date||localToday()):(o[k]||"")});exported=o.exp||null;sealHint();syncClear()}
/* A Share log question about different delivery details belongs to the delivery it was asked on: another
   delivery (or Clear trailer) closes it, so Use theirs can't land on the wrong one. */
function shareDelOff(){const b=document.getElementById("delShareBar");if(b)b.hidden=true;if(typeof shareDelWant!=="undefined")shareDelWant=null}
/* The Clear trailer, seals and notes button is only active when one of them has something in it. */
function syncClear(){const b=$("delClear");if(b)b.disabled=!["trailer","sealIn","sealOut","notes"].some(k=>($(k).value||"").trim())}
const $=id=>document.getElementById(id);
function syncType(){const v=$("type").value;$("type").dataset.t=v;document.querySelectorAll("#tyb button").forEach(b=>{const on=b.dataset.t===v;b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)})}
let cfg={defType:"BB",check:true,sound:true,size:"1",keepType:true,vibrate:true,confirmScan:false,refScan:true,tone:"classic",dateFmt:"uk",awake:true,keys:true,simple:false,site:""};
/* Saved data can come back from a backup file, so everything read from storage is checked and tidied before use.
   A damaged or crafted backup then can't stop the app starting or put anything odd into an export. */
const isTxt=v=>typeof v==="string"||typeof v==="number";
const CFG_OK={tone:["classic","soft","high","chirp"],size:["1","1.12","1.25"],dateFmt:["uk","us","iso"],defType:TYPES};
function cleanCfg(c){const out={};if(c&&typeof c==="object"&&!Array.isArray(c))Object.keys(cfg).forEach(k=>{if(typeof c[k]===typeof cfg[k]&&(!CFG_OK[k]||CFG_OK[k].indexOf(c[k])>=0))out[k]=c[k]});if(typeof out.site==="string")out.site=out.site.replace(/\s+/g," ").trim().slice(0,40);return out}
/* The site or store name from Settings, added to every export's title ("" when not set). */
const siteName=()=>String(cfg.site||"").replace(/\s+/g," ").trim().slice(0,40);
const isoTime=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(v)&&!isNaN(new Date(v));
function cleanRows(a){return (Array.isArray(a)?a:[]).filter(r=>r&&typeof r==="object"&&isTxt(r.lpn)&&String(r.lpn).trim()).map(r=>{const o={lpn:String(r.lpn).trim().slice(0,100),type:TYPES.indexOf(r.type)>=0?r.type:"Mixed",fsdu:!!r.fsdu};const g=isTxt(r.dmg)?String(r.dmg).replace(/\s+/g," ").trim().slice(0,60):"";if(g)o.dmg=g;const d=isTxt(r.desc)?String(r.desc).replace(/\s+/g," ").trim().slice(0,60):"";if(d)o.desc=d;if(r.ref===true)o.ref=true;return o})}
function cleanDel(o){
  o=o&&typeof o==="object"?o:{};const out={};
  DEL_F.forEach(k=>{out[k]=isTxt(o[k])?String(o[k]).slice(0,2000):""});
  if(!/^\d{4}-\d{2}-\d{2}$/.test(out.date))out.date="";
  const e=o.exp;out.exp=e&&typeof e==="object"&&isoTime(e.at)&&typeof e.sig==="string"?{at:e.at,sig:e.sig}:null;
  return out;
}
function cleanHist(a){return (Array.isArray(a)?a:[]).filter(h=>h&&typeof h==="object"&&!Array.isArray(h)).map((h,i)=>{const o=Object.assign(cleanDel(h),{id:isTxt(h.id)?String(h.id):"r"+Date.now()+i,saved:isoTime(h.saved)?h.saved:"",rows:cleanRows(h.rows)});const c=cleanCmpSave(h.cmp);if(c)o.cmp=c;return o})}
/* A saved delivery's Manifest check (manifest numbers, notes, date, Found marks, Booked in ticks, DCs counted as log only):
   kept with the delivery so opening it brings the check back. Builds before this one leave it out, which is fine. */
function cleanCmpSave(c){
  if(!c||typeof c!=="object"||Array.isArray(c))return null;
  const keys=a=>(Array.isArray(a)?a:[]).filter(x=>typeof x==="string"&&x&&x.length<=40).slice(0,5000);
  const o={man:typeof c.man==="string"?c.man.slice(0,100000):"",notes:typeof c.notes==="string"?c.notes.slice(0,500):"",date:/^\d{4}-\d{2}-\d{2}$/.test(c.date||"")?c.date:"",
    found:keys(c.found),booked:keys(c.booked),noman:keys(c.noman)};
  return o.man.trim()||o.notes.trim()||o.found.length||o.booked.length?o:null;
}
function cleanNames(a){return (Array.isArray(a)?a:[]).filter(v=>typeof v==="string"&&v.trim()).map(v=>v.trim().slice(0,60)).slice(0,6)}
const okLogo=v=>typeof v==="string"&&/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v);
try{const c=JSON.parse(localStorage.getItem("lpncfg")||"null");cfg=Object.assign(cfg,cleanCfg(c))}catch(e){}
if(!TYPES.includes(cfg.defType))cfg.defType="BB";
const saveCfg=()=>{try{localStorage.setItem("lpncfg",JSON.stringify(cfg))}catch(e){}};
const applyCfg=()=>{document.documentElement.style.setProperty("--ts",cfg.size||"1");const dc=document.getElementById("dockCnt");if(dc&&dc.dataset.opts)try{fitDock(dc,JSON.parse(dc.dataset.opts))}catch(e){}};
applyCfg();
let actx=null;
// [pitch, start, length, loudness]
const TONES={classic:[[880,0,.09]],soft:[[620,0,.13,.08]],high:[[1320,0,.07]],chirp:[[990,0,.05],[1480,.07,.06]]};
function sfx(kind){
  if(cfg.vibrate){try{navigator.vibrate&&navigator.vibrate(kind==="warn"?[140,80,140]:[70])}catch(e){}}
  if(!cfg.sound)return;
  try{
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    actx=actx||new AC();if(actx.state==="suspended")actx.resume();
    // The "added" sound can be chosen in Settings (so phones side by side at the dock can be told apart); the warning
    // stays the same low double buzz everywhere, so it's always recognised.
    const seq=kind==="warn"?[[300,0,.14],[300,.2,.14]]:(TONES[cfg.tone]||TONES.classic);
    seq.forEach(a=>{const o=actx.createOscillator(),g=actx.createGain();o.type=kind==="warn"?"square":"sine";o.frequency.value=a[0];g.gain.value=kind==="warn"?.12:(a[3]||.12);o.connect(g);g.connect(actx.destination);const t0=actx.currentTime+a[1];o.start(t0);o.stop(t0+a[2])});
  }catch(e){}
}

function load(){
  try{
    const d=localStorage.getItem("lpnlog");
    if(d){const o=JSON.parse(d);rows=cleanRows(o&&o.rows);setDel(cleanDel(o));}
  }catch(e){}
  if(!$("date").value)$("date").value=localToday();
}
/* Keeps "No LPN n" numbers unique in the log: Undo or an import can bring back a number that has been used again
   since, so a repeat gets the next free number. */
function fixNoLpn(){
  const used=new Set();let max=0;rows.forEach(r=>{const m=/^No LPN (\d+)$/i.exec(String(r.lpn).trim());if(m)max=Math.max(max,+m[1])});
  rows.forEach(r=>{const m=/^No LPN (\d+)$/i.exec(String(r.lpn).trim());if(!m)return;if(used.has(+m[1]))r.lpn="No LPN "+(++max);else used.add(+m[1])});
}
function save(){
  fixNoLpn();
  try{localStorage.setItem("lpnlog",JSON.stringify(Object.assign({rows:rows},getDel())))}catch(e){}
}
function render(){
  syncType();
  const b=$("body");b.innerHTML="";
  if(!rows.length){b.innerHTML='<tr><td colspan="5" class="empty"><b>No pallets yet.</b> Pick the type, then scan or type the first LPN in the LPN number box. <button type="button" class="linkbtn" id="toLpn">Go to LPN number</button></td></tr>';
    const g=$("toLpn");if(g)g.onclick=()=>$("lpn").focus()}
  const q=($("flt").value||"").trim().toUpperCase().replace(/\s+/g,""),ft=$("fltType").value,ff=$("fltFsdu").value,fd=$("fltDc")&&!$("fltDc").hidden&&typeof dcGroup==="function"?$("fltDc").value:""; // fltDc: the Android app's DC filter
  if($("fltClear"))$("fltClear").hidden=!$("flt").value;
  let shown=0;
  // Numbers only (3 or more): the end of the LPN first, as people read the last digits off a label; anywhere in it
  // when no LPN ends with them.
  const lp=r=>r.lpn.toUpperCase().replace(/\s+/g,""),tail=/^\d{3,}$/.test(q)&&rows.some(r=>lp(r).endsWith(q));
  rows.forEach((r,i)=>{
    if(q&&(tail?!lp(r).endsWith(q):lp(r).indexOf(q)<0))return;
    if(ft&&r.type!==ft)return;
    if(fd&&dcGroup(r.lpn)!==fd)return;
    if(ff==="y"&&!r.fsdu)return;
    if(ff==="n"&&r.fsdu)return;
    shown++;
    const tr=document.createElement("tr");tr.dataset.t=r.type;
    const n=document.createElement("td");n.textContent=i+1;
    // The LPN is a button, so it can be edited with the keyboard and screen readers too, not only by tapping.
    const l=document.createElement("td");l.className="l";
    const eb=document.createElement("button");eb.type="button";eb.className="lpnedit";lpnShow(eb,r.lpn);eb.title=feat("damage")?"Tap to edit or mark damage":"Tap to edit";eb.setAttribute("aria-label","Edit LPN "+r.lpn+(r.ref?", refused, sent back":"")+(r.dmg?", damaged: "+r.dmg:"")+(feat("damage")?", or mark damage":""));eb.dataset.i=i;l.appendChild(eb);
    if(r.ref){tr.classList.add("refused");const rt=document.createElement("span");rt.className="reftag";rt.textContent="Refused: sent back";l.appendChild(rt)}
    if(r.dmg){tr.classList.add("dmg");const dt=document.createElement("span");dt.className="dmgtag";dt.textContent="Damaged: "+r.dmg;l.appendChild(dt)}
    if(isNoLpn(r.lpn))eb.classList.add("nolpn");
    // Press and hold (or Ctrl+C on it) copies the LPN, to paste into an email or another system.
    {let t=null,x=0,y=0;
     eb.addEventListener("pointerdown",e=>{held=false;if(e.button!==0)return;x=e.clientX;y=e.clientY;clearTimeout(t);t=setTimeout(()=>{held=true;copyLpn(r.lpn)},600)});
     eb.addEventListener("pointermove",e=>{if(Math.abs(e.clientX-x)>10||Math.abs(e.clientY-y)>10)clearTimeout(t)});
     ["pointerup","pointercancel","pointerleave"].forEach(k=>eb.addEventListener(k,()=>clearTimeout(t)));
     eb.addEventListener("contextmenu",e=>{if(held)e.preventDefault()});
     eb.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="c"&&!String(window.getSelection&&getSelection())){e.preventDefault();copyLpn(r.lpn)}});}
    if(r.desc){const dd=document.createElement("span");dd.className="desctag";dd.textContent=r.desc;l.appendChild(dd)}
    l.onclick=()=>{
      if(held){held=false;return} // the end of a press and hold that copied the LPN
      if(l.querySelector("input"))return;
      const noL=isNoLpn(r.lpn),fromAdd=focusDesc; // opened by itself after adding (No LPN or an FPP pallet)
      const inp=document.createElement("input");inp.value=noL?"":r.lpn;inp.setAttribute("autocapitalize","characters");inp.setAttribute("aria-label",noL?"LPN for "+r.lpn+", if you find one":"Edit LPN");if(noL)inp.placeholder="LPN if found";
      l.textContent="";l.appendChild(inp);
      // Damage choices in a row under the pallet while it is being edited. Taps on them don't take focus from the
      // LPN box (phones would otherwise close the edit before the tap lands).
      // (with damage switched off in config.js, an empty row stands in, so the rest works the same)
      // (with damage switched off in config.js and no description to edit, an empty row stands in, so the rest works the same)
      const wantDesc=noL||!!r.desc||(r.type==="FPP"&&feat("fppDesc"))||feat("palletDesc"),useRow=feat("damage")||feat("refused")||wantDesc;
      const dr=useRow?dmgRow(r,(g,key)=>{dmgPick=g;finish(true,key)},{damage:feat("damage"),desc:wantDesc,auto:fromAdd,save:key=>finish(true,key),refuse:feat("refused")?((v,key)=>{if(v&&cfg.refScan&&!isNoLpn(r.lpn)){finish(true,key);askRefScan(r);return}refPick=v;finish(true,key)}):null}):document.createElement("tr");if(useRow)tr.after(dr);
      if(focusDesc&&dr._desc){focusDesc=false;dr._desc.focus()}else{focusDesc=false;inp.focus();inp.select()}
      // Keep the choices clear of the entry bar on phones (the page keeps room for it when scrolling).
      try{dr.scrollIntoView({block:"nearest"})}catch(e){}
      // A box that opened by itself (and its damage choices) must not sit under the "Added" note: scroll it clear, or if the
      // page can't scroll that far, take the note away early unless it is a warning.
      if(fromAdd&&dr._desc){const fl=$("flash");if(fl&&!fl.hidden){const a=dr.getBoundingClientRect(),f=fl.getBoundingClientRect();
        if(f.top<a.bottom&&f.bottom>a.top){window.scrollBy(0,a.bottom-f.top+8);const a2=dr.getBoundingClientRect();if(f.top<a2.bottom&&f.bottom>a2.top&&!fl.classList.contains("warn"))fl.hidden=true}}}
      // A tapped pallet (its LPN box has focus): the taller row (Description, damage, Refused, Copy LPN) must not push the
      // pallet's own LPN up under the column header (small phones, Extra large text), and should come clear of the "Added"
      // note and the Undo bar as far as that allows. If the note still covers it, it goes early unless it is a warning.
      else if(useRow){const hd=tr.closest("table")&&tr.closest("table").querySelector("th"),
        room=()=>tr.getBoundingClientRect().top-(hd?Math.max(0,hd.getBoundingClientRect().bottom):0)-4,
        over=el=>{if(!el||el.hidden)return 0;const a=dr.getBoundingClientRect(),f=el.getBoundingClientRect();return f.height&&f.top<a.bottom&&f.bottom>a.top?a.bottom-f.top+8:0};
       if(room()<0)window.scrollBy(0,room());
       [$("flash"),$("undoBar")].forEach(el=>{const need=over(el);if(need)window.scrollBy(0,Math.min(need,Math.max(0,room())));
         if(el&&el.id==="flash"&&over(el)&&!el.classList.contains("warn"))el.hidden=true})}
      // A tap on the row's words (the testing note, "Damage:") doesn't close the edit; its boxes and buttons work as usual.
      if(useRow)dr.addEventListener("pointerdown",e=>{if(!e.target.closest("input,button,select,textarea,label,a"))e.preventDefault()});
      let done=false,dmgPick,refPick;
      const finish=(ok,key)=>{
        if(done)return;done=true;dr.remove();
        // Escape drops a description that was typed: say so, so it isn't lost without anyone knowing.
        if(!ok&&dr._desc&&dr._desc.value.trim()&&dr._desc.value.trim()!==(r.desc||""))$("msg").textContent="Description not saved for "+r.lpn+".";
        // Everything changed in this edit goes back with one Undo.
        const said=[],backs=[],name=r.lpn;
        if(ok&&dr._desc){
          const d=dr._desc.value.replace(/\s+/g," ").trim().slice(0,60),wasD=r.desc||"";
          if(d!==wasD){if(d)r.desc=d;else delete r.desc;said.push(d?"Description saved for "+name:"Description removed from "+name);backs.push(()=>{if(wasD)r.desc=wasD;else delete r.desc})}
        }
        if(ok&&refPick!==undefined&&refPick!==!!r.ref){
          const was=!!r.ref;if(refPick)r.ref=true;else delete r.ref;
          said.push(refPick?"Marked "+name+" as refused (sent back)":name+" is no longer marked as refused");backs.push(()=>{if(was)r.ref=true;else delete r.ref});
        }
        if(ok&&dmgPick!==undefined&&dmgPick!==(r.dmg||"")){
          const was=r.dmg||"";if(dmgPick)r.dmg=dmgPick;else delete r.dmg;
          said.push(dmgPick?"Marked "+name+" as damaged ("+dmgPick+")":"Damage note removed from "+name);backs.push(()=>{if(was)r.dmg=was;else delete r.dmg});
        }
        const v=tidyLpn(inp.value);
        if(ok&&v&&v!==r.lpn){
          const u=v.toUpperCase().replace(/\s+/g,"");
          const dup=rows.some((z,k)=>k!==i&&z.lpn.toUpperCase().replace(/\s+/g,"")===u);
          const old=r.lpn;r.lpn=v;
          // The same checks as adding a pallet (format, prefix list, digits), as a note: the change stays, with Undo.
          const odd=!dup&&cfg.check&&!isNoLpn(v)?lpnIssues(v).filter(x=>!/^already/.test(x)):[];
          $("msg").textContent=dup?"Note: "+v+" is already in the log.":odd.length?"Note: "+v+" "+odd[0]+". Check it, or use Undo.":"";
          if(dup||odd.length)sfx("warn");
          said.push("Changed "+old+" to "+v);backs.push(()=>{r.lpn=old});
        }
        if(said.length){save();showUndo(said.join(". "),()=>{backs.forEach(f=>f());save();render()})}
        // Tab past the last choice can land on another control in this pallet's row (when the browser is slow, before
        // the redraw): go back to its LPN as well, the same as when focus is lost.
        const ae=document.activeElement,inRow=!!(ae&&ae!==inp&&tr.contains(ae));
        render();
        // Back on the edited LPN, so keyboard users don't lose their place.
        // (also when focus was on a part of the table that has just been redrawn)
        // A box that opened by itself after adding goes back to the LPN box, so the next pallet can be scanned.
        if(fromAdd&&key&&$("lpn")){$("lpn").focus();return}
        if(key||inRow||!document.activeElement||document.activeElement===document.body){const back=document.querySelector('#body .lpnedit[data-i="'+i+'"]');if(back)back.focus({preventScroll:!key})}
      };
      // Finish when focus leaves both the LPN box and the damage choices.
      inp.onblur=()=>setTimeout(()=>{if(!dr.contains(document.activeElement)&&document.activeElement!==inp)finish(true)},0);
      dr.addEventListener("focusout",()=>setTimeout(()=>{if(!dr.contains(document.activeElement)&&document.activeElement!==inp)finish(true)},0));
      dr.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();finish(false,true)}});
      inp.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();finish(true,true)}else if(e.key==="Escape"){finish(false,true)}
        // Tab goes on to the damage choices (they come after the rest of the row on the page).
        else if(e.key==="Tab"&&!e.shiftKey&&dr.querySelector("input,button")){e.preventDefault();dr.querySelector("input,button").focus()}};
      if(dr.querySelector("input,button"))dr.querySelector("input,button").addEventListener("keydown",e=>{if(e.key==="Tab"&&e.shiftKey){e.preventDefault();inp.focus()}});
    };
    const t=document.createElement("td");
    const s=document.createElement("select");
    TYPES.forEach(x=>{const o=document.createElement("option");o.textContent=x;if(x===r.type)o.selected=true;s.appendChild(o)});
    s.dataset.t=r.type;s.setAttribute("aria-label","Pallet type for "+r.lpn);
    s.onchange=()=>{r.type=s.value;s.dataset.t=s.value;tr.dataset.t=s.value;save();summary()};
    t.appendChild(s);
    const f=document.createElement("td");
    const cb=document.createElement("input");cb.type="checkbox";cb.checked=!!r.fsdu;cb.setAttribute("aria-label","FSDU for "+r.lpn);
    cb.onchange=()=>{r.fsdu=cb.checked;save()};
    f.className="f";f.onclick=e=>{if(e.target!==cb){cb.checked=!cb.checked;r.fsdu=cb.checked;save()}};
    f.appendChild(cb);
    const x=document.createElement("td");
    const btn=document.createElement("button");btn.className="d";btn.textContent="✕";btn.setAttribute("aria-label","Delete "+r.lpn);
    btn.onclick=()=>{const removed=rows.splice(i,1)[0];save();render();showUndo("Removed "+removed.lpn,()=>{rows.splice(Math.min(i,rows.length),0,removed);save();render()})};
    x.appendChild(btn);
    tr.append(n,l,t,f,x);b.appendChild(tr);
  });
  if(rows.length&&!shown){b.innerHTML='<tr><td colspan="5" class="empty">No pallets match the search</td></tr>'}
  const fi=$("fltInfo");const fa=!!(q||ft||ff||fd);fi.hidden=!fa;if(fa)fi.textContent="Showing "+shown+" of "+rows.length+" pallets (counts above are for the whole log).";
  summary();
}
/* The damage choices shown under a pallet while it is edited. pick(reason or "", fromKeyboard). */
const DMG_REASONS=["Crushed","Wet"];
function dmgRow(r,pick,opt){
  opt=opt||{damage:true};
  const tr=document.createElement("tr");tr.className="dmgrow";
  const td=document.createElement("td");td.colSpan=5;tr.appendChild(td);
  // Description (for pallets with no LPN, FPP pallets, any pallet when palletDesc is on, or any pallet that already has one): saved when the edit closes.
  if(opt.desc){
    const dl=document.createElement("div");dl.className="descline";
    const id="desc"+Math.random().toString(36).slice(2,8),lb=document.createElement("label");lb.htmlFor=id;lb.textContent="Description";
    const di=document.createElement("input");di.id=id;di.maxLength=60;di.value=r.desc||"";const fpp=r.type==="FPP"&&!isNoLpn(r.lpn);di.placeholder=fpp?"What’s on it, e.g. kitchen roll":isNoLpn(r.lpn)?"Optional: wrap, labels, PO number":"Optional: contents, labels, PO";
    di.setAttribute("aria-label","Description for "+r.lpn);
    // A handheld scanner can type the next pallet's code here (the box opens by itself after No LPN or an FPP pallet). If a
    // fresh description is one word with digits typed at scanner speed (under 35 ms a character; people take 100 ms or
    // more), it goes to the LPN box as the next pallet, so the usual checks and warnings apply. Anything typed by hand,
    // even if it looks like an LPN (a PO number such as PO12345678), stays as the description.
    let t0=0;di.addEventListener("input",()=>{if(di.value.length<=1)t0=performance.now();if(!di.value)t0=0});
    di.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();const raw=di.value.trim();
      const fast=t0&&raw.length>=6&&performance.now()-t0<raw.length*35+100;
      if(!r.desc&&fast&&!/\s/.test(raw)&&/\d{4}/.test(raw)){di.value="";opt.save&&opt.save(false);$("lpn").value=raw;add();return}
      opt.save&&opt.save(true)}};
    dl.append(lb,di);td.appendChild(dl);tr._desc=di;
    const tn=isNoLpn(r.lpn)?testNote("noLpn",td):fpp&&feat("fppDesc")?(testNote("fppDesc",td)||testNote("palletDesc",td)):feat("palletDesc")?testNote("palletDesc",td):null;
    // Screen readers hear why focus moved here (the "Added" message can be cut off by the move) and how to carry on.
    const say=[];
    if(opt.auto){const h=document.createElement("span");h.className="srhint";h.id=id+"h";
      h.textContent=($("flash").hidden?"Added "+r.lpn:$("flash").textContent)+". Optional: "+(fpp?"type what’s on it":"describe the pallet")+", or press Enter to skip and scan the next one.";
      dl.appendChild(h);say.push(h.id)}
    if(tn){tn.id=id+"t";say.push(tn.id)}
    if(say.length)di.setAttribute("aria-describedby",say.join(" "));
  }
  // Refused: the pallet came off the trailer but was sent back with the driver. It stays on the log and exports,
  // marked, and isn't counted as received. Added after the damage choices, so Tab reaches them first.
  const addRef=()=>{
    const rl=document.createElement("div");rl.className="refline";
    // Copy LPN: the one-tap way to copy (pressing and holding the LPN does the same).
    if(!isNoLpn(r.lpn)){const cb=document.createElement("button");cb.type="button";cb.className="copybtn";cb.textContent="Copy LPN";cb.setAttribute("aria-label","Copy "+r.lpn);
      const k=e=>e.preventDefault();cb.addEventListener("pointerdown",k);cb.addEventListener("mousedown",k);cb.onclick=()=>copyLpn(r.lpn);rl.appendChild(cb)}
    if(!opt.refuse){if(rl.firstChild)td.appendChild(rl);return}
    const rb=document.createElement("button");rb.type="button";rb.className="refbtn";rb.textContent=r.ref?"Not refused":"Refused (sent back)";
    if(r.ref)rb.classList.add("on");rb.setAttribute("aria-label",(r.ref?"Mark "+r.lpn+" as not refused":"Mark "+r.lpn+" as refused, sent back with the driver"));
    const keep=e=>e.preventDefault();rb.addEventListener("pointerdown",keep);rb.addEventListener("mousedown",keep);
    rb.onclick=e=>opt.refuse(!r.ref,e.detail===0);
    rl.insertBefore(rb,rl.firstChild);td.appendChild(rl);
    testNote("refused",rl);
  };
  if(opt.damage===false){addRef();return tr}
  const box=document.createElement("div");box.className="dmgbox";box.setAttribute("role","group");box.setAttribute("aria-label","Damage for "+r.lpn);td.appendChild(box);
  const lab=document.createElement("span");lab.className="dmglab";lab.textContent="Damage:";box.appendChild(lab);
  const cur=r.dmg||"",keep=e=>e.preventDefault();
  const btn=(text,val)=>{const b=document.createElement("button");b.type="button";b.textContent=text;b.setAttribute("aria-pressed",String(cur===val||!!(val===null&&cur&&DMG_REASONS.indexOf(cur)<0)));
    b.addEventListener("pointerdown",keep);b.addEventListener("mousedown",keep);box.appendChild(b);return b};
  const nb=btn("None","");nb.classList.add("none");nb.onclick=e=>pick("",e.detail===0);
  DMG_REASONS.forEach(x=>{btn(x,x).onclick=e=>pick(x,e.detail===0)});
  const oth=btn("Other…",null);
  const ow=document.createElement("span");ow.className="dmgother";ow.hidden=true;
  const oi=document.createElement("input");oi.maxLength=60;oi.setAttribute("aria-label","Other damage, for example torn label");oi.placeholder="What’s wrong?";
  const ok=document.createElement("button");ok.type="button";ok.textContent="Save";ok.addEventListener("pointerdown",keep);ok.addEventListener("mousedown",keep);
  const go=key=>{const v=oi.value.replace(/\s+/g," ").trim().slice(0,60);if(v)pick(v,key);else oi.focus()};
  ok.onclick=e=>go(e.detail===0);oi.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();go(true)}};
  ow.append(oi,ok);box.appendChild(ow);
  oth.onclick=()=>{ow.hidden=false;if(cur&&DMG_REASONS.indexOf(cur)<0)oi.value=cur;oi.focus()};
  const tn=testNote("damage",td);if(tn)tn.style.margin="0 0 6px";
  addRef();return tr;
}
function extras(){const o=[];const e=parseInt($("expect").value,10);if(e>=0)o.push(["Expected pallets",String(e)]);
  // Pallets per DC when the trailer had more than one (or expected numbers per DC were set in the Android app).
  const bd=typeof dcLogText==="function"?dcLogText(rows,typeof LPN_APK_DCEXP==="function"?LPN_APK_DCEXP():null,{min:2,plain:true}):"";if(bd)o.push(["By DC",bd]);
[["trailer","Trailer number"],["sealIn","Seal in"],["sealOut","Seal out"]].forEach(f=>{const v=($(f[0]).value||"").trim();if(v)o.push([f[1],v])});const n=($("notes").value||"").trim();if(n)o.push(["Notes",n]);rows.forEach(r=>{if(r.ref)o.push(["Refused pallet",r.lpn+": sent back with the driver"])});rows.forEach(r=>{if(r.dmg)o.push(["Damaged pallet",r.lpn+": "+r.dmg])});rows.forEach(r=>{if(r.desc)o.push(["Pallet description",r.lpn+": "+r.desc])});return o}
$("sum").addEventListener("click",e=>{
  const b=e.target.closest(".sumbtn");if(!b)return;
  const k=b.dataset.f,on=b.getAttribute("aria-pressed")==="true";
  $("fltType").value="";$("fltFsdu").value="";if(!on){if(k==="FSDU")$("fltFsdu").value="y";else $("fltType").value=k}
  render();const again=$("sum").querySelector('.sumbtn[data-f="'+k+'"]');if(again)again.focus();
});
function summary(){
  $("undoLast").hidden=!rows.length;
  {const en=$("expNote"),fresh=exported&&exported.sig===logSig();
   if(exported&&rows.length){const t=new Date(exported.at),hm=String(t.getHours()).padStart(2,"0")+":"+String(t.getMinutes()).padStart(2,"0");en.hidden=false;en.textContent=fresh?"Exported at "+hm+".":"Changed since it was exported at "+hm+".";en.classList.toggle("stale",!fresh)}else en.hidden=true;
   if(!fresh)$("nextBar").hidden=true;}
  const ms=typeof manLive==="function"?manLive():null;
  updateDel();{const ex=parseInt($("expect").value,10),dc=$("dockCnt");
    const full=ms?ms.found+" of "+ms.total+" on manifest":rows.length?rows.length+(ex>=0?" of "+ex:"")+" logged":"";
    // The longest wording that fits the entry bar (narrow phones and Extra large text get the short one), never cut off.
    const n=rows.length,opts=!n&&!ms?[""]:ms?[ms.found+"/"+ms.total+" on manifest",ms.found+"/"+ms.total,String(ms.found)]:ex>=0?[n+" of "+ex+" logged",n+"/"+ex+" logged",n+"/"+ex,String(n)]:[n+" logged",String(n)];
    fitDock(dc,opts);dc.title=full;dc.setAttribute("aria-label",full);}
  const ei=$("expInfo"),ex=parseInt($("expect").value,10);
  if(ex>=0&&ms&&ms.total===ex)ei.hidden=true;
  else if(ex>=0){const d=rows.length-ex;ei.hidden=false;ei.className="expinfo "+(d===0?"ok":d<0?"prog":"bad");ei.textContent=rows.length+" of "+ex+" expected"+(d===0?" ✓ all accounted for":d<0?" ("+(-d)+" to go)":" ("+d+" more than expected)")}else ei.hidden=true;
  const t=typeCounts(),c=t.c;
  // Each type and FSDU is a button: tapping one shows only those pallets in the log, tapping it again shows all.
  const ft=$("fltType").value,ff=$("fltFsdu").value,tb=(k,n,on)=>"<button type=\"button\" class=\"sumbtn\" data-f=\""+k+"\" aria-pressed=\""+on+"\" aria-label=\""+k+" "+n+"\"><b>"+n+"</b>"+k+"</button>";
  $("sum").innerHTML="<span><b>"+t.total+"</b>Total</span>"+["BB","FMCG","FPP","Mixed"].map(k=>tb(k,c[k],ft===k&&!ff)).join("")+tb("FSDU",t.fsdu,ff==="y"&&!ft)+(t.refused?"<span class=\"refsum\"><b>"+t.refused+"</b>Refused</span>":"");
  drawTypeBar(c,t.total,ex);
}
/* The new look shows an LPN like its printed label: the prefix quieter and the digits in threes (VLT 004 040 281). The
   gaps are spacing, not characters, so the text, copying, searching and every export keep the plain number. */
function lpnShow(el,v){el.textContent=v;if(!document.documentElement.classList.contains("nl"))return;const m=/^([A-Z]{3})(\d{3})(\d{3})(\d{3})$/.exec(v);if(!m)return;
  el.textContent="";const sp=(c,t)=>{const s=document.createElement("span");s.className=c;s.textContent=t;el.appendChild(s)};sp("lp",m[1]);sp("lg",m[2]);sp("lg",m[3]);sp("lg",m[4])}
/* The new look's bar under the totals: one segment per pallet type, sized by its count, then what's still to come
   (expected pallets not logged yet). Decoration only: the numbers are in the totals beside it. */
function drawTypeBar(c,total,ex){if(!document.documentElement.classList.contains("nl"))return;let bar=$("tbar");
  if(!bar){bar=document.createElement("div");bar.id="tbar";bar.className="tbar";bar.setAttribute("aria-hidden","true");$("sum").after(bar)}
  const seg=[["bb",c.BB],["fm",c.FMCG],["fp",c.FPP],["mx",c.Mixed],["left",ex>0?Math.max(ex-total,0):0]];
  if(bar.children.length!==seg.length){bar.textContent="";seg.forEach(([k])=>{const i=document.createElement("i");i.className=k;bar.appendChild(i)})}
  // The segments stay and only change size, so the bar grows smoothly as pallets are added.
  seg.forEach(([k,n],x)=>{const i=bar.children[x];i.hidden=!n;i.style.flexGrow=n});bar.hidden=!seg.some(x=>x[1]>0);}
/* Pallets received, by type: FSDU pallets and refused pallets (sent back) are left out and counted on their own, so the
   total never counts a pallet twice. Used by
   the totals on screen and by every export. */
function typeCounts(list){
  list=list||rows;
  const c={BB:0,FMCG:0,FPP:0,Mixed:0},got=list.filter(r=>!r.ref),counted=got.filter(r=>!r.fsdu);counted.forEach(r=>{if(c[r.type]!==undefined)c[r.type]++});
  return {c:c,total:counted.length,fsdu:got.length-counted.length,refused:list.length-got.length};
}
/* LPN digit counts: 9 or 10 after the letters, except IM (full pallet picks), which has 10 or 11. */
function lpnDigitsOk(x){const m=String(x).toUpperCase().replace(/\s+/g,"").match(/^([A-Z]+)(\d+)$/);if(!m)return false;const n=m[2].length;return m[1]==="IM"?n===10||n===11:n===9||n===10}
function lpnIssues(v){
  const out=[];
  const u=v.toUpperCase().replace(/\s+/g,"");
  if(rows.some(r=>r.lpn.toUpperCase().replace(/\s+/g,"")===u))out.push("already logged");
  const m=u.match(/^([A-Z]{1,3})(\d+)$/);
  if(!m)out.push("doesn’t look like an LPN (1 to 3 letters then digits)");
  else{
    const pf=typeof getPfx==="function"?getPfx():[];
    if(pf.length&&pf.indexOf(m[1])<0)out.push("prefix "+m[1]+" isn’t in your prefix list");
    if(!lpnDigitsOk(u))out.push("has "+m[2].length+" digits ("+(m[1]==="IM"?"IM numbers have 10 or 11":"usually 9 or 10")+")");
  }
  return out;
}
let pendingAdd=null;
// Escape skips a waiting warning, but not while a panel is open or another box (like an LPN being edited) has the key.
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape"||$("chkBar").hidden)return;
  if(($("panel")&&!$("panel").hidden)||($("instBox")&&!$("instBox").hidden))return;
  const t=e.target;if(t&&/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)&&t.id!=="lpn")return;
  $("chkSkip").click();
});
/* Called once when the check bar is answered or cleared (Upload photo waits for it before the next photo). */
let onCheckDone=null;
function hideCheck(){pendingAdd=null;$("chkBar").hidden=true;const f=onCheckDone;onCheckDone=null;if(f)setTimeout(f,0)}
/* ask: a reason to always ask before adding (an LPN read from a label's printed text, which can be misread). */
/* Refused pallets are confirmed by scanning (or typing) the same LPN again, so a stray tap can't mark one (Settings,
   on by default). Anything else scanned next cancels it; it also lapses after 2 minutes. */
let refWait=null;
function askRefScan(r){refWait={r:r,k:String(r.lpn).toUpperCase().replace(/\s+/g,""),t:Date.now()};
  $("msg").textContent="Scan or type "+r.lpn+" again to confirm it was refused (sent back). Scanning anything else cancels it.";
  if($("smsg"))$("smsg").textContent="Scan "+r.lpn+" again to confirm it was refused."}
function refCheck(v){
  const w=refWait;if(!w)return false;refWait=null;
  if(Date.now()-w.t>120000||rows.indexOf(w.r)<0||String(v).toUpperCase().replace(/\s+/g,"")!==w.k)return false;
  w.r.ref=true;save();render();sfx("ok");
  const m="Marked "+w.r.lpn+" as refused (sent back)";$("msg").textContent=m+".";showUndo(m,()=>{delete w.r.ref;save();render()});return true;
}
function tryAdd(v,scan,ask){
  if(pendingAdd)return false;
  if(refCheck(v))return "ref";
  const issues=cfg.check?lpnIssues(v):[];
  if(!issues.length&&!(scan&&cfg.confirmScan)&&!ask){addValue(v);return true}
  pendingAdd={v:v,type:$("type").value,fsdu:$("fsdu").checked};
  $("fsdu").checked=false;
  $("chkTxt").textContent=(ask?ask+" ":"")+(issues.length?"Check "+v+": "+issues.join("; ")+".":ask?"Add it as "+pendingAdd.type+"?":"Scanned "+v+" as "+pendingAdd.type+". Add it?");
  $("chkAdd").textContent=issues.length?"Add anyway":"Add";
  $("chkBar").hidden=false;
  $("msg").textContent="";
  if(issues.length)sfx("warn");
  return false;
}
/* An LPN typed by hand, tidied: capitals, without spaces or dashes ("vlt 0040-40265" becomes VLT004040265), so it
   matches the manifest. Only when the result is LPN-shaped (1 to 3 letters, then digits): anything else, such as
   another kind of barcode, is left exactly as it was entered. */
function tidyLpn(v){const s=String(v==null?"":v).trim(),u=s.toUpperCase().replace(/[\s\-\u2010-\u2015]+/g,"");return /^[A-Z]{1,3}\d+$/.test(u)?u:s}
let lastAdded=null;
function add(){
  const v=tidyLpn($("lpn").value);
  if(!v){$("msg").textContent="Enter an LPN number first.";return}
  // The same LPN again within 2 seconds of being added is a scanner trigger pressed twice: ignored, not asked about.
  const refFor=v=>!!refWait&&String(v).toUpperCase().replace(/\s+/g,"")===refWait.k; // confirming a refusal is never a double scan
  if(lastAdded&&lastAdded.v===v&&performance.now()-lastAdded.t<2000&&rows.length&&rows[rows.length-1].lpn===v&&!refFor(v)){
    $("lpn").value="";$("msg").textContent=v+" was added a moment ago, so the second scan was ignored.";$("lpn").focus();return}
  // A warning is waiting for an answer: keep this LPN in the box rather than losing it (a handheld scanner types
  // and presses Enter without anyone looking at the screen).
  if(pendingAdd){$("msg").textContent="Answer the check first (Skip or Add anyway), then add "+v+".";sfx("warn");$("lpn").select();return}
  tryAdd(v);
  $("lpn").value="";$("lpn").focus();
}
/* Share log: pallets from another phone are added after this log's. One already here isn't added twice;
   a No LPN pallet gets this log's next free number. One Undo takes just those away. Returns what happened. */
function mergePallets(list){
  const mine=new Set(),norm=v=>String(v).toUpperCase().replace(/\s+/g,""),have=new Set(rows.map(r=>norm(r.lpn)));
  let added=0,dup=0,n=0;rows.forEach(r=>{const m=/^No LPN (\d+)$/i.exec(String(r.lpn).trim());if(m)n=Math.max(n,+m[1])});
  cleanRows(list).forEach(r=>{
    if(isNoLpn(r.lpn))r.lpn="No LPN "+(++n);
    else if(have.has(norm(r.lpn))){dup++;return}
    have.add(norm(r.lpn));rows.push(r);mine.add(r);added++;
  });
  const said=(added?"Added "+added+" pallet"+(added===1?"":"s")+" from the other phone.":"No new pallets from the other phone.")+(dup?" "+dup+" "+(dup===1?"was":"were")+" already in this log.":"");
  if(added){save();render();sfx("ok");showUndo("Added "+added+" pallet"+(added===1?"":"s")+" from the other phone",()=>{rows=rows.filter(r=>!mine.has(r));save();render()})} // takes away only these, so pallets logged since stay
  diag("merge","Share log: "+added+" added, "+dup+" already here");
  return said;
}
let held=false;
function copyLpn(v){
  const said=()=>{$("msg").textContent="Copied "+v+".";try{if(cfg.vibrate&&navigator.vibrate)navigator.vibrate(30)}catch(e){}};
  const old=()=>{const ta=document.createElement("textarea");ta.value=v;ta.setAttribute("readonly","");ta.style.cssText="position:fixed;opacity:0;top:0";document.body.appendChild(ta);ta.select();
    let ok=false;try{ok=document.execCommand("copy")}catch(e){}ta.remove();if(ok)said();else $("msg").textContent="Couldn’t copy "+v+" on this phone."};
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(said,old);else old();
}
/* Several LPNs pasted into the LPN box at once (from an email or a message, one per line or with commas between):
   each is added with the type and FSDU chosen. Ones the usual checks would ask about are left out and named, so
   they can be looked at; one Undo takes away the rest. */
function addPasted(text){
  // Split on new lines, commas and semicolons (a space inside one LPN, "VLT 004040265", stays part of it), then tidy.
  let parts=String(text).split(/[\r\n,;\t]+/).map(s=>s.trim()).filter(Boolean);
  if(parts.length<2)parts=String(text).split(/\s+/).filter(Boolean); // one line of LPNs with spaces between
  const list=parts.map(tidyLpn).slice(0,300);
  if(pendingAdd){$("msg").textContent="Answer the check first (Skip or Add anyway), then paste again.";sfx("warn");return}
  const type=$("type").value,fsdu=$("fsdu").checked,mine=[],skipped=[];
  list.forEach(v=>{
    const issues=cfg.check?lpnIssues(v):[];
    if(issues.length){const i=issues[0];skipped.push(v+" "+(/^already/.test(i)?"is already logged":/^prefix/.test(i)?"has a prefix not in your list":i.replace(/ \(.*\)$/,"")));return}
    const r={lpn:v.slice(0,100),type:type,fsdu:fsdu};rows.push(r);mine.push(r);
  });
  $("fsdu").checked=false;if($("flt").value)$("flt").value="";
  if(mine.length){save();render();sfx("ok");showUndo("Added "+mine.length+" pasted pallet"+(mine.length===1?"":"s"),()=>{rows=rows.filter(r=>mine.indexOf(r)<0);save();render()})}
  else if(skipped.length)sfx("warn");
  // The Undo bar says how many were added, so this only names what wasn't (and what to do), to keep it short.
  $("msg").textContent=skipped.length?(mine.length?"":"No pasted pallets were added. ")+"Not added: "+skipped.slice(0,3).join("; ")+(skipped.length>3?"; and "+(skipped.length-3)+" more":"")+". Type or scan "+(skipped.length===1?"it":"them")+" to add "+(skipped.length===1?"it":"them")+".":"";
}
function addValue(v,o){
  lastAdded={v:v,t:performance.now()};
  if(typeof onAdded==="function")onAdded(v);
  o=o||{type:$("type").value,fsdu:$("fsdu").checked};
  $("msg").textContent="";
  rows.push({lpn:v,type:o.type,fsdu:!!o.fsdu});
  if(o===undefined||!arguments[1])$("fsdu").checked=false;
  if($("flt").value){$("flt").value=""} // an old search would hide the pallet just added
  if(!cfg.keepType){$("type").value=cfg.defType;$("type").dataset.t=cfg.defType}
  const off=!isNoLpn(v)&&typeof manState==="function"&&(()=>{const s=manState();return s.total&&!s.has(v)})();
  save();render();sfx(off?"warn":"ok");
  if(rows.length===1&&($("recv").value||"").trim())delCollapsed=delFoldPref()!=="open";
  updateDel();flashAdded(v,o.type,!!o.fsdu);
  // An FPP pallet opens its description box, so what's on it (a full pallet of kitchen roll) can be typed in.
  // Not during Live scan: the phone's keyboard would cover the camera. Those are tapped afterwards.
  if(o.type==="FPP"&&!isNoLpn(v)&&feat("fppDesc")&&!(typeof scanning!=="undefined"&&scanning))openDesc(rows.length-1);
}
/* Puts the first wording that fits in the entry bar's pallet count (the last one if none does). */
function fitDock(dc,opts){dc.dataset.opts=JSON.stringify(opts);for(let i=0;i<opts.length;i++){dc.textContent=opts[i];if(i===opts.length-1||!dc.clientWidth||dc.scrollWidth<=dc.clientWidth)return}}
// Rotating the phone or changing the text size changes the room, so the wording is chosen again.
addEventListener("resize",()=>{const dc=$("dockCnt");if(dc&&dc.dataset.opts)try{fitDock(dc,JSON.parse(dc.dataset.opts))}catch(e){}});
/* Opens pallet i for editing with its description box focused. */
function openDesc(i){setTimeout(()=>{const b=document.querySelector('#body .lpnedit[data-i="'+i+'"]');if(b){focusDesc=true;b.click()}},0)}
/* No LPN button: logs a pallet with no LPN as the next "No LPN n", with the type and FSDU chosen, then opens it so a
   description (or the real LPN, if found) can be added. */
let focusDesc=false;
function addNoLpn(){
  if(pendingAdd){$("msg").textContent="Answer the check first (Skip or Add anyway), then add the pallet with no LPN.";sfx("warn");return}
  let n=0;rows.forEach(r=>{const m=/^No LPN (\d+)$/i.exec(String(r.lpn).trim());if(m)n=Math.max(n,+m[1])});
  addValue("No LPN "+(n+1));
  openDesc(rows.length-1);
}
let flashTimer=null;
function flashAdded(v,t,f){
  const el=$("flash");el.dataset.t=t;el.hidden=false;const en=document.querySelector(".entry");const ub=$("undoBar"),ph=matchMedia("(max-width:759px)").matches;
  // On phones the Undo bar sits in the same place, so the note goes just above it while it shows.
  el.style.bottom=((ph&&en?en.offsetHeight+10:20)+(ph&&ub&&!ub.hidden?ub.offsetHeight+8:0))+"px";
  let man="";
  if(typeof manState==="function"&&!isNoLpn(v)){const s=manState();if(s.total)man=s.has(v)?" · ✓ on manifest":" · ⚠ NOT on manifest"}
  el.classList.toggle("warn",man.indexOf("NOT")>=0);
  // The type as a badge in its colour, so a wrong type stands out at a glance.
  el.textContent="";const b=document.createElement("b");b.className="ftype";b.textContent=t;
  el.append("Added #"+rows.length+": "+v+" · ",b,(f?" · FSDU":"")+man);
  clearTimeout(flashTimer);flashTimer=setTimeout(()=>{el.hidden=true},man.indexOf("NOT")>=0?4000:2200);
}
/* A gentle check of the seal numbers: the same number in both boxes, or two lengths that differ (seals on one trailer
   are normally the same kind). While typing it only clears a warning; a new one shows when you leave the box. */
function sealIssue(){
  const n=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,""),a=n($("sealIn").value),b=n($("sealOut").value);
  if(!a||!b)return "";
  if(a===b)return "Seal in and seal out are the same number. Check them: the seal put on should be a new one.";
  if(a.length!==b.length)return "Seal in has "+a.length+" characters and seal out has "+b.length+". Check neither is mistyped.";
  return "";
}
function sealHint(live){const w=$("sealWarn");if(!w)return;const t=sealIssue();if(live&&t&&w.textContent!==t){if(w.textContent)w.textContent="";return}if(w.textContent!==t)w.textContent=t}
function delFoldPref(){try{return localStorage.getItem("lpndelfold")||""}catch(e){return ""}}
function updateDel(){
  const card=$("delCard");if(!card)return;
  if(!rows.length)delCollapsed=false;
  const d=$("date").value,r=($("recv").value||"").trim(),e=parseInt($("expect").value,10),tr=($("trailer").value||"").trim();
  $("delSumTxt").textContent=[ukDate(d)||"No date",r||"No name",e>=0?e+" expected":"",tr?"Trailer "+tr:""].filter(Boolean).join(" · ");
  card.classList.toggle("hasrows",rows.length>0);
  card.classList.toggle("dcollapsed",delCollapsed&&rows.length>0);
  $("delSum").setAttribute("aria-expanded",String(!(delCollapsed&&rows.length>0)));
}
function showDate(){
  const v=$("date").value;$("dateShow").textContent=v?ukDate(v):"Pick a date";$("dateShow").classList.toggle("ph",!v);
}
$("chkSkip").onclick=()=>{hideCheck();$("lpn").focus()};
$("chkAdd").onclick=()=>{const p=pendingAdd;hideCheck();if(p)addValue(p.v,{type:p.type,fsdu:p.fsdu});$("lpn").focus()};
let undoTimer=null;
/* On phones the Undo bar shows just above the entry bar (styles.css), where it can be seen. It stays 20 seconds,
   and doesn't go while it has focus. */
/* Undo keeps the last 10 changes, newest first. The bar shows the newest for 20 seconds; the Undo button next to
   Export (and Ctrl+Z) reaches the rest after that. Changes that put back the whole log (Start new delivery,
   Clear all, Clear trailer) are "whole" ones: undoing one after the log has changed since would lose that work, so it is refused,
   and so is everything older than it (it belonged to the log as it was). */
const undoStack=[];
const undoSig=()=>logSig()+"|"+DEL_F.map(k=>$(k).value).join("|");
function showUndo(text,fn,whole){
  undoStack.push({text:text,fn:fn,whole:!!whole,sig:whole?undoSig():""});
  if(undoStack.length>10)undoStack.shift();
  undoBar();
}
function undoBar(){
  const bar=$("undoBar"),e=undoStack[undoStack.length-1];
  clearTimeout(undoTimer);syncUndo();
  if(!e){bar.hidden=true;return}
  $("undoTxt").textContent=e.text;
  const n=undoStack.length-1;$("undoN").textContent=n?" ("+n+" earlier)":"";
  bar.hidden=false;
  const fl=$("flash");if(fl)fl.hidden=true;
  const hide=()=>{if(bar.contains(document.activeElement)){undoTimer=setTimeout(hide,3000);return}bar.hidden=true};
  $("undoBtn").onclick=()=>undoNow();
  undoTimer=setTimeout(hide,20000);
}
function undoNow(){
  // Not while a saved delivery is being exported (its pallets stand in for the log for a moment).
  if(window.__histExporting)return;
  const e=undoStack.pop();if(!e){syncUndo();return}
  // Focus on the bar or the Undo button would be lost when they hide: it goes to Export (harmless, and no phone keyboard).
  const ae=document.activeElement,held=ae&&($("undoBar").contains(ae)||ae===$("undoMore"));
  const keep=()=>{const a=document.activeElement;if(held&&(!a||a===document.body||a.offsetParent===null))$("expBtn").focus({preventScroll:true})};
  if(e.whole&&e.sig!==undoSig()){
    const n=undoStack.length;undoStack.length=0;clearTimeout(undoTimer);$("undoBar").hidden=true;syncUndo();keep();
    $("msg").textContent="“"+e.text.replace(/\.$/,"")+"” can’t be undone now, because the log has changed since"+(n?", and nor can the "+n+" earlier change"+(n===1?"":"s"):"")+".";
    return;
  }
  e.fn();
  // Said in the status line, so it's clear this was undone (the bar then shows the next change that can be undone).
  const n=undoStack.length;
  $("msg").textContent="Undone: "+e.text.replace(/\.$/,"")+"."+(n?" "+n+" more can be undone.":"");
  if(n)undoBar();else{clearTimeout(undoTimer);$("undoBar").hidden=true;syncUndo()}
  keep();
}
/* Opening a saved delivery or a restored backup changes the whole log without an undo of its own: older undos would
   then act on the wrong delivery, so they are forgotten. */
function undoClear(){undoStack.length=0;clearTimeout(undoTimer);const b=$("undoBar");if(b)b.hidden=true;syncUndo()}
if($("undoMore"))$("undoMore").onclick=()=>undoNow();
function syncUndo(){const b=$("undoMore");if(!b)return;const e=undoStack[undoStack.length-1];b.hidden=!e;if(e){const n=undoStack.length-1;b.textContent="Undo";b.setAttribute("aria-label","Undo: "+e.text+(n?" ("+n+" earlier change"+(n===1?"":"s")+" can be undone after it)":""))}}
/* Keyboard shortcuts on a computer: 1 to 4 pick BB, FMCG, FPP or Mixed, F ticks FSDU and / goes to the search.
   Not while typing in a box or with a panel open. Each waits a moment: a handheld scanner typing into the page (its
   keys come under 50 ms apart) cancels it, so a scanned LPN can't change the type or FSDU by accident. */
let keyWait=null,keyLast=0;
document.addEventListener("keydown",e=>{
  if(!cfg.keys||!feat("palletLog")||e.ctrlKey||e.metaKey||e.altKey)return;
  const t=e.target;if(t&&(/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)||t.isContentEditable))return;
  const main=document.querySelector("main");if(main&&main.inert)return;
  if(!$("expMenu").hidden||document.querySelector(".dmgrow"))return; // not behind an open menu
  const now=performance.now(),fast=now-keyLast<50;keyLast=now;
  if(fast){clearTimeout(keyWait);keyWait=null;return}
  const k=e.key,ty={"1":"BB","2":"FMCG","3":"FPP","4":"Mixed"}[k];
  if(!ty&&k!=="f"&&k!=="F"&&(k!=="/"||cfg.simple))return;
  if(k==="/")e.preventDefault();
  clearTimeout(keyWait);keyWait=setTimeout(()=>{keyWait=null;
    if(ty){const b=document.querySelector('#tyb button[data-t="'+ty+'"]');if(b){$("type").value=ty;syncType();$("msg").textContent="Type: "+ty+" for the next pallet."}}
    else if(k==="/"){$("flt").focus()}
    else{$("fsdu").checked=!$("fsdu").checked;$("msg").textContent=$("fsdu").checked?"FSDU ticked for the next pallet.":"FSDU unticked."}
  },70);
});
document.addEventListener("keydown",e=>{
  // Ctrl+Z (Cmd+Z on a Mac) undoes the newest change, except while typing in a box, where it undoes the typing.
  if(e.key.toLowerCase()!=="z"||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||!feat("palletLog"))return;
  const t=e.target;if(t&&/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))return;
  // Not while Settings, the Guide or another box is open over the log: the change wouldn't be seen.
  const main=document.querySelector("main");if(main&&main.inert)return;
  if(!undoStack.length)return;e.preventDefault();undoNow();
});
/* Each library file's fingerprint (Subresource Integrity). The browser refuses a file that doesn't match, so a
   changed or tampered copy on a CDN can't run in the app. tests/sri.js checks these against the CDNs every week. */
const SRI={
  "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js":"sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz",
  "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js":"sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js":"sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk",
  "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js":"sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js":"sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3",
  "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js":"sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js":"sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI",
  "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js":"sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI",
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js":"sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F",
  "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js":"sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB"
};
function loadScript(src,test){
  return new Promise((res,rej)=>{
    if(test())return res();
    const el=document.createElement("script");
    const t=setTimeout(()=>rej(new Error("lib")),10000);
    el.crossOrigin="anonymous";if(SRI[src])el.integrity=SRI[src];
    el.src=src;
    el.onload=()=>{clearTimeout(t);test()?res():rej(new Error("lib"))};
    el.onerror=()=>{clearTimeout(t);rej(new Error("lib"))};
    document.head.appendChild(el);
  });
}

function ukDate(iso){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||""));if(!m)return String(iso||"");const f=cfg.dateFmt;return f==="iso"?iso:f==="us"?m[2]+"/"+m[3]+"/"+m[1]:m[3]+"/"+m[2]+"/"+m[1]}
function isoDate(t){t=String(t||"").trim();let m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(t);if(m)return t;m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);if(!m)return "";let a=+m[1],b=+m[2],us=cfg.dateFmt==="us";if(a>12)us=false;else if(b>12)us=true;const dd=us?b:a,mm=us?a:b;return m[3]+"-"+String(mm).padStart(2,"0")+"-"+String(dd).padStart(2,"0")}

function localToday(){const n=new Date();return n.getFullYear()+"-"+String(n.getMonth()+1).padStart(2,"0")+"-"+String(n.getDate()).padStart(2,"0")}

(function(){
  const el=$("date"),d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");
  Object.defineProperty(el,"value",{get(){return d.get.call(this)},set(v){d.set.call(this,v);showDate()},configurable:true});
  ["input","change"].forEach(ev=>el.addEventListener(ev,()=>{showDate();updateDel()}));
  el.addEventListener("click",()=>{try{el.showPicker&&el.showPicker()}catch(e){}});
  ["recv","expect"].forEach(id=>$(id).addEventListener("input",updateDel));
  ["trailer","sealIn","sealOut"].forEach(id=>$(id).addEventListener("input",()=>{save();updateDel();sealHint(true)}));
  ["trailer","sealIn","sealOut","notes"].forEach(id=>$(id).addEventListener("input",syncClear));
  syncClear();
  // Clear trailer, seals and notes: for the next trailer on the same day, keeping the date, name and expected count.
  $("delClear").onclick=()=>{
    shareDelOff();const ids=["trailer","sealIn","sealOut","notes"],was={};ids.forEach(k=>was[k]=$(k).value);
    if(!ids.some(k=>was[k].trim()))return;
    ids.forEach(k=>$(k).value="");save();updateDel();sealHint();syncClear();
    showUndo("Cleared the trailer, seals and notes",()=>{ids.forEach(k=>$(k).value=was[k]);save();updateDel();sealHint();syncClear()},true);
    $("trailer").focus();
  };
  ["sealIn","sealOut"].forEach(id=>$(id).addEventListener("change",()=>sealHint()));
  // Folding or opening it by hand is remembered: it opens that way next time, and after the first pallet.
  $("delSum").onclick=()=>{delCollapsed=!delCollapsed;try{localStorage.setItem("lpndelfold",delCollapsed?"folded":"open")}catch(e){}updateDel()};
  showDate();
})();

function markExported(){
  if(typeof unexpCheck==="function")setTimeout(unexpCheck,0); // the reminder goes once the delivery is exported
  if(window.__histExporting)return;
  exported={at:new Date().toISOString(),sig:logSig()};save();summary();
  $("nextBar").hidden=false;
}
$("undoLast").onclick=()=>{
  if(!rows.length)return;
  const r=rows.pop();save();render();$("flash").hidden=true;
  showUndo("Removed "+r.lpn,()=>{rows.push(r);save();render()});
  $("lpn").focus();
};
$("nextNo").onclick=()=>{$("nextBar").hidden=true};
