import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const records={OWNER_EMAIL:'owner@example.org'}
const db={getProperty:k=>records[k],getProperties:()=>({...records}),
setProperties:p=>Object.assign(records,p),setProperty:(k,v)=>records[k]=v,deleteProperty:k=>delete records[k]}
const blob=b=>({getBytes:()=>Buffer.from(b),getDataAsString:()=>Buffer.from(b).toString()})
const ctx={PropertiesService:{getScriptProperties:()=>db},
LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
DriveApp:{Permission:{EDIT:'edit'}},
Utilities:{newBlob:blob,gzip:x=>blob(gzipSync(x.getBytes())),ungzip:x=>blob(gunzipSync(x.getBytes())),
base64Encode:b=>b.toString('base64'),base64Decode:s=>Buffer.from(s,'base64'),getUuid:randomUUID}}
runInNewContext(readFileSync('Code.gs','utf8'),ctx)
const owner=records.OWNER_EMAIL,member='member@example.org'
const folder={getAccess:mail=>mail===member?'edit':'none'}
const read=mail=>ctx.studioSync_('profile',{},mail,folder)
const save=p=>ctx.studioSync_('saveProfile',{rev:p.rev,profile:p},owner,folder)
const p=read(owner).me
p.fav=['test_photo_12']
p.shoots=[{id:'test_shoot_1',name:'Kỷ yếu',set:p.fav,done:p.fav,to:[member]}]
assert.equal(save(p),1)
assert.throws(()=>save(p),/máy khác/)
assert.equal(read(member).shared[0].name,'Kỷ yếu')
assert.equal(read(member).me.fav.length,0)
assert.equal(read('other@example.org').shared.length,0)
const next=read(owner).me
next.shoots[0].to=[]
save(next)
assert.equal(read(member).shared.length,0)
console.log('Profile isolation, sharing, revocation and concurrent edits passed.')
 
// Keep public and privileged actions isolated using an in-memory Drive.
{
  const { createHmac, createHash } = await import('node:crypto')
  const data = {root:'root'}
  const store = {
    getProperty: k => data[k] ?? null, getProperties: () => ({...data}),
    setProperty: (k,v) => data[k]=v, deleteProperty: k=>delete data[k]
  }
  const f = {
    getName:()=> 'fixture',getId:()=> 'root',createFile(){},createFolder:()=>f,
    getParents:()=>({next:()=>f}),isTrashed:()=>false,getSharingAccess:()=>1,
    setSharing(){},getUrl:()=> 'https://example.org'
  }
  const context = {
    DriveApp:{getFolderById:()=>f,Access:{PRIVATE:1},Permission:{}},
    PropertiesService:{getScriptProperties:()=>store},
    Utilities:{
      computeHmacSha256Signature:(s,k)=>Array.from(createHmac('sha256',k).update(s).digest()),
      computeDigest:(_,s)=>createHash('sha256').update(s).digest(),
      base64EncodeWebSafe:b=>Buffer.from(b).toString('base64').replaceAll('/','_').replaceAll('+','-'),
      base64Decode:s=>Buffer.from(s,'base64'),getUuid:randomUUID,DigestAlgorithm:{},
      newBlob:()=>({setName:()=>({setContentTypeFromExtension(){}})})
    }
  }
  runInNewContext(readFileSync('Drop.gs','utf8'),context)
  data.admin=randomUUID()
  data.signing=randomUUID()
  const ts=String(Date.now()+60000)
  const ticket=ts+'.'+context.Utilities.base64EncodeWebSafe(context.Utilities.computeHmacSha256Signature('pb-drop:'+ts,data.signing))
  const admin=(op,args={})=>context.route_({ticket,op,...args})
  const key=admin('issue',{label:'test',limit:4,until:Date.now()+50000})
  const guest=(op,args={})=>context.route_({key,op,...args})
  const id=admin('list')[0].id
  assert.equal(guest('info').left,4)
  assert.throws(()=>guest('list'))
  assert.throws(()=>guest('open',{total:5,count:1,name:'xyz'}))
  const token=guest('open',{total:3,count:1,name:'xyz'})
  assert.throws(()=>guest('finish',{token}))
  const send=()=>guest('chunk',{token,data:'YWJj',offset:0,size:3,name:'a.zip'})
  admin('toggle',{id,locked:true})
  assert.throws(send)
  admin('toggle',{id,locked:false})
  send()
  assert(guest('finish',{token}).share)
  assert.throws(send)
  assert.equal(admin('list')[0].received.length,1)
  assert.equal(admin('list')[0].code,key)
  assert.throws(()=>admin('list',{ticket:ticket+'x'}))
  const photo='fixture_photo_id'
  assert.throws(()=>guest('hidePhoto',{photo,hide:true}))
  assert.equal(admin('hidePhoto',{photo,hide:true}),true)
  assert.equal(admin('hidePhoto',{photo,hide:false}),false)
  assert(!Object.keys(data).some(k=>k.startsWith('hide:')))
  console.log('Drop access controls, quota, upload, history and visibility passed.')
}

{
 const ctx={PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='hide:hidden'?'1':null})},Utilities:{base64EncodeWebSafe:x=>x,computeDigest:(_,s)=>s,DigestAlgorithm:{}}}
 runInNewContext(readFileSync('Drop.gs','utf8'),ctx)
 const seed=ctx.seedTags_()
 assert.deepEqual(JSON.parse(JSON.stringify(seed)),JSON.parse(readFileSync('taxonomy.json')))
 const tags=ctx.cleanTags_(seed)
 let count=0
 for(const c of tags.category)for(const s of c.subject){
  const x={category:c.id,subject:s.id,style:c.style.map(t=>t.id),pose:['p-0','p-0'],location:['l-1']}
  assert.equal(ctx.photoTags_(tags,x).pose.length,1);count++
  for(const bad of [{category:''},{subject:[]},{subject:'other'},{style:['wrong']},{pose:'p-0'},{location:['p-0']}])assert.throws(()=>ctx.photoTags_(tags,{...x,...bad}))
 }
 assert.equal(count,20)
 const x={category:'ky-yeu',subject:'ky-yeu-s-1',style:['ky-yeu-t-2']}
 const doc={rev:1,tags,files:[{id:'a',tags:x},{id:'hidden',tags:x},{id:'b',tags:null},{id:'c',tags:{category:'cuoi',subject:x.subject}}]}
 assert.equal(ctx.catalogView_(doc,false).photos.length,1)
 assert(!('pending' in ctx.catalogView_(doc,false)))
 assert.equal(ctx.catalogView_(doc,true).pending.length,2)
 tags.category[0].name='Tên mới'
 assert.equal(ctx.catalogView_(doc,false).photos[0].id,'a')
 assert.throws(()=>ctx.cleanTags_({...tags,pose:[...tags.pose,tags.pose[0]]}))
 for(const op of ['catalogRead','catalogLabels','catalogAssign'])assert.throws(()=>ctx.route_({op}))
 console.log('Taxonomy, 20 subject pairs, stable IDs, validation, private queue and hidden items passed.')
}
{
 const map=new Map(),storage=new Map(),privateAccess='private'
 const props={getProperty:k=>map.get(k),setProperty:(k,v)=>map.set(k,v)}
 const it=arr=>({hasNext:()=>arr.length,next:()=>arr.shift()})
 const stub={getSharingAccess:()=>privateAccess,getEditors:()=>[],getViewers:()=>[],isTrashed:()=>false,
 createFile(name,s){const id=randomUUID(),file={getId:()=>id,getSharingAccess:()=>privateAccess,getBlob:()=>({getDataAsString:()=>s})};storage.set(id,file);return file},
 createFolder(){return this},getId:()=>'vault'}
 let size=0
 const fake={getId:()=>'img',getName:()=>'a.jpg',getMimeType:()=>'image/jpeg',isTrashed:()=>false,getSize:()=>12,makeCopy:()=>({...stub,getSize:()=>size})}
 const source={getId:()=>'source',getSharingAccess:()=>'public',getFiles:()=>it([fake]),getFolders:()=>it([]),getName:()=>'studio'}
 const ctx={PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},MimeType:{},DriveApp:{Access:{PRIVATE:privateAccess,ANYONE_WITH_LINK:'public'},getFolderById:id=>id==='source'?source:stub,getFileById:id=>storage.get(id)},Utilities:{computeDigest:(_,s)=>s,base64EncodeWebSafe:s=>s,DigestAlgorithm:{}}}
 runInNewContext(readFileSync('Drop.gs','utf8'),ctx)
 map.set('root','vault');map.set('catalogSourceId','source')
 assert.throws(()=>ctx.backupAndInitializeCatalog_())
 assert(!map.has('catalogFile'))
 size=12;ctx.backupAndInitializeCatalog_()
 assert.throws(()=>ctx.backupAndInitializeCatalog_())
 const before=map.get('catalogFile')
 assert.equal(ctx.catalogRoute_({op:'catalogRead'},true).pending.length,1)
 assert.equal(ctx.route_({op:'catalogPublic'}).photos.length,0)
 const cmd={op:'catalogAssign',rev:1,changes:[{id:'img',tags:{category:'ky-yeu',subject:'ky-yeu-s-1'}}]}
 ctx.catalogRoute_(cmd,true)
 assert.throws(()=>ctx.catalogRoute_(cmd,true))
 assert.equal(ctx.route_({op:'catalogPublic'}).photos[0].id,'img')
 assert.equal(JSON.parse(storage.get(before).getBlob().getDataAsString()).files[0].tags,null)
 const tags=ctx.seedTags_();tags.category.shift()
 assert.throws(()=>ctx.catalogRoute_({op:'catalogLabels',rev:2,tags},true))
 console.log('Simulated backup failure, initialization, rollback snapshot, stale revisions and label removal passed.')
}
