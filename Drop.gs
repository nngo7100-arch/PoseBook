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
function check_(ok,msg){if(!ok)throw {safe:msg||'Dữ liệu không hợp lệ.'}}
function name_(v){check_(typeof v==='string'&&v.trim().length&&v.length<=240&&!/[\x00-\x1f\/\\]/.test(v));return v.trim()}
function doPost(e){
 const lock=LockService.getScriptLock()
 let result
 try{
  check_(e.contentLength<6000000)
  const a=JSON.parse(e.postData.contents)
  check_(lock.tryLock(15000),'Đang bận, hãy thử lại.')
  result={data:route_(a)}
 }catch(err){result={error:err.safe||'Không thể thực hiện. Kiểm tra dung lượng Drive và thử lại.'}}
 finally{if(lock.hasLock())lock.releaseLock()}
 return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON)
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
 check_(typeof a.key==='string'&&/^[a-f0-9]{32,64}$/.test(a.key),'Mã không hợp lệ.')
 const h=hash_(a.key)
 if(h===db.getProperty('admin')){
  if(a.op==='issue'){
   const key=uuid_(),id=hash_(key)
   check_(Number.isSafeInteger(a.limit)&&a.limit>0&&a.limit<=107374182400&&Number.isSafeInteger(a.until)&&a.until>now)
   save_('k:'+id,{label:name_(a.label),until:a.until,limit:a.limit,used:0,count:0,folders:0,locked:false})
   return key
  }
  if(a.op==='toggle'){
   check_(typeof a.id==='string'&&/^[\w=-]{44}$/.test(a.id))
   const k=read_('k:'+a.id);check_(k);k.locked=!!a.locked;save_('k:'+a.id,k)
  }
  return db.getKeys().filter(x=>x.startsWith('k:')).map(x=>({...read_(x),id:x.slice(2)}))
 }
 const p='k:'+h,k=read_(p)
 check_(k&&!k.locked&&k.until>now,'Mã sai, đã khóa hoặc hết hạn.')
 if(a.op==='check')return k.limit-k.used
 if(a.op==='open'){
  check_(k.folders<30&&Number.isSafeInteger(a.total)&&a.total>0&&a.total<=k.limit-k.used&&Number.isInteger(a.count)&&a.count>0&&a.count<=500&&k.count+a.count<=2000,'Vượt giới hạn mã hoặc số file.')
  const root=DriveApp.getFolderById(db.getProperty('root'))
  check_(!root.isTrashed()&&root.getSharingAccess()===DriveApp.Access.PRIVATE)
  const f=root.createFolder(name_(a.name)),token=uuid_()
  k.used+=a.total;k.folders++;k.count+=a.count;save_(p,k)
  save_('u:'+token,{h,id:f.getId(),left:a.total,count:a.count})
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
   db.setProperty('v:'+share,u.id);u.share=share;save_(t,u)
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
