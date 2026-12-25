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
