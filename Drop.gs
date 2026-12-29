const db=PropertiesService.getScriptProperties()
const read_=k=>JSON.parse(db.getProperty(k)||'null')
const save_=(k,v)=>db.setProperty(k,JSON.stringify(v))
const uuid_=()=>Utilities.getUuid().replace(/-/g,'')
const hash_=s=>Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s))
function setup(){
 if(db.getProperty('root'))return
 const root=DriveApp.createFolder('POSEBOOK DROP'), admin=uuid_()+uuid_()
 root.createFile('QUẢN TRỊ DROP - KHÔNG CHIA SẺ.txt','https://posebook-studio.pages.dev/upload#admin\n'+admin,MimeType.PLAIN_TEXT)
 db.setProperties({root:root.getId(),admin:hash_(admin)})
}
// Run once as owner from the script editor. The secret stays in a private Drive file.
function pairStudio_(){
 const lock=LockService.getScriptLock();lock.waitLock(10000)
 try{
 if(db.getProperty('signing'))return
 const folder=DriveApp.getFolderById(db.getProperty('root'))
 if(folder.isTrashed()||folder.getSharingAccess()!==DriveApp.Access.PRIVATE||folder.getEditors().length||folder.getViewers().length)throw Error('Drop must be private')
 const secret=uuid_()+uuid_()
 folder.createFile('PoseBook Studio - PRIVATE.key',secret,MimeType.PLAIN_TEXT)
 db.setProperty('signing',secret)
 }finally{lock.releaseLock()}
}
function authorized_(a){
 const s=db.getProperty('signing')
 if(!s||typeof a.ticket!=='string')return false
 const [ts,sig]=a.ticket.split('.')
 return /^\d{13}$/.test(ts)&&Number(ts)>Date.now()&&Number(ts)<Date.now()+601000&&
 sig===Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('pb-drop:'+ts,s))
}
function check_(ok,msg){if(!ok)throw {safe:msg||'Dữ liệu không hợp lệ.'}}
function name_(v){check_(typeof v==='string'&&v.trim().length&&v.length<=240&&!/[\x00-\x1f\/\\]/.test(v));return v.trim()}
function doPost(e){
 const lock=LockService.getScriptLock()
 let result
 try{
  check_(e.contentLength<6000000)
  const a=JSON.parse(e.postData.contents)
  if(a.op==='visibility')return ContentService.createTextOutput(JSON.stringify({data:db.getKeys().filter(x=>x.startsWith('hide:')).map(x=>x.slice(5))})).setMimeType(ContentService.MimeType.JSON)
  check_(lock.tryLock(15000),'Đang bận, hãy thử lại.')
  result={data:route_(a)}
 }catch(err){result={error:err.safe||'Không thể thực hiện. Kiểm tra dung lượng Drive và thử lại.'}}
 finally{if(lock.hasLock())lock.releaseLock()}
 return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON)
}
function invite_(seed){
 const secret=db.getProperty('admin')
 return Utilities.computeHmacSha256Signature('invite:'+seed,secret).slice(0,16).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('')
}
function route_(a){
 const now=Date.now()
 if(a.op==='view'){
  check_(typeof a.share==='string'&&/^[a-f0-9]{32}$/.test(a.share))
  const id=db.getProperty('v:'+a.share)
  check_(id,'Link không hợp lệ.')
  const f=DriveApp.getFolderById(id)
  check_(!f.isTrashed()&&f.getSharingAccess()===DriveApp.Access.ANYONE_WITH_LINK,'Đã ngừng chia sẻ.')
  const it=f.getFiles(),files=[]
  while(it.hasNext()&&files.length<500){
   const x=it.next()
   if(!x.isTrashed()&&x.getSharingAccess()===DriveApp.Access.ANYONE_WITH_LINK) files.push({id:x.getId(),name:x.getName(),url:x.getUrl(),size:x.getSize(),image:x.getMimeType().startsWith('image/')})
  }
  return {files,name:f.getName(),drive:f.getUrl()}
 }
 const signed=authorized_(a)
 if(a.op==='catalogPublic')return catalogRoute_({op:'catalogRead'},false)
 if(['catalogRead','catalogLabels','catalogAssign'].includes(a.op)){
  check_(signed,'Chỉ chủ studio được quản lý nhãn.')
  return catalogRoute_(a,true)
 }
 if(signed&&a.op==='hidePhoto'){
  check_(typeof a.photo==='string'&&/^[a-zA-Z0-9_-]{10,150}$/.test(a.photo)&&typeof a.hide==='boolean')
  const id='hide:'+hash_(a.photo)
  if(a.hide)db.setProperty(id,'1');else db.deleteProperty(id)
  return a.hide
 }
 check_(signed||typeof a.key==='string'&&/^[a-f0-9]{32,64}$/.test(a.key),'Mã không hợp lệ.')
 const h=signed?'':hash_(a.key)
 if(signed||h===db.getProperty('admin')){
  check_(['list','issue','toggle'].includes(a.op),'Hãy dùng mã gửi file dành cho khách.')
  if(a.op==='issue'){
   const seed=uuid_(),key=invite_(seed),id=hash_(key)
   check_(Number.isSafeInteger(a.limit)&&a.limit>0&&a.limit<=107374182400&&Number.isSafeInteger(a.until)&&a.until>now)
   save_('k:'+id,{seed,created:now,label:name_(a.label),until:a.until,limit:a.limit,used:0,count:0,folders:0,locked:false})
   return key
  }
  if(a.op==='toggle'){
   check_(typeof a.id==='string'&&/^[\w=-]{44}$/.test(a.id))
   const k=read_('k:'+a.id);check_(k);k.locked=!!a.locked;save_('k:'+a.id,k)
  }
  const data=db.getProperties(),receipts={}
  for(const x of Object.keys(data).filter(x=>x.startsWith('u:'))){
   const u=JSON.parse(data[x])
   if(!u.share)continue
   if(!receipts[u.h])receipts[u.h]=[]
   receipts[u.h].push({share:u.share,name:u.name||'Thư mục đã nhận',count:u.received||0,at:u.at||0})
  }
  return Object.keys(data).filter(x=>x.startsWith('k:')).map(x=>{
   const id=x.slice(2),{seed,...k}=JSON.parse(data[x])
   return {...k,id,code:seed&&k.until>now&&!k.locked?invite_(seed):null,received:receipts[id]||[]}
  }).sort((a,b)=>(a.created||0)-(b.created||0))
 }
 const p='k:'+h,k=read_(p)
 check_(k&&!k.locked&&k.until>now,'Mã sai, đã khóa hoặc hết hạn.')
 if(a.op==='info')return {label:k.label,left:k.limit-k.used,until:k.until}
 if(a.op==='check')return k.limit-k.used
 if(a.op==='open'){
  check_(k.folders<30&&Number.isSafeInteger(a.total)&&a.total>0&&a.total<=k.limit-k.used&&Number.isInteger(a.count)&&a.count>0&&a.count<=500&&k.count+a.count<=2000,'Vượt giới hạn mã hoặc số file.')
  const root=DriveApp.getFolderById(db.getProperty('root'))
  check_(!root.isTrashed()&&root.getSharingAccess()===DriveApp.Access.PRIVATE)
  const f=root.createFolder(name_(a.name)),token=uuid_()
  k.used+=a.total;k.folders++;k.count+=a.count;save_(p,k)
  save_('u:'+token,{h,id:f.getId(),name:f.getName(),received:a.count,left:a.total,count:a.count})
  return token
 }
 check_(typeof a.token==='string'&&/^[a-f0-9]{32}$/.test(a.token))
 const t='u:'+a.token,u=read_(t)
 check_(u&&u.h===h)
 const f=DriveApp.getFolderById(u.id)
 check_(!f.isTrashed()&&f.getParents().next().getId()===db.getProperty('root'))
 if(a.op==='finish'){
  check_(!u.left&&!u.count&&!u.url)
  if(!u.share){
   const share=uuid_()
   f.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW)
   db.setProperty('v:'+share,u.id);u.share=share;u.at=now;save_(t,u)
  }
  return {share:u.share,drive:f.getUrl()}
 }
 check_(a.op==='chunk'&&!u.share&&u.count>0&&typeof a.data==='string')
 const bytes=Utilities.base64Decode(a.data),n=bytes.length
 check_(Number.isSafeInteger(a.size)&&a.size>0&&a.size<=u.left&&a.offset===(u.offset||0)&&n===Math.min(4194304,a.size-a.offset)&&n>0)
 if(!u.url&&n===a.size){
  f.createFile(Utilities.newBlob(bytes).setName(name_(a.name)).setContentTypeFromExtension())
 }else{
  const headers={Authorization:'Bearer '+ScriptApp.getOAuthToken()}
  if(!u.url){
   const r=UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',{method:'post',headers:{...headers,'X-Upload-Content-Length':String(a.size)},contentType:'application/json',payload:JSON.stringify({name:name_(a.name),parents:[u.id]})})
   u.url=r.getHeaders().Location||r.getHeaders().location;u.size=a.size
  }
  check_(u.size===a.size&&/^https:\/\/www\.googleapis\.com\//.test(u.url))
  const end=a.offset+n
  const r=UrlFetchApp.fetch(u.url,{method:'put',headers:{...headers,'Content-Range':'bytes '+a.offset+'-'+(end-1)+'/'+a.size},payload:bytes,contentType:'application/octet-stream',followRedirects:false,muteHttpExceptions:true})
  if(end<a.size){
   check_(r.getResponseCode()===308,'Drive chưa nhận được phần file.')
   u.offset=end;save_(t,u);return end
  }
  check_([200,201].includes(r.getResponseCode()),'Drive không thể hoàn tất file.')
  delete u.url;delete u.offset
 }
 u.left-=a.size;u.count--;save_(t,u);return a.size
}

function seedTags_(){return {"category":[{"id":"ky-yeu","name":"Kỷ yếu","subject":[{"id":"ky-yeu-s-0","name":"Nam"},{"id":"ky-yeu-s-1","name":"Nữ"},{"id":"ky-yeu-s-2","name":"Đôi"},{"id":"ky-yeu-s-3","name":"Nhóm"},{"id":"ky-yeu-s-4","name":"Cả lớp"}],"style":[{"id":"ky-yeu-t-0","name":"Cử nhân"},{"id":"ky-yeu-t-1","name":"Vest"},{"id":"ky-yeu-t-2","name":"Áo dài"},{"id":"ky-yeu-t-3","name":"Thanh xuân"},{"id":"ky-yeu-t-4","name":"Đồng phục"}]},{"id":"cuoi","name":"Cưới","subject":[{"id":"cuoi-s-0","name":"Cô dâu"},{"id":"cuoi-s-1","name":"Chú rể"},{"id":"cuoi-s-2","name":"Cặp đôi"},{"id":"cuoi-s-3","name":"Gia đình"}],"style":[{"id":"cuoi-t-0","name":"Váy cưới"},{"id":"cuoi-t-1","name":"Vest"},{"id":"cuoi-t-2","name":"Áo dài cưới"},{"id":"cuoi-t-3","name":"Hàn Quốc"},{"id":"cuoi-t-4","name":"Cổ điển"}]},{"id":"ca-nhan","name":"Cá nhân","subject":[{"id":"ca-nhan-s-0","name":"Nam"},{"id":"ca-nhan-s-1","name":"Nữ"}],"style":[{"id":"ca-nhan-t-0","name":"Áo dài"},{"id":"ca-nhan-t-1","name":"Đời thường"},{"id":"ca-nhan-t-2","name":"Công sở"},{"id":"ca-nhan-t-3","name":"Dạ hội"}]},{"id":"concept","name":"Concept","subject":[{"id":"concept-s-0","name":"Nam"},{"id":"concept-s-1","name":"Nữ"},{"id":"concept-s-2","name":"Đôi"},{"id":"concept-s-3","name":"Nhóm"}],"style":[{"id":"concept-t-0","name":"Nàng thơ"},{"id":"concept-t-1","name":"Cổ trang"},{"id":"concept-t-2","name":"Vintage"},{"id":"concept-t-3","name":"Cá tính"}]},{"id":"sinh-nhat","name":"Sinh nhật","subject":[{"id":"sinh-nhat-s-0","name":"Bé"},{"id":"sinh-nhat-s-1","name":"Nam"},{"id":"sinh-nhat-s-2","name":"Nữ"},{"id":"sinh-nhat-s-3","name":"Gia đình"},{"id":"sinh-nhat-s-4","name":"Nhóm"}],"style":[{"id":"sinh-nhat-t-0","name":"Công chúa"},{"id":"sinh-nhat-t-1","name":"Tối giản"},{"id":"sinh-nhat-t-2","name":"Tiệc"}]}],"pose":[{"id":"p-0","name":"Đứng"},{"id":"p-1","name":"Ngồi"},{"id":"p-2","name":"Nằm"},{"id":"p-3","name":"Dựa"},{"id":"p-4","name":"Đi"},{"id":"p-5","name":"Nhảy"}],"location":[{"id":"l-0","name":"Studio"},{"id":"l-1","name":"Ngoài trời"},{"id":"l-2","name":"Trường học"},{"id":"l-3","name":"Biển"},{"id":"l-4","name":"Quán cà phê"}]}}
function tagCheck_(ok,msg){if(!ok)throw {safe:msg||'Nhãn không hợp lệ.'}}
function cleanTags_(input){
 const ids=new Set()
 function group(list,required=false,category=false){
  tagCheck_(Array.isArray(list)&&list.length<=200&&(!required||list.length),'Cần ít nhất một thể loại và một đối tượng cho mỗi thể loại.')
  const names=new Set()
  return list.map(x=>{
   const id=x?.id,name=typeof x?.name==='string'?x.name.normalize('NFC').trim().replace(/\s+/g,' '):''
   const key=name.toLowerCase()
   tagCheck_(typeof id==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(id)&&!ids.has(id)&&name.length&&name.length<=60&&!names.has(key),'Tên trống, trùng hoặc dài quá 60 ký tự.')
   names.add(key);ids.add(id)
   return category?{id,name,subject:group(x.subject,true),style:group(x.style)}:{id,name}
  })
 }
 return {category:group(input.category,true,true),pose:group(input.pose),location:group(input.location)}
}
function photoTags_(tags,x){
 const cat=tags.category.find(c=>c.id===x?.category)
 tagCheck_(cat&&cat.subject.some(s=>s.id===x.subject),'Chọn một thể loại và đúng một đối tượng thuộc thể loại đó.')
 const out={category:cat.id,subject:x.subject}
 for(const k of ['style','pose','location']){
  const allowed=k==='style'?cat.style:tags[k],values=x[k]===undefined?[]:x[k]
  tagCheck_(Array.isArray(values)&&values.every(id=>allowed.some(t=>t.id===id)),'Nhãn không thuộc nhóm đã chọn.')
  out[k]=[...new Set(values)]
 }
 return out
}
function catalogView_(doc,owner){
 const photos=[],pending=[]
 for(const f of doc.files){
  if(f.absent)continue
  let tags
  try{tags=photoTags_(doc.tags,f.tags)}catch(e){if(owner)pending.push(f);continue}
  if(owner||!db.getProperty('hide:'+hash_(f.id)))photos.push({id:f.id,name:f.name,width:f.width,height:f.height,...tags})
 }
 return {rev:doc.rev,tags:doc.tags,photos,...(owner?{pending}:{})}
}
function catalogFolder_(){
 const folder=DriveApp.getFolderById(db.getProperty('root'))
 tagCheck_(!folder.isTrashed()&&folder.getSharingAccess()===DriveApp.Access.PRIVATE&&!folder.getEditors().length&&!folder.getViewers().length,'Cần thư mục sao lưu riêng tư.')
 return folder
}
function writeCatalog_(doc){
 const text=JSON.stringify(doc),file=catalogFolder_().createFile('PoseBook-catalog-'+doc.rev+'-'+Date.now()+'.json',text,MimeType.PLAIN_TEXT)
 tagCheck_(file.getSharingAccess()===DriveApp.Access.PRIVATE&&file.getBlob().getDataAsString()===text,'Không xác minh được bản lưu.')
 db.setProperty('catalogFile',file.getId())
}
function catalogRoute_(a,owner){
 const id=db.getProperty('catalogFile')
 if(!id){
  tagCheck_(a.op==='catalogRead'&&owner,'Chưa kích hoạt phân loại.')
  return {rev:0,tags:seedTags_(),photos:[],pending:[],preview:true}
 }
 const doc=JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString())
 if(a.op==='catalogRead'){if(owner&&a.refresh===true)refreshPhotos_(doc);return catalogView_(doc,owner)}
 tagCheck_(owner&&a.rev===doc.rev,'Dữ liệu đã thay đổi. Mở lại để tải bản mới.')
 if(a.op==='catalogLabels'){
  const next=cleanTags_(a.tags)
  for(const f of doc.files)if(f.tags)photoTags_(next,f.tags)
  doc.tags=next
 }else{
  tagCheck_(a.op==='catalogAssign'&&Array.isArray(a.changes)&&a.changes.length>0)
  const byId=new Map(doc.files.map(f=>[f.id,f]))
  for(const x of a.changes){
   const f=byId.get(x.id);tagCheck_(f,'Ảnh chưa có trong danh mục.')
   f.tags=photoTags_(doc.tags,x.tags)
  }
 }
 doc.rev++;writeCatalog_(doc);return catalogView_(doc,true)
}
// Only invoked manually in the private editor after owner approval. Never exposed by route_.
function backupAndInitializeCatalog_(){
 const lock=LockService.getScriptLock()
 lock.waitLock(15000)
 try{
  tagCheck_(!db.getProperty('catalogFile'),'Đã khởi tạo. Không ghi đè.')
  const source=DriveApp.getFolderById(db.getProperty('catalogSourceId'))
  tagCheck_(source.getId()!==db.getProperty('root')&&source.getSharingAccess()===DriveApp.Access.ANYONE_WITH_LINK)
  const vault=catalogFolder_().createFolder('PoseBook Backup '+new Date().toISOString())
  tagCheck_(vault.getSharingAccess()===DriveApp.Access.PRIVATE)
  const files=[],folders=[]
  function scan(dir,parent){
   folders.push({id:dir.getId(),name:dir.getName(),parent})
   const it=dir.getFiles()
   while(it.hasNext()){
    const f=it.next()
    if(f.isTrashed()||!f.getMimeType().startsWith('image/'))continue
    const copy=f.makeCopy(f.getId()+'-'+f.getName(),vault)
    tagCheck_(copy.getSize()===f.getSize()&&copy.getSharingAccess()===DriveApp.Access.PRIVATE)
    files.push({id:f.getId(),name:f.getName(),folder:dir.getId(),backup:copy.getId(),size:f.getSize(),hidden:!!db.getProperty('hide:'+hash_(f.getId()))})
   }
   const sub=dir.getFolders()
   while(sub.hasNext()){const child=sub.next();if(!child.isTrashed())scan(child,dir.getId())}
  }
  scan(source,null)
  tagCheck_(files.length>0,'Thư viện trống. Kiểm tra thư mục nguồn.')
  const json=JSON.stringify({folders,files,tags:seedTags_()})
  const manifest=vault.createFile('inventory.json',json,MimeType.PLAIN_TEXT)
  tagCheck_(manifest.getBlob().getDataAsString()===json)
  writeCatalog_({rev:1,tags:seedTags_(),files:files.map(({id,name})=>({id,name,tags:null})),backup:vault.getId()})
 }finally{lock.releaseLock()}
}
function refreshPhotos_(doc){
 const source=db.getProperty('catalogSourceId')
 if(!source)return
 const current=new Map(doc.files.map(x=>[x.id,x])),files=[]
 function walk(folder){
  if(folder.isTrashed())return
  const it=folder.getFiles()
  while(it.hasNext()){
   const f=it.next()
   if(f.isTrashed()||!(f.getMimeType().startsWith('image/')||/\.(heic|heif|avif|webp|png|bmp|gif|tiff?|jpe?g)$/i.test(f.getName())))continue
   const id=f.getId()
   files.push({...current.get(id),id,name:f.getName(),tags:current.get(id)?.tags||null,absent:false})
   current.delete(id)
  }
  const sub=folder.getFolders()
  while(sub.hasNext())walk(sub.next())
 }
 walk(DriveApp.getFolderById(source))
 for(const f of current.values())files.push({...f,absent:true})
 const order=(a,b)=>a.id.localeCompare(b.id)
 if(JSON.stringify(files.sort(order))!==JSON.stringify(doc.files.sort(order))){
  doc.files=files;doc.rev++;writeCatalog_(doc)
 }
}
