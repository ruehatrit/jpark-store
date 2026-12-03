'use strict';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let baseItems=[],items=[],results={},staff=[],files=[],legacy=false,period='',loaded=false,filter='all',statusFilter='all',editing=null,attachmentKey='',dirty=false,busy=false,uploadQueue=[],serial=0;
let movePreview=null,isAdmin=false;
const statusLabel=s=>({normal:'ปกติ',abnormal:'พบปัญหา',pending:'ยังไม่ตรวจ'}[s]||'ยังไม่ตรวจ');
const statusOf=x=>['normal','abnormal'].includes(results[x.key]?.status)?results[x.key].status:'pending';
const selected=id=>Array.from($(id).querySelectorAll('input:checked'),e=>e.value);
function pmToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).reduce((a,p)=>(a[p.type]=p.value,a),{})}
function todayISO(){const d=pmToday();return d.year+'-'+d.month+'-'+d.day}
function prepareFileDate(){$('testFile').required=false;const today=todayISO();$('evidenceDate').max=today;$('evidenceDate').value=period===today.slice(0,7)?today:''}
function message(text){$('message').textContent=text||''}
async function api(url,options={}){const r=await fetch(url,{cache:'no-store',...options});if(r.status===401){location.href='/';throw Error('กรุณาเข้าสู่ระบบ')}if(!r.ok)throw Error((await r.text())||'ทำรายการไม่สำเร็จ');return r.json()}
function peopleHTML(names,checked){return names.map(n=>`<label><input type="checkbox" value="${esc(n)}" ${checked.includes(n)?'checked':''}>${esc(n)}</label>`).join('')||'<p class="hint">ยังไม่มีรายชื่อผู้ปฏิบัติงาน กรุณาเพิ่มรายชื่อที่หน้าคลัง</p>'}
function query(){return (legacy?'quarter=':'month=')+encodeURIComponent(period)}
function itemsWithHistory(base,history){const out=base.map(x=>!history[x.key]&&(x.aliases||[]).some(k=>history[k])?{...x,key:x.aliases.find(k=>history[k]),aliases:[...new Set([...(x.aliases||[]),x.key])]}:x),seen=new Set(out.map(x=>x.key));for(const [k,r]of Object.entries(history)){if(seen.has(k)||r.hidden)continue;const nvr=PMTools.isNVR(r);out.push({key:k,name:r.name||'รายการเดิม',group:nvr?'NVR':['CCTV','Guidance'].includes(r.group)?r.group:'อุปกรณ์ลานจอด',ip:'',location:r.location||'บันทึกเดิม',isNVR:nvr,historyOnly:true})}return out}
async function init(){
 api('/api/session').then(session=>{isAdmin=session?.user?.role==='admin';if(loaded)render()}).catch(()=>{});
 $('month').value=PMTools.currentMonth();const year=Number($('month').value.slice(0,4));for(let y=year+1;y>=year-5;y--)for(let q=4;q>=1;q--){const o=document.createElement('option');o.value=y+'-Q'+q;o.textContent='ไตรมาส '+q+' / '+(y+543);$('quarter').append(o)}$('quarter').value=year+'-Q'+Math.ceil(Number($('month').value.slice(5))/3);
 try{const s=await api('/api/state');staff=[...new Set((s.users||[]).map(x=>x.name).filter(Boolean))];$('defaultPeople').innerHTML=peopleHTML(staff,[]);await loadEquipment();await loadPeriod()}catch(e){message('โหลดข้อมูลไม่สำเร็จ: '+e.message);$('list').textContent='กรุณากดโหลดใหม่';$('csv').disabled=true}
}
async function loadEquipment(){const [a,c,n]=await Promise.all([api('/api/asset/state'),api('/api/cctv/catalog').catch(()=>({cameras:[]})),api('/api/cctv/names').catch(()=>({}))]);PMTools.setPoints(a.assets||[]);const cameras=CCTVCatalog.cameras(c.cameras,n);baseItems=PMTools.makeItems(a.assets||[],cameras);const evidenceBySite=new Map();for(const x of baseItems){const name=PMTools.point(x);if(!evidenceBySite.has(name))evidenceBySite.set(name,new Set());for(const alias of x.pointAliases||[])evidenceBySite.get(name).add(alias)}baseItems=baseItems.map(x=>PMTools.photoScope(x)==='point'?{...x,pointAliases:[...evidenceBySite.get(PMTools.point(x))||[]]}:x);}
async function loadPeriod(){
 const mine=++serial;loaded=false;$('csv').disabled=true;$('printReport').disabled=true;$('list').textContent='กำลังโหลดผลตรวจ…';legacy=$('periodMode').value==='quarter';period=legacy?$('quarter').value:$('month').value;$('monthBox').hidden=legacy;$('quarterBox').hidden=!legacy;$('defaultPeoplePanel').hidden=legacy;
 if(!period){message('กรุณาเลือกเดือน');return}message('');movePreview=null;$('moveSummary').textContent='';$('confirmMove').disabled=true;$('bulkEvidenceDate').value='';const url=query();try{const [data,attachment]=await Promise.all([api('/api/pm?'+url),legacy?Promise.resolve({files:[]}):api('/api/pm/files?'+url)]);if(mine!==serial)return;results=data.results||{};files=attachment.files||[];items=itemsWithHistory(baseItems,results);loaded=true;$('csv').disabled=false;$('printReport').disabled=false;render()}catch(e){if(mine!==serial)return;message('โหลดผลตรวจไม่สำเร็จ: '+e.message);$('list').textContent='ยังไม่แสดงผลตรวจ กรุณาโหลดใหม่';for(const id of ['total','normal','abnormal','pending'])$(id).textContent='-';$('progressText').textContent='โหลดข้อมูลไม่สำเร็จ';$('progressBar').style.width='0%'}
}
function pointItems(){return items.map(x=>({...x,result:results[x.key]||{}}))}
function shownItems(){const search=$('search').value.trim().toLowerCase();return items.filter(x=>(filter==='all'||x.group===filter)&&(statusFilter==='all'||statusOf(x)===statusFilter)&&[x.name,x.ip,x.location].join(' ').toLowerCase().includes(search))}
function render(){if(!loaded)return;$('movePanel').hidden=legacy||!isAdmin;$('moveFrom').textContent=period;$('bulkEvidenceDate').max=todayISO();$('applyAllFileDates').disabled=!files.length;renderSharedPoints();renderHiddenTopics();renderCameraAssetHint();$('addInternet').hidden=legacy;const counts={normal:0,abnormal:0,pending:0};for(const x of items)counts[statusOf(x)]++;$('total').textContent=items.length;for(const s of ['normal','abnormal','pending'])$(s).textContent=counts[s];const checked=counts.normal+counts.abnormal,pct=items.length?Math.round(checked/items.length*100):0;$('progressText').textContent='ตรวจแล้ว '+checked+' / '+items.length+' รายการ ('+pct+'%)';$('progressBar').style.width=pct+'%';
 $('periodHint').textContent=legacy?'ประวัติไตรมาสเดิม • เปิดดูได้อย่างเดียว ผลตรวจไม่ได้ย้ายมาเป็นผลรายเดือน':'ทำ PM ทุกเดือน • เลือกผู้ทำ PM แล้วกดตรวจที่อุปกรณ์';const y=Number(period.slice(0,4)),m=legacy?Number(period.at(-1))*3:Number(period.slice(5));const end=new Date(Date.UTC(y,m,0,12));$('deadline').textContent='ครบกำหนด '+end.toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'long'});
 const shown=shownItems();$('count').textContent=shown.length+' รายการ';$('emptyNVR').hidden=filter!=='NVR'||items.some(x=>x.isNVR);$('list').innerHTML=PMTools.byPoint(shown.map(x=>({...x,result:results[x.key]||{}}))).map(g=>'<section class="point-group"><h2>'+esc(g.name)+' <small>'+g.items.length+' รายการ</small></h2>'+pointActions(g)+g.items.map(x=>{const r=results[x.key]||{},count=files.filter(f=>f.key===PMTools.fileKey({...x,result:r})).length;return `<article class="device"><div><h3>${esc(x.name)}</h3><p>${esc([x.group,x.ip,x.location].filter(Boolean).join(' • '))}${count?' • แนบ '+count+' ไฟล์':''}${PMTools.photoScope({...x,result:r})==='point'?' • ใช้รูปชุดเดียวกับจุดนี้':' • รูปแยกรายชิ้น'}</p>${PMTools.inspectors(r).length?`<p class="saved-people">ผู้ทำ PM: ${esc(PMTools.inspectors(r).join(' / '))}</p>`:''}</div><span class="pill ${statusOf(x)}">${statusLabel(statusOf(x))}</span><button data-edit="${esc(x.key)}">${legacy?'ดูผลตรวจ':r.updated?'ดู / แก้ไข':'ตรวจอุปกรณ์'}</button></article>`}).join('')+'</section>').join('')||'<div class="empty">ไม่พบอุปกรณ์ตามตัวกรอง</div>';document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openEditor(b.dataset.edit));$('list').querySelectorAll('[data-point-normal]').forEach(b=>b.onclick=()=>markPointNormal(b.dataset.pointNormal,b));$('list').querySelectorAll('[data-point-files]').forEach(b=>b.onclick=()=>openSharedFiles(PMTools.pointKey(b.dataset.pointFiles),'รูป / ไฟล์รวมจุด '+b.dataset.pointFiles));document.querySelectorAll('[data-status]').forEach(b=>b.classList.toggle('active',b.dataset.status===statusFilter))}
function renderHiddenTopics(){
 const hidden=Object.entries(results).filter(([key,row])=>key.startsWith('internet:')&&row.hidden);
 $('hiddenTopics').hidden=legacy||!hidden.length;
 $('hiddenTopicList').innerHTML=hidden.map(([key,row])=>`<p>${esc(row.displayHeading||row.location)} · ${esc(row.name)} <button type="button" data-restore-topic="${esc(key)}">กู้คืน</button></p>`).join('');
 $('hiddenTopicList').querySelectorAll('button').forEach(button=>button.onclick=()=>changeCustomTopic({key:button.dataset.restoreTopic,action:'restore'}));
}
async function changeCustomTopic(payload){
 if(!loaded||legacy||busy)return;
 const fromEditor=$('editor').open;
 if(fromEditor&&dirty){$('editorMessage').textContent='กรุณาบันทึกผลตรวจที่แก้ไว้ก่อน';return}
 const status=fromEditor?$('editorMessage'):$('message');
 const month=period;
 busy=true;
 try{
  const data=await api('/api/pm?'+query(),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(period!==month)return;
  results[payload.key]=data.result;
  items=itemsWithHistory(baseItems,results);
  if(fromEditor&&payload.action==='hide')$('editor').close();
  if(fromEditor&&payload.action==='rename'){
   editing=items.find(x=>x.key===payload.key);
   $('editorTitle').textContent=data.result.name;
  }
  render();
  const text={rename:'แก้ชื่อหัวข้อแล้ว',hide:'ซ่อนหัวข้อแล้ว กู้คืนได้ในเดือนนี้',restore:'กู้คืนหัวข้อและรูปเดิมแล้ว'}[payload.action];
  if(fromEditor&&payload.action==='rename')status.textContent=text;else message(text);
 }catch(e){status.textContent=e.message}
 finally{busy=false}
}
$('renameTopic').onclick=()=>{
 const key=editing?.key,row=results[key];
 if(!row)return;
 const name=prompt('ชื่อรายการที่ตรวจ',row.name);
 if(!name?.trim())return;
 const heading=prompt('ชื่อหัวข้อกลุ่มในรายงาน (เว้นว่างเพื่อใช้ชื่อจุดเดิม)',row.displayHeading||row.location||'');
 if(heading===null)return;
 changeCustomTopic({key,action:'rename',name,heading});
};
$('hideTopic').onclick=()=>{
 if(editing&&confirm('ซ่อนหัวข้อนี้จากหน้า PM และ PDF ของเดือนนี้? ผลตรวจและไฟล์แนบจะยังอยู่และกู้คืนได้'))
  changeCustomTopic({key:editing.key,action:'hide'});
};
function pointActions(group){
 if(legacy||!PMTools.knownPoint(group.name))return '';
 return '<div class="actions"><button type="button" data-point-normal="'+esc(group.name)+'">บันทึกปกติทั้งจุด</button><button type="button" data-point-files="'+esc(group.name)+'">แนบรูปของจุด</button></div>';
}
async function markPointNormal(name,button){
 if(busy||legacy)return;
 const people=selected('defaultPeople');
 if(!people.length){message('กรุณาเลือกผู้ทำ PM ก่อนบันทึกทั้งจุด');return}
 const pending=shownItems().filter(x=>PMTools.point({...x,result:results[x.key]||{}})===name&&statusOf(x)==='pending'&&!x.historyOnly&&!x.key.startsWith('internet:')&&PMTools.photoScope({...x,result:results[x.key]||{}})==='point');
 if(!pending.length){message('ไม่มีอุปกรณ์ที่รอตรวจในจุดนี้ตามตัวกรอง');return}
 if(!confirm('ยืนยันว่าได้ตรวจแล้ว และให้อุปกรณ์ที่ยังไม่ตรวจ '+pending.length+' รายการในจุด '+name+' เป็นปกติ?'))return;
 const dest=period,url='/api/pm?'+query();
 const updates=pending.map(x=>{
  const previous=results[x.key]||{};
  return {key:x.key,name:x.name,group:x.group,location:name,photoScope:'point',status:'normal',inspectors:people,note:previous.note||'',internet:previous.internet||null};
 });
 busy=true;
 button.disabled=true;
 let done=0;
 let error='';
 try{
  for(const payload of updates){
   const data=await api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   if(dest===period)results[payload.key]=data.result;
   done++;
  }
 }catch(err){error=' • '+err.message}
 finally{busy=false;render();message('บันทึกปกติ '+done+' / '+pending.length+' รายการ'+error)}
}
function openEditor(key){if(!loaded||busy)return;editing=items.find(x=>x.key===key);if(!editing)return;const r=results[key]||{},people=PMTools.inspectors(r);$('customTopicActions').hidden=legacy||!key.startsWith('internet:')||!r.updated;$('resultForm').hidden=false;$('legacyFiles').innerHTML='';$('editorTitle').textContent=editing.name;$('editorGroup').textContent=(legacy?'ประวัติ ':'เดือน ')+period+' • '+editing.group;$('editorLocation').textContent=[editing.ip,editing.location].filter(Boolean).join(' • ')+(editing.registered||editing.group==='CCTV'?' • จุดติดตั้งยึดจาก Asset Register':'');$('editorMessage').textContent='';$('editorPeople').innerHTML=peopleHTML([...new Set([...staff,...people])],r.updated?people:selected('defaultPeople'));$('note').value=r.note||'';for(const input of $('resultForm').querySelectorAll('input[name="status"]'))input.checked=input.value===(r.status||'pending');$('updated').textContent=r.updated?'บันทึกล่าสุด '+new Date(r.updated).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'';for(const input of $('resultForm').querySelectorAll('input,textarea'))input.disabled=legacy;$('saveResult').hidden=legacy;$('nvrFiles').hidden=legacy||editing.historyOnly&&!editing.key.startsWith('internet:');$('pointLocation').value=PMTools.point({...editing,result:r});$('pointLocation').disabled=legacy||editing.isNVR||editing.group==='CCTV'||editing.registered||editing.group==='Guidance';$('photoScope').value=PMTools.photoScope({...editing,result:r});$('photoScope').disabled=legacy||editing.isNVR||editing.group==='CCTV'||editing.registered||editing.group==='Guidance';$('pointNames').innerHTML=[...new Set([...PMTools.sharedPoints.map(p=>p[0]),...PMTools.byPoint(pointItems()).map(g=>g.name)])].filter(n=>n!=='ยังไม่ระบุจุด').map(n=>'<option value="'+esc(n)+'">').join('');const t=r.internet||{};for(const [id,k]of [['netDownload','download'],['netUpload','upload'],['netPing','ping'],['netDate','testedAt'],['netProvider','provider']]){$(id).value=t[k]??'';$(id).disabled=legacy}attachmentKey=PMTools.fileKey({...editing,result:r});dirty=false;busy=false;uploadQueue=[];$('testFile').value='';prepareFileDate();renderFiles();$('editor').showModal()}
function closeEditor(){if(busy)return;if(dirty&&!confirm('ยังไม่ได้บันทึกผลตรวจ ต้องการปิดหน้าต่างหรือไม่?'))return;$('editor').close()}
$('closeEditor').onclick=closeEditor;$('editor').addEventListener('cancel',e=>{if(busy||(dirty&&!confirm('ยังไม่ได้บันทึกผลตรวจ ต้องการปิดหน้าต่างหรือไม่?')))e.preventDefault()});$('resultForm').oninput=()=>{dirty=true};
$('resultForm').onsubmit=async e=>{e.preventDefault();if(legacy||!editing||busy)return;const radio=$('resultForm').querySelector('input[name="status"]:checked'),people=selected('editorPeople');if(radio?.value!=='pending'&&!people.length){$('editorMessage').textContent='กรุณาเลือกผู้ทำ PM อย่างน้อยหนึ่งคน';return}if(new TextEncoder().encode($('note').value).length>2000){$('editorMessage').textContent='หมายเหตุยาวเกินไป กรุณาลดข้อความ';return}const value=id=>$(id).value===''?undefined:Number($(id).value),internet={download:value('netDownload'),upload:value('netUpload'),ping:value('netPing'),testedAt:$('netDate').value,provider:$('netProvider').value};const hasInternet=Object.values(internet).some(v=>v!==undefined&&v!=='');const payload={photoScope:$('photoScope').value,location:editing.isNVR?'ออฟฟิศ':$('pointLocation').value,internet:hasInternet?internet:null,key:editing.key,name:editing.name,group:editing.group,status:radio?.value||'pending',inspectors:people,note:$('note').value};busy=true;$('saveResult').disabled=true;try{const data=await api('/api/pm?'+query(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});results[editing.key]=data.result;$('customTopicActions').hidden=!editing.key.startsWith('internet:');attachmentKey=PMTools.fileKey({...editing,result:data.result});dirty=false;renderFiles();$('editorMessage').textContent='บันทึกผลตรวจแล้ว';$('updated').textContent='บันทึกล่าสุด '+new Date(data.result.updated).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});render()}catch(err){$('editorMessage').textContent='บันทึกไม่สำเร็จ: '+err.message}finally{busy=false;$('saveResult').disabled=false}};
function renderFiles(){if(!editing)return;const mine=files.filter(f=>f.key===attachmentKey);$('attachmentHint').textContent=attachmentKey.startsWith('point:')?'รูป / ไฟล์ชุดเดียวสำหรับทุกอุปกรณ์ในจุด '+attachmentKey.slice(6):attachmentKey==='network:ping'?'แนบ PM_Summary.txt หรือ summary.csv เพื่อพิมพ์เนื้อหารวมในรายงาน PM':'รูป / ไฟล์แยกของอุปกรณ์นี้';$('legacyFiles').innerHTML=files.filter(f=>[editing.key,...(editing.aliases||[]),...(editing.pointAliases||[])].includes(f.key)&&f.key!==attachmentKey).map(f=>'<p>ไฟล์เดิมรายชิ้น: <a href="/api/pm/files?id='+encodeURIComponent(f.id)+'">'+esc(f.name)+'</a> (ยังเก็บไว้และรวมในรายงาน) '+fileDateControls(f)+' <button type="button" data-delete-file="'+esc(f.id)+'">ลบไฟล์เดิม</button></p>').join('');$('fileList').innerHTML=mine.map(f=>`<div class="file-item"><div>${['image/png','image/jpeg'].includes(f.mime)?`<a class="file-preview" href="/api/pm/files?id=${encodeURIComponent(f.id)}&preview=1" target="_blank" rel="noopener"><img src="/api/pm/files?id=${encodeURIComponent(f.id)}&preview=1" alt="${esc(f.name)}" loading="lazy"><span>กดดูรูปขนาดใหญ่</span></a>`:''}<a href="/api/pm/files?id=${encodeURIComponent(f.id)}">${esc(f.name)}</a><small>${Math.ceil(f.size/1024)} KB • ${esc(f.uploadedBy)} • อัปโหลดจริง ${esc(new Date(f.uploadedAt).toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok'}))}</small>${fileDateControls(f)}</div><button data-delete-file="${esc(f.id)}" type="button">ลบ</button></div>`).join('')||'<p class="hint">ยังไม่มีไฟล์ผลทดสอบ</p>';$('uploadButton').disabled=mine.length>=fileLimit();for(const section of ['fileList','legacyFiles']){$(section).querySelectorAll('[data-delete-file]').forEach(b=>b.onclick=()=>deleteFile(b.dataset.deleteFile,b));$(section).querySelectorAll('[data-save-file-date]').forEach(b=>b.onclick=()=>saveFileDates([b.dataset.saveFileDate],$('fileDate-'+b.dataset.saveFileDate).value,b))}}
function fileLimit(){return attachmentKey.startsWith('point:')?30:5}
$('testFile').onchange=()=>{
 uploadQueue=[...$('testFile').files].map(file=>({file,id:crypto.randomUUID()}));
 $('editorMessage').textContent=uploadQueue.length?'เลือกแล้ว '+uploadQueue.length+' ไฟล์':'';
};
$('evidenceDate').onchange=()=>{uploadQueue=uploadQueue.map(({file})=>({file,id:crypto.randomUUID()}))};
async function pmPhoto(file){if(!['image/jpeg','image/png'].includes(file.type))return file;if(file.size>20*1024*1024)throw Error('รูปต้นฉบับต้องไม่เกิน 20 MB');const img=new Image(),url=URL.createObjectURL(file);try{img.src=url;await img.decode();const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);const b=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.8));if(!b)throw Error('อ่านรูปไม่สำเร็จ');return new File([b],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'})}finally{URL.revokeObjectURL(url)}}
$('uploadForm').onsubmit=async event=>{
 event.preventDefault();
 if(legacy||!editing||busy||!uploadQueue.length)return;
 const status=$('editorMessage'),date=$('evidenceDate').value;
 if(dirty){status.textContent='กรุณาบันทึกผลตรวจและจุดก่อนแนบไฟล์';return}
 if(!date||date>todayISO()){status.textContent='กรุณาเลือกวันที่ทำ PM / ถ่ายรูปที่ไม่เกินวันนี้';return}
 const remaining=fileLimit()-files.filter(file=>file.key===attachmentKey).length;
 if(uploadQueue.length>remaining){status.textContent='เลือกได้อีก '+remaining+' ไฟล์ในรายการนี้';return}
 const url='/api/pm/files?'+query()+'&key='+encodeURIComponent(attachmentKey);
 const queue=uploadQueue;
 uploadQueue=[];
 busy=true;
 for(const id of ['uploadButton','testFile','evidenceDate'])$(id).disabled=true;
 let done=0;
 let error='';
 try{
  for(const entry of queue){
   status.textContent='กำลังแนบ '+(done+1)+' / '+queue.length;
   const file=await pmPhoto(entry.file);
   if(!file.size||file.size>3*1024*1024)throw Error(file.name+' ต้องมีข้อมูลและไม่เกิน 3 MB');
   const form=new FormData();
   form.append('uploadId',entry.id);
   form.append('evidenceDate',date);
   form.append('file',file);
   const data=await api(url,{method:'POST',body:form});
   files=files.filter(x=>x.id!==data.file.id);
   files.push(data.file);
   done++;
  }
 }catch(err){
  uploadQueue=queue.slice(done);
  error=' • ค้าง '+uploadQueue.length+' ไฟล์: '+err.message;
 }finally{
  busy=false;
  for(const id of ['testFile','evidenceDate'])$(id).disabled=false;
  if(!uploadQueue.length)$('testFile').value='';
  renderFiles();
  render();
  status.textContent='แนบสำเร็จ '+done+' / '+queue.length+' ไฟล์'+error;
 }
};
async function deleteFile(id,b){if(busy||!confirm('ลบรูป / ไฟล์นี้?'))return;busy=true;b.disabled=true;try{await api('/api/pm/files?'+query(),{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});files=files.filter(f=>f.id!==id);$('editorMessage').textContent='ลบไฟล์แล้ว';renderFiles();render()}catch(e){$('editorMessage').textContent=e.message;b.disabled=false}finally{busy=false}}
$('csv').onclick=()=>{if(!loaded)return;const rows=[['เดือน / รอบ','กลุ่ม','ชื่ออุปกรณ์','IP','สถานที่','ผลตรวจ','ผู้ทำ PM','หมายเหตุ','ไฟล์ผลทดสอบ','บันทึกล่าสุด'],...shownItems().map(x=>{const r=results[x.key]||{};return[period,x.group,x.name,x.ip,PMTools.point({...x,result:r}),statusLabel(statusOf(x)),PMTools.inspectors(r).join(' / '),[r.note,PMTools.internetText(r.internet)].filter(Boolean).join(' • '),files.filter(f=>f.key===x.key||f.key===PMTools.fileKey({...x,result:r})).map(f=>f.name).join(' / '),r.updated||'']})];const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(PMTools.csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='JPARK_PM_'+period+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('printReport').onclick=()=>{if(!loaded)return;const rows=shownItems().map(x=>({...x,result:results[x.key]||{}})),evidenceRows=filter==='all'&&statusFilter==='all'&&!$('search').value.trim()?[...new Set([...PMTools.sharedPoints.map(p=>p[0]),...files.filter(f=>f.key.startsWith('point:')).map(f=>f.key.slice(6))])].map(name=>({key:PMTools.pointKey(name),name,location:name,result:{photoScope:'point',location:name}})):[];const internetRows=Object.entries(results).filter(([key,result])=>!result.hidden&&(result.internet||key.startsWith('internet:'))).map(([key,result])=>({...items.find(x=>x.key===key),key,name:result.name||'ทดสอบอินเทอร์เน็ต',group:result.group,location:result.location,result}));printPMWithPhotos({period,legacy,allPoints:!legacy&&filter==='all'&&statusFilter==='all'&&!$('search').value.trim(),rows,evidenceRows,internetRows,files:PMTools.applicableFiles([...rows,...evidenceRows,...internetRows],files),filters:'กลุ่ม: '+(filter==='all'?'ทั้งหมด':filter)+' • ผลตรวจ: '+(statusFilter==='all'?'ทั้งหมด':statusLabel(statusFilter))+($('search').value?' • ค้นหา: '+$('search').value:''),origin:location.origin},message)};
function sharedPointAliases(name){return [...new Set(baseItems.filter(x=>PMTools.point(x)===name&&PMTools.photoScope(x)==='point').flatMap(x=>x.pointAliases||[]))]}
function renderSharedPoints(){ $('sharedPanel').hidden=legacy;const actual=new Set(PMTools.sharedPoints.map(p=>p[0])),old=[...new Set(files.filter(f=>f.key.startsWith('point:')&&!actual.has(f.key.slice(6))).map(f=>f.key.slice(6)))];$('sharedPoints').innerHTML=PMTools.sharedPoints.map(([name])=>{const keys=[PMTools.pointKey(name),...sharedPointAliases(name)],count=files.filter(f=>keys.includes(f.key)).length;return '<button type="button" data-point="'+esc(name)+'">'+esc(name)+' • '+count+' ไฟล์</button>'}).join('');$('oldSharedPoints').innerHTML=old.length?'<details><summary>รูปจากชื่อจุดเดิม '+old.length+' จุด (ยังเก็บไว้)</summary>'+old.map(name=>'<button type="button" data-point="'+esc(name)+'">'+esc(name)+'</button>').join('')+'</details>':'';for(const id of ['sharedPoints','oldSharedPoints'])$(id).querySelectorAll('[data-point]').forEach(b=>b.onclick=()=>openSharedFiles(PMTools.pointKey(b.dataset.point),'รูป / ไฟล์รวมจุด '+b.dataset.point));$('pingFileCount').textContent=files.filter(f=>f.key==='network:ping').length+' ไฟล์' }
function openSharedFiles(key,name){if(!loaded||legacy||busy)return;$('customTopicActions').hidden=true;editing={key,name,location:name,pointOnly:true,pointAliases:key.startsWith('point:')?sharedPointAliases(key.slice(6)):[]};attachmentKey=key;dirty=false;busy=false;uploadQueue=[];$('editorTitle').textContent=name;$('editorGroup').textContent='เดือน '+period;$('editorLocation').textContent='แนบครั้งเดียวต่อเดือน ไม่ต้องแนบซ้ำทุกอุปกรณ์';$('editorMessage').textContent='';$('resultForm').hidden=true;$('nvrFiles').hidden=false;$('testFile').value='';prepareFileDate();renderFiles();$('editor').showModal()}
$('attachPing').onclick=()=>openSharedFiles('network:ping','ผล Ping เครือข่ายส่วนกลาง');
$('addInternet').onclick=()=>{const place=prompt('จุดที่ทดสอบอินเทอร์เน็ต (ใช้ชื่อจุดเดียวกับอุปกรณ์)');if(!place?.trim())return;const location=PMTools.point({location:place.trim()}),key='internet:'+encodeURIComponent(location);if(key.length>160){message('ชื่อจุดยาวเกินไป');return}if(results[key]?.hidden){message('หัวข้อนี้ถูกซ่อน ให้กู้คืนจากหัวข้อที่ซ่อนในเดือนนี้');return}if(!items.some(x=>x.key===key))items.push({key,name:'ทดสอบอินเทอร์เน็ต',group:'อุปกรณ์ลานจอด',location,ip:'',isNVR:false});openEditor(key)};
$('month').onchange=loadPeriod;$('quarter').onchange=loadPeriod;$('periodMode').onchange=loadPeriod;$('reload').onclick=async()=>{if(busy)return;try{await loadEquipment();await loadPeriod()}catch(e){message('โหลดทะเบียนอุปกรณ์ไม่สำเร็จ: '+e.message)}};$('search').oninput=render;document.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{filter=b.dataset.group;document.querySelectorAll('[data-group]').forEach(x=>x.classList.toggle('active',x===b));render()});document.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{statusFilter=b.dataset.status;render()});

function fileDateControls(f){return '<span class="file-date"><small>'+esc(PMTools.evidenceDateLabel(f))+'</small><label>วันที่ทำ PM / หลักฐาน <input type="date" id="fileDate-'+esc(f.id)+'" value="'+esc(f.evidenceDate||'')+'" max="'+todayISO()+'"></label><button type="button" data-save-file-date="'+esc(f.id)+'">บันทึกวันที่</button></span>'}
async function saveFileDates(ids,date,button){if(busy)return;if(!date||date>todayISO()){message('เลือกวันที่จริงที่ไม่เกินวันนี้');return}busy=true;button.disabled=true;try{const out=await api('/api/pm/files?'+query(),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids,date})});const changed=new Map(out.files.map(f=>[f.id,f]));files=files.map(f=>changed.get(f.id)||f);message('บันทึกวันที่หลักฐานแล้ว '+out.files.length+' ไฟล์');if(editing){$('editorMessage').textContent='บันทึกวันที่แล้ว ไม่ต้องอัปโหลดใหม่';renderFiles()}render()}catch(e){message(e.message);if(editing)$('editorMessage').textContent=e.message}finally{busy=false;button.disabled=false}}
$('applyAllFileDates').onclick=()=>{const date=$('bulkEvidenceDate').value;if(!date){message('เลือกวันที่ทำ PM / หลักฐานก่อน');return}if(!files.length)return;if(confirm('ใช้วันที่ '+date+' กับไฟล์แนบทั้ง '+files.length+' ไฟล์ของเดือน '+period+'? วันอัปโหลดจริงจะยังเก็บไว้'))saveFileDates(files.map(f=>f.id),date,$('applyAllFileDates'))};
$('replaceMonth').onchange=()=>{movePreview=null;$('confirmMove').disabled=true;$('moveSummary').textContent=''};
$('moveTo').onchange=()=>{movePreview=null;$('confirmMove').disabled=true;$('moveSummary').textContent=''};
$('previewMove').onclick=async()=>{if(!loaded||legacy||busy)return;movePreview=null;$('confirmMove').disabled=true;$('previewMove').disabled=true;try{const out=await api('/api/pm/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preview',from:period,to:$('moveTo').value,replace:$('replaceMonth').checked})});if(out.from!==period||out.to!==$('moveTo').value||Boolean(out.replace)!==Boolean($('replaceMonth').checked)){$('moveSummary').textContent='เดือนเปลี่ยนไป กรุณาตรวจสอบใหม่';return}movePreview=out;$('moveSummary').textContent='ย้าย '+out.from+' → '+out.to+' • ผลตรวจ '+out.results+' รายการ • ไฟล์แนบ '+out.files+' ไฟล์'+(out.replace?' • แทนที่ข้อมูลปลายทางเดิม '+out.destinationResults+' ผลตรวจ / '+out.destinationFiles+' ไฟล์ (เก็บชุดเดิมก่อนแทนที่)':' • เดือนปลายทางว่าง');$('confirmMove').disabled=false}catch(e){$('moveSummary').textContent=e.message}finally{$('previewMove').disabled=false}};
$('confirmMove').onclick=async()=>{if(!movePreview||busy)return;const p=movePreview;if(!confirm(p.replace?'ยืนยันนำ PM เดือน '+p.from+' ไปแทนที่เดือน '+p.to+' ทั้งหมด? ผลตรวจและไฟล์แนบเดิมของปลายทางจะถูกเก็บแยกก่อนแทนที่ และเดือนต้นทางจะว่าง':'ยืนยันย้าย PM ทั้งหมด '+p.from+' ไป '+p.to+' รวมผลตรวจและไฟล์แนบ? เดือนต้นทางจะว่างหลังย้าย'))return;busy=true;$('confirmMove').disabled=true;try{await api('/api/pm/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'commit',from:p.from,to:p.to,token:p.token,replace:Boolean(p.replace)})});movePreview=null;$('month').value=p.to;await loadPeriod();message('ย้ายข้อมูล PM ไปเดือน '+p.to+' แล้ว วันที่หลักฐานเดิมยังคงอยู่ ปรับวันที่ไฟล์แนบได้หากต้องการ')}catch(e){$('moveSummary').textContent=e.message;movePreview=null}finally{busy=false}};


function renderCameraAssetHint(){const cameras=baseItems.filter(x=>x.group==='CCTV'),missing=cameras.filter(x=>!String(x.registeredLocation||'').trim());$('cameraCatalogHint').textContent='กล้อง LPC / LPR / DIR '+cameras.length+' ตัว • จุดติดตั้งยึด Asset Register'+(missing.length?' • มี '+missing.length+' ตัวที่ยังไม่พบจุดในทะเบียน':'')+' • Guidance แยกรายอุปกรณ์';}

init();
