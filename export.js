/* ---- shared spreadsheet look, matching the printed paperwork: thin grey lines inside, a black outline and a black
   line under the headings, a light grey heading row, no zebra stripes (a heavier line every fifth row instead) ---- */
const XL_BLACK={argb:"FF000000"},XL_THIN={style:"thin",color:{argb:"FF9A9A9A"}},XL_MED={style:"medium",color:XL_BLACK};
const XL_HEAD="FFE9E9E9",XL_ZEBRA=null;
const xlFill=a=>({type:"pattern",pattern:"solid",fgColor:{argb:a}});
function xlBox(c1,c2,r1,r2,col,row){
  return {top:(row===r1||row===r1+1)?XL_MED:XL_THIN,bottom:(row===r2||row===r1)?XL_MED:XL_THIN,left:col===c1?XL_MED:XL_THIN,right:col===c2?XL_MED:XL_THIN};
}
/* Excel and Google Sheets don't grow a row whose height we set, so estimate how many
   lines wrapped text needs. Widths are Excel column units; 14pt Arial fits about 0.72
   characters per unit after the cell's padding. */
function xlLines(text,width,perUnit){
  const per=Math.max(4,Math.floor((width-2)*(perUnit||0.72)));let lines=0;
  String(text==null?"":text).split(/\n/).forEach(par=>{
    let len=0;lines++;
    par.split(/\s+/).filter(Boolean).forEach(w=>{
      if(len&&len+1+w.length>per){lines++;len=0}
      if(w.length>per){lines+=Math.ceil(w.length/per)-1;len=w.length%per||per}
      else len+=(len?1:0)+w.length;
    });
  });
  return Math.max(1,lines);
}
/* Width for an LPN column in 14pt Courier New: about 1.65 units a character, plus padding and indent. */
function xlLpnWidth(list,base){let m=0;list.forEach(s=>{m=Math.max(m,String(s||"").length)});return Math.min(40,Math.max(base,Math.ceil(m*1.65)+5))}
/* Lines an LPN needs in a Courier New column (about 0.6 characters a unit). */
const xlLpnLines=(v,w)=>xlLines(String(v||"").replace(/\s+/g,""),w,0.6);
function xlTitle(ws,off,lastCol,title,sub){
  if(siteName())title+=" – "+siteName();
  const t=ws.getRow(off+1),s=ws.getRow(off+2);
  t.height=38;s.height=22;ws.getRow(off+3).height=10;
  ws.mergeCells(off+1,1,off+1,lastCol);ws.mergeCells(off+2,1,off+2,lastCol);
  const a=t.getCell(1),b=s.getCell(1);
  // A long title (a site name added) gets a smaller font, so it isn't cut off at the edge of the page.
  a.value=title;a.font={name:"Arial",size:title.length>34?Math.max(13,Math.floor(22*34/title.length)):22,bold:true};a.alignment={vertical:"middle",horizontal:"left"};
  b.value=sub;b.font={name:"Arial",size:12,color:{argb:"FF404040"}};b.alignment={vertical:"middle",horizontal:"left"};
  return off+4;
}
/* Which version of the app made a file: the changelog version plus the build number (the cache
   number in sw.js), for example "LPN Pallet Log v3.30 (build 26)". The build is read once when the
   page loads, through the same network-first route as the app's own files, so it matches the code
   this page is running even if an update arrives later. Exports never wait more than 1.5 seconds for it. */
let appVer="",appVerTry="";
const appBuildP=(async()=>{
  try{const t=await Promise.race([fetch("sw.js",{cache:"no-cache"}).then(r=>r.text()),new Promise((_,rej)=>setTimeout(()=>rej(new Error("slow")),4000))]);const m=t.match(/lpn-log-v(\d+)/);if(m)return m[1]}catch(e){}
  try{if(window.caches){const ks=(await caches.keys()).map(k=>(k.match(/^lpn-log-v(\d+)$/)||[])[1]).filter(Boolean).map(Number);if(ks.length)return String(Math.min(...ks))}}catch(e){}
  return "";
})();
async function appVersion(){
  if(appVer)return appVer;
  const v=(typeof HELP!=="undefined"&&(HELP.log.match(/<h3>(v\d+\.\d+)/)||[])[1])||"";
  const b=await Promise.race([appBuildP,new Promise(r=>setTimeout(()=>r(""),1500))]);
  const out="LPN Pallet Log"+(v?" "+v:"")+(b?" (build "+b+")":"");
  if(b)appVer=out;
  appVerTry=out;
  return out;
}
/* A small grey line under the tables saying when and with which version the file was made. */
function xlMadeWith(ws,row,lastCol){
  const now=new Date(),t=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
  ws.mergeCells(row,1,row,lastCol);
  const c=ws.getRow(row).getCell(1);
  c.value="Made with "+(appVer||appVerTry||"LPN Pallet Log")+" on "+ukDate(localToday())+" at "+t+".";
  c.font={name:"Arial",size:10,italic:true,color:{argb:"FF595959"}};
  c.alignment={vertical:"middle",horizontal:"left"};
  ws.getRow(row).height=18;
}
function xlPrint(ws,hdrRow,landscape){
  ws.pageSetup={orientation:landscape?"landscape":"portrait",paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,horizontalCentered:true,printTitlesRow:hdrRow+":"+hdrRow,margins:{left:0.4,right:0.4,top:0.6,bottom:0.7,header:0.3,footer:0.3}};
  ws.headerFooter.oddFooter="&L&9"+(appVer||appVerTry||"LPN Pallet Log").replace(/&/g,"&&")+"&C&9Page &P of &N&R&9Printed &D";
  ws.views=[{state:"frozen",ySplit:hdrRow,showGridLines:false}];
}
function saveBlob(data,type,name){
  const blob=new Blob([data],{type:type});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download=name;a.style.display="none";
  document.body.appendChild(a);a.click();
  setTimeout(()=>{a.remove();URL.revokeObjectURL(url)},10000);
}
async function fallbackXls(d){
  const esc=v=>String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const who=($("recv").value||"").trim();
  const tc=typeCounts(),c=tc.c;
  const side=[["Pallet Type","Count","h"],["Brown box (BB)",c.BB],["FMCG",c.FMCG],["FPP",c.FPP],["Mixed",c.Mixed],["Total",tc.total,"b"],["FSDU (not in total)",tc.fsdu]].concat(tc.refused?[["Refused (not in total)",tc.refused]]:[]).concat([null,["Delivery Details","","h2"],["Date",ukDate(d),"l"],["Received by",who,"l"]]).concat(extras().map(e=>[e[0],e[1],"l"]));
  const n=Math.max(rows.length,side.length-1);
  let h='<html><head><meta charset="utf-8"><style>td,th{font-family:Arial;font-size:14pt;border:1px solid #9a9a9a;padding:4px;text-align:left}th{font-size:16pt;background:#e9e9e9}td.c{text-align:center}td.m{font-family:\'Courier New\'}td.t{mso-number-format:"\\@"}</style></head><body><h2 style="font-family:Arial">Goods-in pallet log'+(siteName()?" – "+esc(siteName()):"")+'</h2><table>';
  for(let i=-1;i<n;i++){
    const head=i<0,t=head?"th":"td";
    const l=head?["#","LPN","Pallet Type","FSDU"]:rows[i]?[i+1,rows[i].lpn,rows[i].type,rows[i].fsdu?"Yes":""]:null;
    const r=side[i+1]||null;
    h+="<tr>";
    h+=l?l.map((v,k)=>"<"+t+(head?"":k===1?' class="m" style="mso-number-format:\'\\@\'"':k>=2?' class="c t"':k===0?' class="c"':"")+">"+esc(v)+"</"+t+">").join(""):"<td></td><td></td><td></td><td></td>";
    h+='<td style="border:none"></td>';
    if(r){
      const tt=(r[2]==="h"||r[2]==="b")?"th":"td";
      if(r[2]==="h2")h+="<th colspan=2>"+esc(r[0])+"</th>";
      else if(r[2]==="l")h+="<th>"+esc(r[0])+"</th><td class=\"t\">"+esc(r[1])+"</td>";
      else h+="<"+tt+">"+esc(r[0])+"</"+tt+"><"+tt+">"+esc(r[1])+"</"+tt+">";
    }else h+="<td></td><td></td>";
    h+="</tr>";
  }
  await appVersion();
  const nw=new Date(),hm=String(nw.getHours()).padStart(2,"0")+":"+String(nw.getMinutes()).padStart(2,"0");
  h+="</table><p style=\"font-family:Arial;font-size:10pt;color:#595959;font-style:italic\">Made with "+esc(appVer||appVerTry)+" on "+esc(ukDate(localToday()))+" at "+hm+".</p></body></html>";
  await deliver(h,"LPN-log-"+d+fileTag()+".xls","application/vnd.ms-excel");
}
function pdfLogSheet(doc,sh,multi){
  const g=trimGrid(sh.grid);
  if(!g.length)return;
  const wide=g[0].length>4;
  doc.addPage("a4",wide?"landscape":"portrait");
  doc.setFont("helvetica","bold");doc.setFontSize(14);doc.setTextColor(0);
  doc.text("Log copy"+(multi?": "+sh.name:""),10,14);
  doc.autoTable(Object.assign({},PDF_BASE,{
    startY:20,margin:{left:10,right:10,top:20,bottom:12},
    styles:Object.assign({},PDF_BASE.styles,{fontSize:wide?9:11,cellPadding:1.8}),
    head:[g[0].map(String)],body:g.slice(1).map(r=>r.map(String)),
    didParseCell:d=>{if(String(d.cell.text.join("")).trim()===""){d.cell.styles.lineWidth=0;d.cell.styles.fillColor=[255,255,255]}}
  }));
}
async function loadPdfLib(){
  const ok=()=>window.PDFLib;
  try{await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",ok)}
  catch(e){await loadScript("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",ok)}
}
async function loadJsPdf(){
  const ok=()=>window.jspdf&&window.jspdf.jsPDF&&window.jspdf.jsPDF.API&&window.jspdf.jsPDF.API.autoTable;
  try{
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",()=>window.jspdf);
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",ok);
  }catch(e){
    await loadScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js",()=>window.jspdf);
    await loadScript("https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js",ok);
  }
}
const PDF_HEAD=[230,233,237],PDF_BASE={theme:"grid",styles:{font:"helvetica",fontSize:11,cellPadding:2.2,textColor:0,lineColor:0,lineWidth:0.25,valign:"middle"},headStyles:{fillColor:PDF_HEAD,textColor:0,fontStyle:"bold",lineColor:0,lineWidth:0.25},alternateRowStyles:{fillColor:[242,242,242]}};
/* ---- the printed paperwork (log, Manifest check, tally sheet): black and white only, ruled lines, the answer first ----
   Margins 14 mm. Grey is only used where a photocopy still shows it: 70 for small text, 150 for thin rules, 228 for shaded rows. */
const PDF_L=14,PDF_R=196,PDF_SHADE=[228,228,228];
function pdfRule(doc,x1,y,x2,w,grey){doc.setDrawColor(grey?150:0);doc.setLineWidth(w);doc.line(x1,y,x2,y);doc.setDrawColor(0)}
/* An LPN in Courier with the DC prefix and the last three digits in bold (the parts people read out), drawn as one
   piece of text first so it can still be searched and copied whole. y is the middle of the line. */
function pdfLpn(doc,v,x,y,size,maxW){
  const s=String(v==null?"":v).trim();doc.setTextColor(0);
  if(maxW){doc.setFont("courier","normal");doc.setFontSize(size);while(size>6&&doc.getTextWidth(s)>maxW){size-=0.5;doc.setFontSize(size)}}
  if(isNoLpn(s)){doc.setFont("helvetica","italic");doc.setFontSize(size-0.5);doc.text(s,x,y,{baseline:"middle"});return}
  doc.setFont("courier","normal");doc.setFontSize(size);doc.text(s,x,y,{baseline:"middle"});
  const m=/^([A-Za-z]+)(\d{4,})$/.exec(s);if(!m)return;
  doc.setFont("courier","bold");const cw=doc.getTextWidth("0");
  doc.text(m[1],x,y,{baseline:"middle"});doc.text(m[2].slice(-3),x+cw*(s.length-3),y,{baseline:"middle"});
}
function pdfTitle(doc,x,y,title,sub,room){
  if(siteName())title+=" – "+siteName();
  // A long title (a site name added) gets a smaller font, so it fits between the margins.
  doc.setFont("helvetica","bold");let fs=22;doc.setFontSize(fs);
  room=room||doc.internal.pageSize.getWidth()-x-10;
  while(fs>11&&doc.getTextWidth(title)>room){fs--;doc.setFontSize(fs)}
  doc.setTextColor(0);doc.text(title,x,y+7.5);
  doc.setFont("helvetica","normal");doc.setFontSize(9);doc.setTextColor(60);doc.text(sub,x,y+13.5);doc.setTextColor(0);
  return y+17;
}
/* First-page heading: a heavy rule, the title on the left and the logo (if any) on the right. */
async function pdfHead(doc,title,sub){
  pdfRule(doc,PDF_L,12,PDF_R,1.2);
  let lw=0,lh=0;
  try{const g=await exportLogo();if(g){const f=fitLogo(g.r,42,16);doc.addImage(g.data,"JPEG",PDF_R-f.w,15.5,f.w,f.h);lw=f.w;lh=f.h}}catch(e){}
  const y=pdfTitle(doc,PDF_L,14,title,sub,PDF_R-PDF_L-(lw?lw+6:0));
  return Math.max(y,15.5+lh+3);
}
/* Later pages: a lighter rule and one line saying which delivery this is. */
function pdfRunning(doc,text){
  pdfRule(doc,PDF_L,12,PDF_R,0.6);
  doc.setFont("helvetica","bold");doc.setFontSize(9);doc.setTextColor(0);
  while(text.length>12&&doc.getTextWidth(text)>PDF_R-PDF_L-22)text=text.slice(0,-2)+"…";doc.text(text,PDF_L,16.5);const tw=doc.getTextWidth(text);
  doc.setFont("helvetica","normal");doc.setTextColor(70);doc.text("continued",PDF_L+tw+2,16.5);doc.setTextColor(0);
  return 22;
}
/* The delivery facts as a ruled strip, four to a row: a small grey label over the value. */
function pdfFacts(doc,y,items){
  const cols=4,cw=(PDF_R-PDF_L)/cols,rh=11.5;
  pdfRule(doc,PDF_L,y,PDF_R,0.5);
  // An item with a span of 2 takes two places (moved to the start of the next row if it won't fit).
  const pos=[];let k=0;items.forEach(it=>{const sp=it[3]||1;if(k%cols+sp>cols)k+=cols-k%cols;pos.push([k,sp]);k+=sp});
  const n2=Math.max(1,Math.ceil(k/cols));
  items.forEach((it,i)=>{
    const c=pos[i][0]%cols,r=Math.floor(pos[i][0]/cols),x=PDF_L+c*cw+(c?3:0),yy=y+r*rh,span=pos[i][1];
    doc.setFont("helvetica","normal");doc.setFontSize(7.5);doc.setTextColor(70);doc.text(it[0],x,yy+4.3);
    doc.setTextColor(0);doc.setFont(it[2]?"courier":"helvetica","bold");doc.setFontSize(10.5);
    let v=String(it[1]==null?"":it[1]);const room=cw*span-(c?5:3);
    while(v.length>2&&doc.getTextWidth(v)>room)v=v.slice(0,-2)+"…";
    doc.text(v,x,yy+9.4);
    if(c){doc.setDrawColor(150);doc.setLineWidth(0.2);doc.line(PDF_L+c*cw,yy+1.5,PDF_L+c*cw,yy+rh-1.5);doc.setDrawColor(0)}
  });
  for(let r=1;r<n2;r++)pdfRule(doc,PDF_L,y+r*rh,PDF_R,0.2,true);
  pdfRule(doc,PDF_L,y+n2*rh,PDF_R,0.5);
  return y+n2*rh;
}
/* A small heading with a rule under it, and label/number lines below (numbers on the right). */
function pdfCountList(doc,x,y,w,head,items){
  doc.setFont("helvetica","bold");doc.setFontSize(8.5);doc.text(head,x,y+3);pdfRule(doc,x,y+4.6,x+w,0.5);
  let yy=y+4.6;
  items.forEach((it,i)=>{
    const tot=it[2]==="total";
    if(tot)pdfRule(doc,x,yy,x+w,0.4);
    doc.setFont("helvetica",tot?"bold":"normal");doc.setFontSize(9.5);doc.setTextColor(0);
    doc.text(String(it[0]),x,yy+4.4);doc.text(String(it[1]),x+w,yy+4.4,{align:"right"});
    yy+=6.2;if(!tot&&i<items.length-1&&items[i+1][2]!=="total")pdfRule(doc,x,yy,x+w,0.2,true);
  });
  return yy;
}
/* Sign-off lines: a label on a line to write over, two to a row. */
function pdfSignOff(doc,y,labels,head){
  pdfRule(doc,PDF_L,y,PDF_R,0.6);
  doc.setFont("helvetica","bold");doc.setFontSize(10);doc.setTextColor(0);doc.text(head||"Signed off",PDF_L,y+5.5);
  const cw=(PDF_R-PDF_L-8)/2;let yy=y+7;
  labels.forEach((l,i)=>{
    const x=PDF_L+(i%2)*(cw+8);if(i%2===0&&i)yy+=12;
    doc.setFont("helvetica","normal");doc.setFontSize(7.5);doc.setTextColor(70);doc.text(l,x,yy+10);doc.setTextColor(0);
    pdfRule(doc,x,yy+11.2,x+cw,0.3);
  });
  return yy+14;
}
/* Empty ruled lines for comments written by hand. */
function pdfLines(doc,y,head,n){
  doc.setFont("helvetica","bold");doc.setFontSize(10);doc.setTextColor(0);doc.text(head,PDF_L,y+4);
  for(let i=1;i<=n;i++)pdfRule(doc,PDF_L,y+4+i*7.5,PDF_R,0.2,true);
  return y+6+n*7.5;
}
/* "Notes" and wrapped text beside it, a line at a time so long notes carry on over the page. */
function pdfNotes(doc,y,text,running,label){
  doc.setFont("helvetica","normal");doc.setFontSize(9.5);const nl=doc.splitTextToSize(String(text),PDF_R-PDF_L-18);
  y=pdfRoom(doc,y,8,running);doc.setFont("helvetica","bold");doc.setTextColor(0);doc.text(label||"Notes",PDF_L,y+3.5);
  doc.setFont("helvetica","normal");nl.forEach(l=>{y=pdfRoom(doc,y,5,running);doc.setFont("helvetica","normal");doc.setFontSize(9.5);doc.setTextColor(0);doc.text(l,PDF_L+16,y+3.5);y+=4.3});
  return y+4;
}
/* Ruled tables: no boxes, a black rule under the heading, thin grey rules between lines and a black one every fifth
   line, so a finger can count down the page. LPN columns are drawn by pdfLpn. */
function pdfRuled(lpnCol,shade,from){
  return {
    theme:"plain",
    styles:{font:"helvetica",fontSize:9.5,textColor:0,cellPadding:{top:1.9,bottom:1.9,left:1.5,right:1.5},valign:"middle",lineWidth:0,overflow:"linebreak"},
    headStyles:{fontStyle:"bold",fontSize:8.5,textColor:0,fillColor:false,valign:"bottom"},
    didParseCell:d=>{
      if(d.section==="body"&&shade&&shade(d.row.index))d.cell.styles.fillColor=PDF_SHADE;
      // Ordinary LPNs are drawn by pdfLpn; anything longer than 16 characters keeps the plain text, which wraps.
      if(d.section==="body"&&d.column.index===lpnCol){const v=String(d.cell.raw&&d.cell.raw.content!=null?d.cell.raw.content:d.cell.raw);if(v.trim().length<=16){d.cell.lpn=v;d.cell.text=[""]}else d.cell.styles.font="courier"}
    },
    didDrawCell:d=>{
      const doc=d.doc,c=d.cell;
      if(d.section==="head"){pdfRule(doc,c.x,c.y+c.height,c.x+c.width,0.6);return}
      if(d.section!=="body")return;
      if(d.column.index===lpnCol&&c.lpn!=null)pdfLpn(doc,c.lpn,c.x+1.5,c.y+c.height/2,10,c.width-3);
      const fifth=(d.row.index+1+(from||0))%5===0;pdfRule(doc,c.x,c.y+c.height,c.x+c.width,fifth?0.6:0.2,!fifth);
    }
  };
}
function pdfFooter(doc,extra,noDate,noApp){ // noDate, noApp: the blank tally sheet, printed now, filled in later and naming no app
  const n=doc.getNumberOfPages(),tot=n+(extra||0);
  const now=new Date(),pd=String(now.getDate()).padStart(2,"0")+"/"+String(now.getMonth()+1).padStart(2,"0")+"/"+now.getFullYear();
  // Each page's own size: a log copy can add landscape pages after portrait ones.
  for(let i=1;i<=n;i++){doc.setPage(i);const pw=doc.internal.pageSize.getWidth(),ph=doc.internal.pageSize.getHeight();pdfRule(doc,PDF_L,ph-12,pw-PDF_L,0.2,true);doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(70);
    if(!noApp)doc.text(appVer||appVerTry||"LPN Pallet Log",PDF_L,ph-7.5);doc.text("Page "+i+" of "+tot,pw/2,ph-7.5,{align:"center"});if(!noDate)doc.text("Printed "+pd,pw-PDF_L,ph-7.5,{align:"right"});}
  doc.setTextColor(0);
}

/* The logo for exports: a JPEG on white, at most 600px, keeping its shape. Keeps files small. */
let logoX=null,logoXsrc="";
async function exportLogo(){
  if(!logo)return null;
  if(logoX&&logoXsrc===logo)return logoX;
  const im=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=logo});
  const sc=Math.min(1,600/Math.max(im.width,im.height));
  const c=document.createElement("canvas");c.width=Math.max(1,Math.round(im.width*sc));c.height=Math.max(1,Math.round(im.height*sc));
  const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);
  logoX={data:c.toDataURL("image/jpeg",0.9),r:c.height/c.width};logoXsrc=logo;
  return logoX;
}
/* Fit the logo inside maxW x maxH without stretching it. */
function fitLogo(r,maxW,maxH){let w=maxW,h=w*r;if(h>maxH){h=maxH;w=h/r}return {w:w,h:h}}
async function xlLogo(wb,ws,maxWpx){
  const L=await exportLogo();if(!L)return 0;
  const f=fitLogo(L.r,maxWpx,110);
  const id=wb.addImage({base64:L.data,extension:"jpeg"});
  for(let k=1;k<=4;k++)ws.getRow(k).height=f.h*0.75/4;
  ws.addImage(id,{tl:{col:0,row:0},ext:{width:Math.round(f.w),height:Math.round(f.h)},editAs:"oneCell"});
  return 5;
}
const pdfCell=(t,o)=>({content:String(t),styles:Object.assign({},o||{})});
/* Room left above the footer on the current page; if a block won't fit, it starts a new page with the running heading. */
function pdfRoom(doc,y,need,running){
  const ph=doc.internal.pageSize.getHeight();
  if(y+need<=ph-16)return y;
  doc.addPage();return pdfRunning(doc,running);
}
async function buildLogPdf(d){
  await loadJsPdf();await appVersion();
  const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:"portrait"});
  doc.setProperties({title:"LPN log "+d,subject:"LPN log",keywords:"LPNLOG2:"+encodeURIComponent(JSON.stringify({app:appVer||appVerTry,d:d,r:($("recv").value||"").trim(),n:($("notes").value||"").trim(),e:$("expect").value||"",t:($("trailer").value||"").trim(),si:($("sealIn").value||"").trim(),so:($("sealOut").value||"").trim(),rows:rows.map(r=>{const a=[r.lpn,r.type,r.fsdu?1:0];if(r.dmg||r.desc||r.ref)a.push(r.dmg||"");if(r.desc||r.ref)a.push(r.desc||"");if(r.ref)a.push(1);return a})}))});
  const who=($("recv").value||"").trim(),tr=($("trailer").value||"").trim(),si=($("sealIn").value||"").trim(),so=($("sealOut").value||"").trim(),notes=($("notes").value||"").trim();
  const exp=parseInt($("expect").value,10),tc=typeCounts(),c=tc.c,W=PDF_R-PDF_L;
  const running="Goods-in pallet log · "+ukDate(d)+(tr?" · Trailer "+tr:"");
  let y=await pdfHead(doc,"Goods-in pallet log","LPN log for one delivery · "+ukDate(d));
  const facts=[["Date",ukDate(d)],["Received by",who||"–"]];
  if(tr)facts.push(["Trailer",tr,1]);if(si)facts.push(["Seal in",si,1]);if(so)facts.push(["Seal out",so,1]);
  if(exp>=0)facts.push(["Expected",exp+" pallet"+(exp===1?"":"s")]);
  const bd=(extras().find(e=>e[0]==="By DC")||[])[1];if(bd)facts.push(["By DC",bd,0,2]);
  y=pdfFacts(doc,y+2,facts)+6;
  // The answer first: the total, the count by type, and what isn't counted.
  doc.setFont("helvetica","bold");doc.setFontSize(44);doc.setTextColor(0);doc.text(String(tc.total),PDF_L,y+14);
  doc.setFontSize(10);doc.text("pallet"+(tc.total===1?"":"s")+" in total",PDF_L,y+20.5);
  doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.setTextColor(70);
  const small=[];if(exp>=0)small.push(tc.total+" of "+exp+" expected.");if(tc.refused)small.push("Refused pallets not counted.");
  small.forEach((t,i)=>doc.text(t,PDF_L,y+25.5+i*4));doc.setTextColor(0);
  const nDmg=rows.filter(r=>r.dmg&&!r.ref).length,nNo=rows.filter(r=>isNoLpn(r.lpn)&&!r.ref).length;
  const y1=pdfCountList(doc,PDF_L+56,y,58,"By pallet type",[["Brown box (BB)",c.BB],["FMCG",c.FMCG],["FPP",c.FPP],["Mixed",c.Mixed],["Total",tc.total,"total"]]);
  let y2=pdfCountList(doc,PDF_L+124,y,58,"Of these",[["FSDU",tc.fsdu],["Damaged",nDmg],["No LPN",nNo]]);
  y2=pdfCountList(doc,PDF_L+124,y2+3,58,"Not in the total",[["Refused",tc.refused||0]]);
  y=Math.max(y+34,y1,y2)+6;
  // Check before signing: every damaged, refused or no-LPN pallet, by its line number.
  const chk=[];rows.forEach((r,i)=>{
    if(r.ref)chk.push([i+1,r.lpn,"Refused","Sent back with the driver. Not in the total."+(r.dmg?" "+r.dmg+".":"")+(r.desc?" "+r.desc+".":"")]);
    else if(r.dmg)chk.push([i+1,r.lpn,"Damaged",r.dmg+(r.desc?" · "+r.desc:"")]);
    else if(isNoLpn(r.lpn))chk.push([i+1,r.lpn,"No LPN",r.type+(r.desc?" · "+r.desc:"")]);
  });
  if(chk.length){
    const show=chk.slice(0,8),top=y;
    doc.setFont("helvetica","bold");doc.setFontSize(10.5);doc.text("Check before signing",PDF_L+3,y+6);
    doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(70);doc.text(chk.length+" pallet"+(chk.length===1?"":"s"),PDF_R-3,y+6,{align:"right"});doc.setTextColor(0);
    y+=8;
    show.forEach((k,i)=>{
      doc.setFontSize(9);const lines=doc.splitTextToSize(String(k[3]),W-110);const h=Math.max(7,lines.length*4+3);
      if(i)pdfRule(doc,PDF_L+3,y,PDF_R-3,0.2,true);
      doc.setFont("courier","normal");doc.setFontSize(8.5);doc.setTextColor(70);doc.text("No. "+k[0],PDF_L+3,y+h/2,{baseline:"middle"});doc.setTextColor(0);
      pdfLpn(doc,k[1],PDF_L+22,y+h/2,9.5,44);
      doc.setFont("helvetica","bold");doc.setFontSize(9.5);doc.text(k[2],PDF_L+68,y+h/2,{baseline:"middle"});
      doc.setFont("helvetica","normal");doc.setFontSize(9);doc.text(lines,PDF_L+90,y+h/2-(lines.length-1)*2,{baseline:"middle"});
      y+=h;
    });
    if(chk.length>show.length){doc.setFont("helvetica","italic");doc.setFontSize(8.5);doc.text("and "+(chk.length-show.length)+" more, marked in the log below.",PDF_L+3,y+4);y+=6}
    doc.setDrawColor(0);doc.setLineWidth(0.5);doc.rect(PDF_L,top,W,y-top+1.5);y+=6;
  }
  if(notes)y=pdfNotes(doc,y,notes,running);
  // The log itself.
  const note=r=>r.ref?"REFUSED – sent back. Not in total."+(r.desc?" "+r.desc:""):r.dmg?"DAMAGED – "+r.dmg+(r.desc?" · "+r.desc:""):(r.desc||"");
  y=pdfRoom(doc,y+2,30,running);
  const pageOf=()=>doc.internal.getCurrentPageInfo?doc.internal.getCurrentPageInfo().pageNumber:1,p0=pageOf();
  doc.autoTable(Object.assign(pdfRuled(1,i=>rows[i]&&rows[i].ref),{
    startY:y,margin:{left:PDF_L,right:210-PDF_R,top:24,bottom:16},
    head:[["No.","LPN","Type","FSDU","Notes"]],
    body:rows.map((r,i)=>[String(i+1),r.lpn,r.type,r.fsdu?"FSDU":"",note(r)]),
    columnStyles:{0:{cellWidth:12,halign:"right",textColor:70,font:"courier",fontSize:8.5},1:{cellWidth:44},2:{cellWidth:20,fontStyle:"bold",fontSize:8.5},3:{cellWidth:15,fontStyle:"bold",fontSize:8},4:{fontSize:9}},
    didParseCell:(()=>{const base=pdfRuled(1,i=>rows[i]&&rows[i].ref).didParseCell;return dd=>{base(dd);if(dd.section==="body"&&dd.column.index===4&&/^(REFUSED|DAMAGED)/.test(String(dd.cell.raw)))dd.cell.styles.fontStyle="bold"}})(),
    didDrawPage:()=>{if(pageOf()>p0)pdfRunning(doc,running)}
  }));
  y=(doc.lastAutoTable&&doc.lastAutoTable.finalY)||y;
  y=pdfRoom(doc,y+1,9,running)-1;
  doc.setFont("helvetica","bold");doc.setFontSize(9.5);doc.setTextColor(0);
  doc.text("End of log · "+rows.length+" line"+(rows.length===1?"":"s"),PDF_L,y+6);
  doc.text(tc.total+" in total · "+tc.fsdu+" FSDU"+(tc.refused?" · "+tc.refused+" refused":""),PDF_R,y+6,{align:"right"});
  y=pdfRoom(doc,y+12,74,running);
  y=pdfLines(doc,y,"Comments",3)+6;
  y=pdfSignOff(doc,y,["Checked by (print)","Signature","Driver"])+4;
  doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(70);
  doc.text("This PDF carries the log inside it. Open it in LPN Pallet Log (Saved deliveries › Import an exported log) to bring the delivery back.",PDF_L,y+2,{maxWidth:W});
  doc.setTextColor(0);
  pdfFooter(doc);
  return doc.output("arraybuffer");
}
/* A blank tally sheet to fill in by hand (Export menu): the delivery details with space to write, then numbered
   rows with a box for each pallet type, FSDU and a note, and a totals row. One A4 page; print more as needed. */
async function buildTallyPdf(){
  // Two pages, to print double-sided: the front has the delivery details and the first rows, the back carries on
  // with the next numbers and ends with the totals for both sides. Rows are counted from where each table starts;
  // if a font or a tall logo still pushes a table onto another page, the sheet is made again with fewer rows.
  let a=0,b=0;
  for(let tries=0;tries<12;tries++){
    const r=await tallyPdf(a,b);
    if(r.ok)return r.buf;
    if(r.page===1)a=Math.max(10,r.rows-1);else{a=r.rows1;b=Math.max(10,r.rows-1)}
  }
  return (await tallyPdf(10,10)).buf;
}
async function tallyPdf(want1,want2){
  await loadJsPdf();await appVersion();
  const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:"portrait"});
  doc.setProperties({title:"Blank tally sheet",subject:"Goods-in tally sheet"});
  const L=PDF_L,y0=await pdfHead(doc,"Goods-in tally sheet","Write down each pallet as it comes off the trailer.");
  // Write-in boxes: the label small in the top corner, the rest of the box to write in.
  const box={theme:"grid",styles:{font:"helvetica",fontSize:7.5,textColor:70,lineColor:0,lineWidth:0.3,valign:"top",minCellHeight:12,cellPadding:{top:1.4,left:1.8,right:1.8,bottom:1}}};
  doc.autoTable(Object.assign({},box,{
    startY:y0+1,margin:{left:L,right:210-PDF_R,top:12,bottom:16},
    body:[["Date","Received by","Trailer number","Expected pallets"],["Seal in","Seal out",{content:"Supplier or DC",colSpan:2}]],
    columnStyles:{0:{cellWidth:45.5},1:{cellWidth:45.5},2:{cellWidth:45.5},3:{cellWidth:45.5}}
  }));
  // Totals for this side: one box per type to write the number in.
  let ty=doc.lastAutoTable.finalY+5;
  doc.setFont("helvetica","bold");doc.setFontSize(10);doc.setTextColor(0);doc.text("Totals for this side",L,ty+3.5);ty+=5.5;
  const tw=(PDF_R-L)/5;["BB","FMCG","FPP","Mixed","FSDU"].forEach((t,i)=>{
    const x=L+i*tw;doc.setDrawColor(0);doc.setLineWidth(0.3);doc.rect(x,ty,tw,10);
    doc.setFont("helvetica","bold");doc.setFontSize(8.5);doc.text(t,x+2,ty+6);doc.rect(x+tw-15,ty+2,12.5,6);
  });
  ty+=10;
  // Row heights: 10 pt text with 1.5 mm padding top and bottom is under 7.4 mm, so every row is 7.4 mm; the
  // one-line header is about 8 mm.
  const ph=doc.internal.pageSize.getHeight(),rowH=7.4,headH=8.2;
  const rowsFrom=(from,n)=>Array.from({length:n},(x,i)=>[String(from+i),"","","","","","",""]);
  // A tick box in each type column, and twelve short lines in groups of three to write the LPN on.
  const tick=d=>{
    if(d.section!=="body"||typeof d.row.raw[0]!=="string")return;
    const c=d.cell,g=d.doc;g.setDrawColor(0);
    if(d.column.index>=2&&d.column.index<=6){const s=3.6;g.setLineWidth(0.35);g.rect(c.x+(c.width-s)/2,c.y+(c.height-s)/2,s,s)}
    if(d.column.index===1){g.setDrawColor(150);g.setLineWidth(0.2);for(let i=0;i<12;i++){const x=c.x+2+i*3.7+Math.floor(i/3)*2.4;g.line(x,c.y+c.height-1.7,x+2.7,c.y+c.height-1.7)}g.setDrawColor(0)}
  };
  const table=(startY,body,from)=>{const ruled=pdfRuled(-1,null,from);return doc.autoTable(Object.assign({},ruled,{
    startY:startY,margin:{left:L,right:210-PDF_R,top:12,bottom:16},
    head:[["#","LPN","BB","FMCG","FPP","Mixed","FSDU","Notes (damage, refused)"]],
    body:body,
    styles:Object.assign({},ruled.styles,{minCellHeight:rowH,fontSize:10,cellPadding:{top:1.5,bottom:1.5,left:1.5,right:1.5}}),
    headStyles:Object.assign({},ruled.headStyles,{fontSize:8.5,halign:"center"}),
    columnStyles:{0:{cellWidth:9,halign:"right",textColor:70,font:"courier",fontSize:9},1:{cellWidth:56,halign:"left"},2:{cellWidth:13},3:{cellWidth:13},4:{cellWidth:13},5:{cellWidth:13},6:{cellWidth:13},7:{halign:"left"}},
    didDrawCell:d=>{ruled.didDrawCell(d);tick(d)}
  }))};
  // Front: rows 1 to n1, then "Continued on the back." (room is kept for that line).
  const top1=ty+5;
  const n1=want1||Math.max(10,Math.floor((ph-16-top1-headH-6)/rowH));
  table(top1,rowsFrom(1,n1));
  if(doc.getNumberOfPages()>1)return {ok:false,page:1,rows:n1};
  doc.setFont("helvetica","italic");doc.setFontSize(9);doc.setTextColor(70);
  doc.text("Continued on the back.",PDF_R,doc.lastAutoTable.finalY+4.5,{align:"right"});doc.setTextColor(0);
  // Back: the next numbers, then the totals for both sides.
  doc.addPage();
  pdfRule(doc,L,12,PDF_R,0.6);
  doc.setFont("helvetica","bold");doc.setFontSize(11);doc.setTextColor(0);doc.text("Goods-in tally sheet (continued)",L,17.5);
  doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.setTextColor(70);doc.text("Carry on from the front. The totals are for both sides.",L,22);doc.setTextColor(0);
  const top2=26;
  const n2=want2||Math.max(10,Math.floor((ph-16-top2-headH-rowH-26)/rowH));
  const body=rowsFrom(n1+1,n2);
  body.push([{content:"Totals (both sides)",colSpan:2,styles:{font:"helvetica",fontStyle:"bold",fontSize:9.5,textColor:0,halign:"right",fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}},{content:"",styles:{fillColor:PDF_SHADE}}]);
  table(top2,body,n1);
  if(doc.getNumberOfPages()>2)return {ok:false,page:2,rows:n2,rows1:n1};
  const sy=doc.lastAutoTable.finalY+5;
  doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(70);doc.text("Total = BB + FMCG + FPP + Mixed. Leave refused pallets out of it.",L,sy);doc.setTextColor(0);
  const cw=(PDF_R-L-8)/2;["Checked by","Signature"].forEach((l,i)=>{const x=L+i*(cw+8);doc.setFontSize(7.5);doc.setTextColor(70);doc.text(l,x,sy+13);doc.setTextColor(0);pdfRule(doc,x,sy+14.2,x+cw,0.3)});
  pdfFooter(doc,0,true,true);
  return {ok:true,buf:doc.output("arraybuffer"),pages:doc.getNumberOfPages(),rows1:n1,rows2:n2};
}
async function buildCmpPdf(res,cnt,manCount,d,logCopy,notes,nmDcs,byDc,dups){
  await loadJsPdf();await appVersion();
  const doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",orientation:"portrait"});
  const W=PDF_R-PDF_L,running="Manifest check · "+ukDate(d);
  const kd=x=>x.found?"found":x.man&&x.log?"ok":x.man?"missing":x.nm?"noman":"book";
  let y=await pdfHead(doc,"Manifest check","The manifest against what came off the trailer · "+ukDate(d));
  const onLog=res.filter(x=>x.log||x.found).length;
  const facts=[["Date",ukDate(d)],["On the manifest",manCount+" LPN"+(manCount===1?"":"s")],["On the log",onLog+" LPN"+(onLog===1?"":"s")]];
  if(nmDcs&&nmDcs.length)facts.push(["No manifest from",nmDcs.map(g=>g.dc).join(", ")]);
  y=pdfFacts(doc,y+2,facts)+6;
  // The answer first: how many are missing, then the whole reckoning.
  doc.setFont("helvetica","bold");doc.setFontSize(44);doc.setTextColor(0);doc.text(String(cnt.missing),PDF_L,y+14);
  doc.setFontSize(10.5);
  doc.text(doc.splitTextToSize(cnt.missing?(cnt.missing===1?"pallet on the manifest didn’t come off the trailer.":"pallets on the manifest didn’t come off the trailer."):"Everything on the manifest came off the trailer.",56),PDF_L,y+21);
  const st=[["On the manifest",manCount,""],["Matched",cnt.ok,cnt.found?cnt.found+" found by hand":""],["Missing",cnt.missing,"not on the log"],["On the log only",cnt.book,"not on the manifest"]];
  if(cnt.noman)st.push(["No manifest",cnt.noman,"can’t be checked"]);
  if(cnt.noLpn)st.push(["No LPN pallets",cnt.noLpn,""]);
  const sx=PDF_L+70,sw=PDF_R-sx;let yy=y;pdfRule(doc,sx,yy,PDF_R,0.6);
  st.forEach((r,i)=>{
    const big=r[0]==="Missing";doc.setFont("helvetica",big?"bold":"normal");doc.setFontSize(10);doc.text(r[0],sx,yy+5);
    doc.setFont("helvetica",big?"bold":"normal");doc.text(String(r[1]),sx+62,yy+5,{align:"right"});
    doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.setTextColor(70);doc.text(r[2],sx+66,yy+5);doc.setTextColor(0);
    yy+=7.2;pdfRule(doc,sx,yy,PDF_R,i===1?0.6:0.2,i!==1);
  });
  y=Math.max(yy,y+34)+7;
  const sec=(t,right)=>{y=pdfRoom(doc,y,22,running);doc.setFont("helvetica","bold");doc.setFontSize(11);doc.setTextColor(0);doc.text(t,PDF_L,y+4);if(right){doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(70);doc.text(right,PDF_R,y+4,{align:"right"});doc.setTextColor(0)}y+=6};
  const pageOf=()=>doc.internal.getCurrentPageInfo?doc.internal.getCurrentPageInfo().pageNumber:1;
  const tbl=(head,body,cols,extra,lc)=>{const p0=pageOf();doc.autoTable(Object.assign(pdfRuled(lc==null?0:lc),{startY:y,margin:{left:PDF_L,right:210-PDF_R,top:24,bottom:16},head:[head],body:body,columnStyles:cols,didDrawPage:()=>{if(pageOf()>p0)pdfRunning(doc,running)}},extra||{}));y=doc.lastAutoTable.finalY+7};
  const box=(doc2,x,yc,label)=>{doc2.setDrawColor(0);doc2.setLineWidth(0.35);doc2.rect(x,yc-1.8,3.6,3.6);doc2.setFont("helvetica","normal");doc2.setFontSize(9);doc2.text(label,x+5.5,yc,{baseline:"middle"})};
  const miss=res.filter(x=>kd(x)==="missing"),only=res.filter(x=>kd(x)==="book"),nom=res.filter(x=>kd(x)==="noman");
  if(miss.length){
    sec("Missing","Tick one for each");
    const r0=pdfRuled(0);
    tbl(["LPN","Found when rechecked?","Initials"],miss.map(x=>[x.n,"",""]),{0:{cellWidth:50},1:{cellWidth:90},2:{}},{
      bodyStyles:{minCellHeight:8},
      didDrawCell:dd=>{r0.didDrawCell(dd);if(dd.section!=="body")return;const c=dd.cell,ym=c.y+c.height/2;
        if(dd.column.index===1){box(dd.doc,c.x+1.5,ym,"Yes, found");box(dd.doc,c.x+32,ym,"Not on the trailer")}
        if(dd.column.index===2)pdfRule(dd.doc,c.x+1.5,c.y+c.height-1.8,c.x+28,0.3)}
    });
  }
  if(only.length){sec("On the log, not on the manifest");tbl(["LPN","What to do"],only.map(x=>[x.n,"Check whether it belongs to this load"]),{0:{cellWidth:50},1:{}})}
  if(nom.length){sec("Can’t be checked");tbl(["LPN","Why"],nom.map(x=>[x.n,"No manifest was added for this DC"]),{0:{cellWidth:50},1:{}})}
  if(dups&&dups.length)y=pdfNotes(doc,y,"On the manifest more than once: "+dups.map(x=>x.n+(x.times>2?" ("+x.times+" times)":"")).join(", ")+". Each is counted once.",running,"Also");
  if(notes)y=pdfNotes(doc,y,notes,running);
  y=pdfRoom(doc,y,40,running);
  y=pdfLines(doc,y,"Follow-up",1)+5;
  y=pdfSignOff(doc,y,["Checked by (print)","Signature"]);
  // Then every LPN: by DC first when there were several, and a Booked in box on each (ticked if ticked in the app).
  doc.addPage();y=pdfRunning(doc,running);
  if(byDc&&byDc.length){sec("By DC");tbl(["DC","Results"],byDc.map(o=>[o.dc,dcResText(o)]),{0:{cellWidth:40,fontStyle:"bold"},1:{}},null,-1)}
  sec("Every LPN on the manifest and the log","Ticked = booked in on the phone. Tick the rest by hand.");
  const RT={ok:"Matched",found:"Found by hand",missing:"MISSING",book:"LOG ONLY",noman:"NO MANIFEST"};
  const r1=pdfRuled(1,i=>{const k=kd(res[i]);return k==="missing"||k==="book"}),r1Draw=r1.didDrawCell,p1=pageOf();
  doc.autoTable(Object.assign(r1,{
    startY:y,margin:{left:PDF_L,right:210-PDF_R,top:24,bottom:16},
    head:[["#","LPN","On manifest","On log","Result","Booked in"]],
    body:res.map((x,i)=>[String(i+1),x.n,x.man?"Yes":"No",x.log?"Yes":x.found?"By hand":"No",RT[kd(x)],""]),
    columnStyles:{0:{cellWidth:11,halign:"right",textColor:70,font:"courier",fontSize:8.5},1:{cellWidth:46},2:{cellWidth:26},3:{cellWidth:22},4:{cellWidth:40},5:{}},
    didParseCell:(()=>{const b=r1.didParseCell;return dd=>{b(dd);if(dd.section==="body"&&dd.column.index===4&&/^[A-Z ]+$/.test(String(dd.cell.raw)))dd.cell.styles.fontStyle="bold"}})(),
    didDrawCell:dd=>{r1Draw(dd);if(dd.section==="body"&&dd.column.index===5){const x=res[dd.row.index],c=dd.cell,ym=c.y+c.height/2;dd.doc.setDrawColor(0);dd.doc.setLineWidth(0.35);dd.doc.rect(c.x+1.5,ym-1.8,3.6,3.6);
      if(x&&x.booked){dd.doc.setLineWidth(0.5);dd.doc.line(c.x+2.2,ym,c.x+3.2,ym+1.1);dd.doc.line(c.x+3.2,ym+1.1,c.x+4.7,ym-1.2);dd.doc.setFont("helvetica","normal");dd.doc.setFontSize(9);dd.doc.text("Yes",c.x+7,ym,{baseline:"middle"})}}},
    didDrawPage:()=>{if(pageOf()>p1)pdfRunning(doc,running)}
  }));
  if(logCopy){
    if(logCopy.pdf){
      await loadPdfLib();
      const src=await PDFLib.PDFDocument.load(logCopy.pdf.buf.slice(0),{ignoreEncryption:true});
      pdfFooter(doc,src.getPageCount());
      const base2=await PDFLib.PDFDocument.load(doc.output("arraybuffer"));
      // Copy only what's printed: page-open actions (which can be scripts) and links or other annotations are
      // removed, so a log PDF from outside can't pass them on in the file that gets emailed and printed.
      (await base2.copyPages(src,src.getPageIndices())).forEach(pg=>{pg.node.delete(PDFLib.PDFName.of("AA"));pg.node.delete(PDFLib.PDFName.of("Annots"));base2.addPage(pg)});
      return await base2.save();
    }
    if(logCopy.sheets&&logCopy.sheets.length){
      logCopy.sheets.forEach(sh=>pdfLogSheet(doc,sh,logCopy.sheets.length>1));
    }else{
      doc.addPage();y=pdfRunning(doc,running);
      doc.setFontSize(11);doc.setFont("helvetica","bold");doc.text("Log copy",PDF_L,y+4);
      doc.autoTable(Object.assign(pdfRuled(0),{
        startY:y+7,margin:{left:PDF_L,right:210-PDF_L-100,top:24,bottom:16},tableWidth:100,
        head:[["LPN"]],body:logCopy.list.map(n=>[n])
      }));
    }
  }
  pdfFooter(doc);
  return doc.output("arraybuffer");
}
let pdfJob=null;
let emailMode=false,emailNote="",pendingShare=null;
async function deliver(buf,name,mime){
  if(!emailMode){pdfJob=null;return saveOnly(buf,name,mime)}
  if(pdfJob){const job=pdfJob;pdfJob=null;buf=await job();name=name.replace(/\.[^.]+$/,"")+".pdf";mime="application/pdf"}
  const file=new File([buf],name,{type:mime});
  const subject=name.replace(/\.[^.]+$/,"");
  const data={files:[file],title:subject,text:"Please find the attached file: "+name};
  let reason="sharing isn’t supported in this browser";
  if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share(data);return}
    catch(e){
      if(e&&e.name==="AbortError")return false;
      if(e&&e.name==="NotAllowedError"&&!(navigator.userActivation&&navigator.userActivation.isActive)){pendingShare={data,buf,name,mime};return}
      reason=(e&&e.name==="NotAllowedError")?"the browser blocked sharing it from a web app (NotAllowedError). Chrome only allows some file types to be shared this way, and Excel files may not be one of them":"sharing failed ("+((e&&e.name)||"error")+")";
    }
  }
  await fallbackMail(buf,name,mime,subject,reason);
}
async function fallbackMail(buf,name,mime,subject,reason){
  await saveOnly(buf,name,mime);
  emailNote="The file was saved because "+reason+". Please attach it to your email.";
  try{window.location.href="mailto:?subject="+encodeURIComponent(subject)+"&body="+encodeURIComponent("Please find the attached file: "+name)}catch(e){}
}
async function emailVia(handler,msgId){
  emailMode=true;emailNote="";pendingShare=null;
  try{await handler()}finally{emailMode=false}
  const el=$(msgId);
  if(pendingShare){
    const ps=pendingShare;pendingShare=null;
    el.textContent="File ready. ";
    const b=document.createElement("button");b.className="p";b.textContent="Tap to share";
    b.onclick=async()=>{
      b.disabled=true;
      try{await navigator.share(ps.data);el.textContent=""}
      catch(e){
        if(e&&e.name==="AbortError"){b.disabled=false;return}
        try{await fallbackMail(ps.buf,ps.name,ps.mime,ps.data.title,(e&&e.name==="NotAllowedError")?"the browser blocked sharing it from a web app (NotAllowedError). Chrome only allows some file types to be shared this way, and Excel files may not be one of them":"sharing failed ("+((e&&e.name)||"error")+")");el.textContent=emailNote}
        catch(err){el.textContent="Couldn’t save the file."}
      }
    };
    el.appendChild(b);
  }else if(emailNote)el.textContent=emailNote;
}
async function saveOnly(buf,name,mime){saveBlob(buf,mime,name)}
let expAck="";
/* If an expected pallet count is set and doesn't match, ask once before exporting (the second try goes through). */
function expectCheck(m){
  const e=parseInt($("expect").value,10);
  if(isNaN(e)||e===rows.length)return true;
  const key=e+":"+rows.length;
  if(expAck===key)return true;
  expAck=key;
  m.textContent="Expected "+e+" pallets but "+rows.length+" "+(rows.length===1?"is":"are")+" logged. Open Export and choose it again if that is right.";
  return false;
}
$("dl").onclick=async()=>{
  const m=$("dlmsg");m.textContent="";
  if(!rows.length){m.textContent="Add at least one LPN before downloading.";return}
  if(!expectCheck(m))return;
  const d=$("date").value||"no-date";
  try{
    m.textContent="Preparing spreadsheet…";
    const hasX=()=>window.ExcelJS;
    let ok=true;
    try{await loadScript("https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js",hasX)}
    catch(e1){try{await loadScript("https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",hasX)}catch(e2){ok=false}}
    if(!ok){
      await fallbackXls(d);markExported();
      m.textContent="The full spreadsheet builder couldn't load (no internet or it's blocked), so a basic Excel file (.xls) was saved instead. Excel may warn about the format when opening: click Yes.";
      return;
    }
    await appVersion();
    const wb=new ExcelJS.Workbook();
    const ws=wb.addWorksheet("LPN Log");
    const lpnW=xlLpnWidth(rows.map(r=>r.lpn),26);
    ws.columns=[{width:7},{width:lpnW},{width:22},{width:12},{width:3},{width:26},{width:20}];
    const who=($("recv").value||"").trim();
    const tc=typeCounts(),c=tc.c;
    const side=[
      {v:["Pallet Type","Count"],h:1},
      {v:["Brown box (BB)",c.BB]},{v:["FMCG",c.FMCG]},{v:["FPP",c.FPP]},{v:["Mixed",c.Mixed]},
      {v:["Total",tc.total],b:1},
      {v:["FSDU (not in total)",tc.fsdu]},
      ...(tc.refused?[{v:["Refused (not in total)",tc.refused]}]:[]),
      null,
      {v:["Delivery Details",""],h:1,merge:1},
      {v:["Date",ukDate(d)],l:1},
      {v:["Received by",who],l:1}
    ].concat(extras().map(e=>({v:[e[0],e[1]],l:1})));
    const n=Math.max(rows.length,side.length-1);
    let off=0;
    try{off=await xlLogo(wb,ws,Math.round((7+lpnW+22+12)*7.3))}catch(e){off=0}
    const exp=$("expect").value;
    const H=xlTitle(ws,off,7,"Goods-in pallet log","Date: "+ukDate(d)+(who?"     Received by: "+who:"")+(exp?"     Expected pallets: "+exp:"")+(($("trailer").value||"").trim()?"     Trailer: "+$("trailer").value.trim():""));
    // The Pallet Type box has a Refused row when there are refused pallets, which moves the Delivery Details box down.
    const rf=tc.refused?1:0,lastL=H+rows.length,s1=H+6+rf,s2a=H+8+rf,s2b=H+side.length-1;
    for(let i=-1;i<n;i++){
      const r=ws.getRow(H+i+1);
      const head=i<0;
      const left=head?["#","LPN","Pallet Type","FSDU"]:rows[i]?[i+1,rows[i].lpn,rows[i].type,rows[i].fsdu?"Yes":""]:null;
      const right=side[i+1]||null;
      const put=(col,val,o)=>{
        const cell=r.getCell(col);
        cell.value=val;
        cell.font={name:o.mono?"Courier New":"Arial",size:14,bold:!!o.bold,color:XL_BLACK};
        cell.border=o.box;
        cell.alignment=o.center?{vertical:"middle",horizontal:"center",wrapText:!o.big}:{vertical:"middle",horizontal:"left",indent:1,wrapText:!o.big};
        if(o.fill)cell.fill=xlFill(o.fill);
      };
      // Every fifth pallet gets a black line under it, so the printed sheet can be counted in fives.
      const fifth=b=>(!head&&(i+1)%5===0&&i+1<rows.length)?Object.assign({},b,{bottom:XL_MED}):(!head&&i>0&&i%5===0&&i<rows.length)?Object.assign({},b,{top:XL_MED}):b;
      if(left)left.forEach((v,k)=>put(k+1,v,{bold:head,big:head,mono:!head&&k===1,center:head?k!==1:k!==1,fill:head?XL_HEAD:null,box:fifth(xlBox(1,4,H,lastL,k+1,r.number))}));
      if(right){
        const inB1=i+1<=6+rf,bx=c=>inB1?xlBox(6,7,H,s1,c,r.number):xlBox(6,7,s2a,s2b,c,r.number);
        const fl=right.h||right.b||right.l;
        put(6,right.v[0],{bold:fl,big:right.h,fill:fl?XL_HEAD:null,box:bx(6)});
        put(7,right.v[1],{bold:right.h||right.b,big:right.h,center:typeof right.v[1]==="number",fill:(right.h||right.b)?XL_HEAD:null,box:bx(7)});
        // A merge copies the first cell's style across, so its right edge is set back to the box outline.
        if(right.merge){ws.mergeCells(r.number,6,r.number,7);const b6=bx(6),g=r.getCell(6);g.border=Object.assign({},b6,{right:XL_MED})}
      }
      r.height=(head||(right&&right.h))?32:Math.max(24,right?xlLines(right.v[1],20)*18+6:0,rows[i]?xlLpnLines(rows[i].lpn,lpnW)*18+6:0);
    }
    xlMadeWith(ws,H+n+2,7);
    xlPrint(ws,H);
    const buf=await wb.xlsx.writeBuffer();
    pdfJob=()=>buildLogPdf(d);
    const done=await deliver(buf,"LPN-log-"+d+fileTag()+".xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    m.textContent="";
    if(done!==false)markExported();
  }catch(e){
    m.textContent="Couldn't create the spreadsheet: "+((e&&e.message)||"unknown error")+". Please try again or tell me this message.";
  }
};
/* ---- logo ---- */
/* Default logo: put an image file named logo.png in the same folder as this page. */
const DEFAULT_LOGO_URL="logo.png";
let logo="",custom="",defaultLogo="";
function scaleToData(bmp){
  const sc=Math.min(1,600/bmp.width);
  const cv=document.createElement("canvas");
  cv.width=Math.round(bmp.width*sc);cv.height=Math.round(bmp.height*sc);
  cv.getContext("2d").drawImage(bmp,0,0,cv.width,cv.height);
  return cv.toDataURL("image/png");
}
function showLogo(){
  logo=custom||defaultLogo;
  $("logoImg").hidden=!logo;if(logo)$("logoImg").src=logo;
  $("logoBtn").textContent=logo?"Change logo":"Add logo";
  $("logoRm").hidden=!custom;
  $("logoRm").textContent=defaultLogo?"Reset to default logo":"Remove logo";
  if($("setLogo")){$("setLogo").textContent=$("logoBtn").textContent;$("setLogoRm").hidden=$("logoRm").hidden;$("setLogoRm").textContent=$("logoRm").textContent}
}
async function loadLogo(){
  try{custom=localStorage.getItem("lpnlogo")||"";if(!okLogo(custom))custom=""}catch(e){}
  showLogo();
  try{
    const r=await fetch(DEFAULT_LOGO_URL);
    if(r.ok)defaultLogo=scaleToData(await createImageBitmap(await r.blob()));
  }catch(e){}
  showLogo();
}
$("logoBtn").onclick=()=>{$("logoFile").value="";$("logoFile").click()};
$("logoFile").onchange=async e=>{
  const f=e.target.files&&e.target.files[0];if(!f)return;
  try{
    custom=scaleToData(await createImageBitmap(f));
    try{localStorage.setItem("lpnlogo",custom)}catch(err){}
    showLogo();
  }catch(err){$("msg").textContent="Couldn't read that image file."}
};
$("logoRm").onclick=()=>{custom="";try{localStorage.removeItem("lpnlogo")}catch(e){}showLogo()};
loadLogo();
