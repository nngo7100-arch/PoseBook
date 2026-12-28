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

