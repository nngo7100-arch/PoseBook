const $ = (s) => document.querySelector(s),
  icons = [
    "M3 10L12 3L21 10V21H15V14H9V21H3Z",
    "M20 20L16 16M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5",
    "M12 21L3 12C-2 5 7 0 12 7C17 0 26 5 21 12Z",
    "M2 7H7L9 4H15L17 7H22V20H2ZM16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13",
    "M3 6H6C11 6 13 18 18 18H21M18 15L21 18L18 21M3 18H6C11 18 13 6 18 6H21M18 3L21 6L18 9",
  ],
  icon = (i) => '<svg viewBox="0 0 24 24"><path d="' + icons[i] + '"/></svg>';
const d = document.querySelector("dialog");
const root = window.poseConfig.folder,
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

let state = { fav: [], set: [], done: [] },
  items = [],
  albums = [],
  page = 0,
  cat = "",
  q = "",
  list = [],
  slides = [],
  pos = 0,
  busy = false,
  msg = "",
  last = 0,
  x = 0,
  y = 0;

const norm = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d");
const library = () => items,
  get = (id) => library().find((p) => p.id === id),
  chosen = (k) => state[k].map(get).filter(Boolean);
const title = (p) => esc(p.path || 'Ảnh tạo dáng'),
  buttons = ["Studio", "Ảnh mẫu", "Đã lưu", "Buổi chụp"];
function picture(p, big = false) {
  return (
    '<span class="pic real"><img referrerpolicy="no-referrer" loading="' +
    (big ? "eager" : "lazy") +
    '" alt="' +
    title(p) +
    '" src="https://lh3.googleusercontent.com/d/' +
    p.id +
    "=w" +
    (big ? 1600 : 560) +
    '" onerror="retry(this,\'' +
    p.id +
    "')\"></span>"
  );
}
function retry(el, id) {
  if (!el.dataset.tried) {
    el.dataset.tried = 1;
    el.src = "https://drive.google.com/thumbnail?id=" + id + "&sz=w1200";
  } else el.parentNode.classList.add("bad");
}
const visibility=new Set(),photoHashes=new Map()
async function photoKey(id){
 if(!photoHashes.has(id)){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))
  photoHashes.set(id,btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_'))
 }
 return photoHashes.get(id)
}
let visibilityRev=0
async function readVisibility(){
 const start=visibilityRev
 if(location.origin!=='https://posebook-studio.pages.dev')return
 try{
  const r=await fetch('/drop-api',{method:'POST',body:JSON.stringify({op:'visibility'}),credentials:'omit',signal:AbortSignal.timeout(12000)})
  const {data}=await r.json()
  if(!Array.isArray(data)||start!==visibilityRev)return
  visibility.clear()
  data.forEach(key=>visibility.add(key))
  try{localStorage.pbVisibility=JSON.stringify(data)}catch{}
 }catch{}
}
try{JSON.parse(localStorage.pbVisibility||'[]').forEach(id=>visibility.add(id))}catch{}
let catalogTags=null
async function readCatalog(){
 const epoch=catalogEpoch
 last=Date.now();
 busy=true
 try{
  const r=await fetch('/drop-api',{method:'POST',body:JSON.stringify({op:'catalogPublic'}),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(18000)})
  const doc=(await r.json()).data
  if(epoch!==catalogEpoch)return
  const titles=new Map(doc.tags.category.map(c=>[c.id,c.name]))
  items=doc.photos.map(p=>({...p,path:titles.get(p.category),parents:[]}))
  catalogTags=doc.tags;indexCatalog();albums=[];cat='';last=Date.now();msg=''
 }catch{
  if(epoch!==catalogEpoch)return
  msg='Có lỗi khi tải thư viện. Vui lòng thử lại.'
 }finally{busy=false;if(!d.open)render()}
}
async function sync() {
  if(window.poseConfig.catalogMode===true){if(!busy){if(!desk.open)privateDoc=null;await Promise.all([readCatalog(),readVisibility()])}return}
  if (!root) {
    msg = "Chế độ phát triển · Cấu hình studio.json để hiển thị album.";
    statusText();
    return;
  }
  if (busy) return;
  busy = true;
  const hiddenRequest=readVisibility()
  last = Date.now();
  msg = "Đang cập nhật ảnh…";
  statusText();
  let rows = [],
    dirs = [],
    seen = new Set([root]),
    photos = new Set(),
    queue = [{ id: root, path: "", parents: [] }],
    errors = 0;
  async function scan(f) {
    try {
      let res = await fetch(
        "/albums/" + f.id + "?t=" + Math.floor(last / 10000),
        {
          cache: "no-store",
          credentials: "omit",
          signal: AbortSignal.timeout(18000),
        },
      );
      if (!res.ok) throw Error();
      let html = await res.text();
      if (
        !/flip-contents|flip-entry|empty folder|folder is empty|no files/i.test(
          html,
        )
      )
        throw Error();
      let template = document.createElement("template");
      template.innerHTML = html;
      for (let a of template.content.querySelectorAll("a[href]")) {
        let link = a.getAttribute("href"),
          m = link.match(/\/(folders|file\/d)\/([a-zA-Z0-9_-]{10,})/);
        if (!m) continue;
        let id = m[2],
          name = (a.querySelector(".flip-entry-title") || a).textContent.trim();
        if (m[1] === "folders") {
          if (seen.has(id)) continue;
          seen.add(id);
          let dir = {
            id,
            folderName: name,
            path: f.path ? f.path + " / " + name : name,
            parents: [...f.parents, id],
          };
          dirs.push(dir);
          queue.push(dir);
        } else if (
          !photos.has(id) &&
          (/\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?)$/i.test(name) ||
            a.querySelector("[class*=image]"))
        ) {
          photos.add(id);
          rows.push({
            id,
            name: name.replace(/\.[^.]+$/, ""),
            path: f.path || "Studio",
            parents: f.parents,
          });
        }
      }
    } catch {
      errors++;
    }
  }
  while (queue.length) await Promise.all(queue.splice(0, 4).map(scan));
  await Promise.all([hiddenRequest,...rows.map(p=>photoKey(p.id))])
  let sort = (a, b) =>
    a.path.localeCompare(b.path, "vi", { numeric: true }) ||
    Number(b.name === "cover") - Number(a.name === "cover") ||
    String(a.name).localeCompare(String(b.name), "vi", { numeric: true });
  if (!errors || dirs.length || rows.length) {
    items = rows.sort(sort);
    albums = dirs.sort(sort);
  }
  msg = errors
    ? "Có thư mục chưa đọc được. Hãy thử làm mới."
    : items.length +
      " ảnh · " +
      albums.length +
      " thư mục · Tự cập nhật mỗi 5 phút";
  busy = false;
  if (!d.open) {
    if (page === 0 && cat && !albums.some((a) => a.id === cat)) cat = "";
    render();
  }
}
function statusText() {

  if ($("#status")) $("#status").textContent = busy||msg.startsWith("Có thư")?msg:"";
}
let mail = "",
  rpc = null,
  shared = [],
  sharedIndex = -1,
  dirty = false,
  saving = false,
  loading = false,
  failed = "",
  stamp = 0;
function guestData() {
  try {
    let raw = JSON.parse(localStorage.poseGuest || "null");
    if (raw) return raw;
    let old = JSON.parse(localStorage.poseV1 || "{}"),
      valid = (k) => (old[k] || []).filter((i) => typeof i === "string"),
      id = crypto.randomUUID();
    return {
      fav: valid("fav"),
      active: id,
      shoots: valid("set").length
        ? [
            {
              id,
              name: "Buổi chụp cũ",
              set: valid("set"),
              done: valid("done"),
              to: [],
            },
          ]
        : [],
    };
  } catch {
    return { fav: [], active: "", shoots: [] };
  }
}
let profile = guestData();
const current = () =>
  profile.shoots.find((s) => s.id === profile.active) || profile.shoots[0];
function bind() {
  let s = current();
  state = { fav: profile.fav, set: s?.set || [], done: s?.done || [] };
}
bind();
function badge() {
  let el = $("#identity");
  if (!el) return;
  el.innerHTML = mail
    ? "<span>" +
      esc(mail) +
      " · " +
      esc(
        failed ||
          (dirty || saving
            ? "Đang lưu…"
            : loading
              ? "Đang đồng bộ…"
              : "Đã đồng bộ"),
      ) +
      '</span><button onclick="reloadProfile()">' +
      (failed ? "Tải lại" : "Đồng bộ") +
      "</button>" +
      (failed ? '<button onclick="flush()">Thử lưu lại</button>' : "")
    : '<span>Đang lưu trên thiết bị này</span><button onclick="loginProfile()">Đăng nhập</button>';
}
function save() {
  bind();
  if (!mail) {
    try {
      localStorage.poseGuest = JSON.stringify(profile);
    } catch {
      alert("Không lưu được trên thiết bị.");
    }
    return;
  }
  dirty = true;
  failed = "";
  stamp++;
  badge();
  flush();
}
async function flush() {
  if (!dirty || saving || !rpc) return;
  saving = true;
  badge();
  try {
    while (dirty) {
      let before = stamp,
        copy = JSON.parse(JSON.stringify(profile));
      profile.rev = await rpc("saveProfile", { profile: copy, rev: copy.rev });
      dirty = before !== stamp;
    }
    failed = "";
  } catch (err) {
    failed = "Chưa lưu · " + err.message;
  } finally {
    saving = false;
    badge();
  }
}
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
async function reloadProfile(force = false) {
  if (!rpc || saving || loading) return;
  if (dirty && !confirm("Tải lại sẽ bỏ các thay đổi chưa đồng bộ. Tiếp tục?"))
    return;
  const mark = stamp,
    request = rpc;
  loading = true;
  badge();
  try {
    let res = await request("profile");
    if (mark !== stamp || request !== rpc) return;
    profile = res.me;
    shared = res.shared;
    mail = res.mail;
    dirty = false;
    failed = "";
    sharedIndex = -1;
    bind();
    render();
  } catch (e) {
    if (force) throw e;
    failed = e.message;
  } finally {
    loading = false;
    badge();
  }
}
async function attachProfile(call) {
  rpc = call;
  await reloadProfile(true);
}
function disconnectProfile() {
  if (dirty || saving) {
    alert("Hãy lưu hoặc tải lại thay đổi trước khi ngắt kết nối.");
    return false;
  }
  rpc = null;
  stamp++;
  clearStudio();selectedLink=null;
  profile = guestData();
  mail = "";
  shared = [];
  sharedIndex = -1;
  failed = "";
  bind();
  render();
  return true;
}
function importGuest() {
  let src = guestData();
  if (
    !confirm(
      "Nhập ảnh yêu thích và buổi chụp trên máy này vào " +
        mail +
        "? Bản trên máy vẫn được giữ.",
    )
  )
    return;
  profile.fav = [...new Set([...profile.fav, ...src.fav])];
  for (let s of src.shoots)
    if (!profile.shoots.some((t) => t.id === s.id))
      profile.shoots.push({ ...s, to: [] });
  save();
  render();
}
function go(n, c = "", restore=false) {
  if(n===1)n=0
  sessionDetail=false
  page = n;
  if(n===4&&window.connectGoogle&&!mail)window.connectGoogle()
  if(n===4)dropMail=''
  const hash=['home','home','saved','sessions','studio'][n]
  if(!restore&&location.hash!=='#'+hash&&!(hash==='home'&&!location.hash))history.pushState(null,'','#'+hash)
  cat = c;typing=false
  const url=restore&&n===0?parseFilters(location.hash):{data:blank(),query:''}
  selectedTags=url.data;q=url.query
  sharedIndex = -1;
  render();
  scrollTo(0, 0);
}
async function createShoot(copy) {
  let name = (await askStudio("Tên buổi chụp", copy?.name || ""))
    ?.trim()
    .slice(0, 100);
  if (!name) return false;
  let id = crypto.randomUUID();
  profile.shoots.unshift({
    name,
    id,
    set: copy ? [...copy.set] : [],
    done: [],
    to: [],
  });
  profile.active = id;
  sharedIndex = -1;
  save();
  if(page===3)sessionDetail=true;
  if (!d.open) render();
  return true;
}
function chooseShoot(i) {
  profile.active = profile.shoots[i].id;
  sharedIndex = -1;
  save();
  sessionDetail=true;render();scrollTo(0,0);
}
async function renameShoot() {
  let s = current(),
    name = (await askStudio("Đổi tên buổi chụp", s.name))?.trim().slice(0, 100);
  if (name) {
    s.name = name;
    save();
    render();
  }
}
function removeShoot() {
  let s = current();
  if (
    confirm(
      "Xóa danh sách “" +
        s.name +
        "” và ngừng chia sẻ? Ảnh trên Drive vẫn được giữ.",
    )
  ) {
    profile.shoots = profile.shoots.filter((x) => x !== s);
    profile.active = current()?.id || "";
    save();
    render();
  }
}
async function shareShoot() {
  let s = current(),
    input = await askStudio(
      "Nhập email thành viên studio, cách nhau bằng dấu phẩy. Để trống để thu hồi tất cả. Người nhận chỉ xem danh sách, không nhận email thông báo.",
      s.to.join(", "),
    );
  if (input === null) return;
  let to = [
    ...new Set(
      input
        .toLowerCase()
        .split(/[,;\s]+/)
        .filter(Boolean),
    ),
  ];
  if (to.some((x) => x === mail || !/^\S+@\S+\.\S+$/.test(x)))
    return alert("Hãy nhập email của thành viên khác.");
  s.to = to;
  save();
  render();
}
async function toggle(k, p) {
  if (k === "set" && !current() && !(await createShoot())) return;
  let a = state[k],
    id = p.id;
  if (a.includes(id)) a.splice(a.indexOf(id), 1);
  else a.push(id);
  if (current())
    current().done = state.done.filter((i) => state.set.includes(i));
  save();
  if (d.open) view();
  else if(page===0||page===2)gallery();else render();
}
function shootPanel() {
  let s = current(),
    other = shared[sharedIndex];
  return (
    '<div class=row><h2>Buổi chụp</h2><button class="pill dark" onclick="createShoot()">＋ Tạo mới</button></div>' +
    (mail
      ? '<button class=minor onclick="importGuest()">Nhập dữ liệu từ máy này</button>'
      : "") +
    "<div class=chips>" +
    profile.shoots
      .map(
        (v, i) =>
          '<button class="' +
          (!other && v === s ? "activeChip" : "") +
          '" onclick="chooseShoot(' +
          i +
          ')">' +
          esc(v.name) +
          " · " +
          v.set.length +
          "</button>",
      )
      .join("") +
    "</div>" +
    (shared.length
      ? "<b>Được chia sẻ với tôi</b><div class=chips>" +
        shared
          .map(
            (v, i) =>
              '<button class="' +
              (v === other ? "activeChip" : "") +
              '" onclick="sharedIndex=' +
              i +
              ';render()">' +
              esc(v.name) +
              " · " +
              esc(v.author) +
              "</button>",
          )
          .join("") +
        "</div>"
      : "") +
    (other
      ? "<div class=boxS><h2>" +
        esc(other.name) +
        "</h2><p>Chỉ xem · " +
        esc(other.author) +
        '</p><button class="pill dark" onclick="createShoot(shared[sharedIndex])">Sao chép thành buổi chụp riêng</button></div>'
      : s
        ? "<div class=boxS><h2>" +
          esc(s.name) +
          "</h2><p>Đã chụp " +
          s.done.length +
          " / " +
          s.set.length +
          ' dáng</p><div class=controls><button onclick="go(0)">＋ Chọn dáng</button><button onclick="renameShoot()">Đổi tên</button>' +
          (mail ? '<button onclick="shareShoot()">Chia sẻ</button>' : "") +
          '<button onclick="removeShoot()">Xóa buổi chụp</button></div>' +
          (s.to.length
            ? "<p>Người xem đã chọn · " + s.to.map(esc).join(", ") + "</p>"
            : "") +
          "</div>"
        : "") +
    ((other || s)?.set.some(get)
      ? '<button class="mini flex" onclick="openAt(0)">Bắt đầu chụp <span>→</span></button>'
      : "")
  );
}
let sessionDetail=false,studioOwner=false,dropRows=[],dropMail='',dropError='',ticketsBusy=false,connectedBefore=false
const actions=$('#actions'),homeURL='https://posebook-studio.pages.dev',dropURL=homeURL+'/upload'
const glyph={...icons,4:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2'}
function uiButton(text,click,c='plain'){return '<button class="'+c+'" onclick="'+click+'">'+text+'</button>'}
function notify(text){
 const t=$('#toast')
 ;(d.open?d:document.body).appendChild(t)
 t.textContent=text;t.hidden=false
 clearTimeout(notify.timer);notify.timer=setTimeout(()=>t.hidden=true,2600)
}
function sheet(heading,body){
 actions.innerHTML='<div class="between"><h2>'+esc(heading)+'</h2>'+uiButton('Đóng','actions.close()')+'</div>'+body
 if(!actions.open)actions.showModal()
 actions.scrollTop=0
}
function selectForShoot(){
 const id=slides[pos].id
 sheet('Thêm vào buổi chụp',profile.shoots.map((s,i)=>uiButton(esc(s.name)+(s.set.includes(id)?' ✓':' ＋'),'putPose('+i+')','item')).join('')+uiButton('＋ Tạo buổi chụp mới','newForPose()','dark all'))
}
function putPose(i){
 const s=profile.shoots[i];if(!s)return
 profile.active=s.id;sharedIndex=-1
 if(!s.set.includes(slides[pos].id))s.set.push(slides[pos].id)
 save();actions.close();view();notify('Đã thêm vào '+s.name)
}
async function newForPose(){actions.close();if(await createShoot())putPose(0)}
function shootList(){
 const row=(s,i,sharedRow)=>{
  let p=s.set.map(get).find(Boolean)
  return uiButton((p?picture(p):'<span class="symbol">'+icon(3)+'</span>')+'<span class="grow"><strong>'+esc(s.name)+'</strong><small>'+(sharedRow?'Chia sẻ bởi '+esc(s.author):'Đã chụp '+s.done.length+' / '+s.set.length+' dáng')+'</small></span>›',sharedRow?'sharedIndex='+i+';sessionDetail=true;render()':'chooseShoot('+i+')','item')
 }
 return '<div class="between"><h1>Buổi chụp</h1>'+uiButton('＋ Tạo mới','createShoot()','pill dark')+'</div><p>Tập hợp các dáng cần chụp và đánh dấu khi đã chụp xong.</p>'+profile.shoots.map((s,i)=>row(s,i,false)).join('')+(shared.length?'<h2>Được chia sẻ</h2>'+shared.map((s,i)=>row(s,i,true)).join(''):'')+(mail?uiButton('Nhập dữ liệu từ máy này','importGuest()','minor'):'')
}
let guestView=false,privateDoc=null,fetching=null,catalogEpoch=0
const ownerUI=()=>!!(mail&&studioOwner&&!guestView)
const desk=$('#desk'),pen='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg>'
function ownerHeader(){
 const on=ownerUI()
 $('#quick').hidden=!on
 $('#visitor').hidden=on
 $('#quick').innerHTML=page===4?'Xem ảnh':'＋ Đăng ảnh'
 $('#quick').onclick=()=>page===4?go(0):startPost()
}
function asGuest(on){
 guestView=on
 if(on){privateDoc=null;catalogEpoch++;fetching=null;actions.close();desk.close()}
 go(on?0:4)
}
function publicFrom(doc){
 catalogEpoch++
 catalogTags=doc.tags
 items=doc.photos.filter(p=>!visibility.has(photoHashes.get(p.id))).map(p=>({...p,path:doc.tags.category.find(c=>c.id===p.category)?.name||'',parents:[]}))
 indexCatalog();last=Date.now();msg=''
}
async function acceptDoc(doc){
 const who=mail
 await Promise.all(doc.photos.map(p=>photoKey(p.id)))
 if(!ownerUI()||who!==mail)throw Error('Phiên quản lý đã đóng.')
 privateDoc=doc;publicFrom(doc)
}
async function libraryDoc(refresh=false){
 if(!ownerUI())throw Error('Vui lòng đăng nhập tài khoản chủ studio.')
 if(fetching)await fetching
 if(privateDoc&&!refresh)return privateDoc
 const who=mail
 const job=(async()=>{
  const [doc]=await Promise.all([dropAction('catalogRead',{refresh}),readVisibility()])
  if(who!==mail||!ownerUI())throw Error('Phiên đã đóng.')
  await acceptDoc(doc)
  return doc
 })()
 fetching=job
 try{return await job}finally{if(job===fetching)fetching=null}
}
function libraryRows(){
 const box=$('#libraryRows')
 if(!box||!ownerUI())return
 const tags=privateDoc?.tags||catalogTags
 const total=privateDoc?privateDoc.photos.length+privateDoc.pending.length:'…'
 const albumIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="m4 18 5-4 3 2 4-5 5 6"/></svg>'
 const row=(key,name,count,ic)=>'<button class="libRow" onclick="showGroup(\''+key+'\')"><span class="libIcon">'+(ic===2?albumIcon:icon(ic))+'</span><span>'+esc(name)+'</span><b>'+count+'</b><span aria-hidden="true">›</span></button>'
 box.innerHTML=row('all','Tất cả ảnh',total,0)+row('pending','Chưa phân loại',privateDoc?.pending.length??'…',3)+'<div class="between groupTitle"><h2>Thể loại</h2>'+uiButton('＋ Thêm','newCat()','pale')+'</div>'+(tags?.category||[]).map(c=>row(c.id,c.name,(privateDoc?.photos||items).filter(p=>p.category===c.id).length,2)).join('')+'<div class="between">'+uiButton('Sửa danh sách nhãn','manageLabels()','minor')+uiButton('Cập nhật từ Drive','pullDrive(true)','minor')+'</div><small id="pullInfo" role="status"></small>'
}
async function pullDrive(force=false){
 libraryRows()
 if(!ownerUI()||(!force&&privateDoc))return
 if($('#pullInfo'))$('#pullInfo').textContent='Đang đọc thư viện…'
 try{await libraryDoc(force);libraryRows();if(force&&$('#pullInfo'))$('#pullInfo').textContent='Đã cập nhật từ Drive.'}
 catch(e){if($('#pullInfo'))$('#pullInfo').textContent=e.message}
}
let deskBusy=false,deskSeq=0,draftPost=null,deskGroup=null
function clearDraft(){draftPost?.queue.forEach(x=>URL.revokeObjectURL(x.url));draftPost=null}
desk.oncancel=e=>{if(deskBusy)e.preventDefault()}
desk.addEventListener('close',()=>{if(!desk.open){clearDraft();deskSeq++;deskGroup=null}})
function closeDesk(){if(deskBusy)return;desk.close();render()}
function panelHTML(name,content){
 desk.innerHTML='<div class="between deskTitle"><h2>'+esc(name)+'</h2>'+uiButton('Đóng','closeDesk()','pale')+'</div>'+content
 if(!desk.open)desk.showModal()
}
async function showGroup(k){
 if(!ownerUI()||deskBusy)return
 clearDraft();deskGroup=k
 const seq=++deskSeq
 panelHTML('Thư viện','<p>Đang mở ảnh…</p>')
 try{
 const doc=await libraryDoc()
 if(seq!==deskSeq||!desk.open)return
 const category=doc.tags.category.find(c=>c.id===k)
 const photos=k==='all'?[...doc.pending,...doc.photos]:k==='pending'?doc.pending:doc.photos.filter(p=>p.category===k)
 panelHTML(category?.name||(k==='all'?'Tất cả ảnh':'Chưa phân loại'),uiButton('＋ Đăng ảnh','startPost(null,\''+(category?.id||'')+'\')','dark all')+(photos.length?'<p>Chọn ảnh để sửa thông tin hoặc ẩn khỏi thư viện.</p><div class="libGrid">'+photos.map(p=>'<button onclick="startPost(\''+p.id+'\')" class="miniPhoto">'+picture(p)+'<span>'+esc(doc.tags.category.find(c=>c.id===p.category)?.name||'Phân loại ngay')+(visibility.has(photoHashes.get(p.id))?' · Ẩn':'')+'</span></button>').join('')+'</div>':'<p>'+(k==='pending'?'Đã phân loại hết ảnh.':'Chưa có ảnh trong mục này.')+'</p>'))
 desk.scrollTop=0
 }catch(e){if(seq===deskSeq)panelHTML('Thư viện','<p>'+esc(e.message)+'</p>')}
}
function newCat(inPost=false){
 if(!ownerUI()||deskBusy)return
 const dialog=$('#newCategory')
 dialog.querySelector('form').reset()
 $('#catError').textContent=''
 dialog.showModal()
 $('#catName').focus()
 dialog.querySelector('form').onsubmit=async e=>{
  e.preventDefault()
  const name=$('#catName').value.trim(),type=$('#catDefault').value
  if(!name)return
  const field=dialog.querySelector('fieldset')
  field.disabled=true;dialog.oncancel=e=>e.preventDefault()
  $('#catError').textContent='Đang lưu…'
  try{
   const doc=await libraryDoc()
   if(inPost&&draftPost.existing&&draftPost.rev!==doc.rev)throw Error("Thư viện đã thay đổi. Hãy mở lại ảnh.")
   if(doc.tags.category.some(c=>norm(c.name)===norm(name)))throw Error('Đã có thể loại này. Hãy nhập tên khác.')
   const id='c-'+crypto.randomUUID(),list=type==='people'?['Nam','Nữ','Đôi','Nhóm','Gia đình','Khác']:['Bé','Cá nhân','Cặp đôi','Nhóm','Gia đình','Khác']
   const category={id,name,subject:list.map((name,i)=>({name,id:id+'-s'+i})),style:[]}
   const tags={...doc.tags,category:[...doc.tags.category,category]}
   const updated=await dropAction('catalogLabels',{tags,rev:doc.rev})
   await acceptDoc(updated);dialog.close()
   if(inPost&&draftPost){draftPost.rev=updated.rev;postCategory(id)}
   else if(page===4){libraryRows();await showGroup(id)}
   else{selectedTags=blank();selectedTags.category=[id];q='';commitFilters();$('#facets .category [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'})}
  }catch(e){privateDoc=null;$('#catError').textContent=e.message}
  finally{field.disabled=false;dialog.oncancel=null}
 }
}
function editAt(i){startPost(list[i].id)}
async function startPost(id=null,catId=selectedTags.category[0]||''){
 if(!ownerUI()||deskBusy)return
 clearDraft()
 const seq=++deskSeq
 panelHTML(id?'Sửa ảnh':'Đăng ảnh','<p>Đang lấy danh sách thể loại…</p>')
 try{
 const doc=await libraryDoc()
 if(seq!==deskSeq||!desk.open)return
 const existing=id&&[...doc.photos,...doc.pending].find(p=>p.id===id)
 if(id&&!existing)throw Error('Ảnh đã thay đổi. Hãy cập nhật lại từ Drive.')
 if(id)await photoKey(id)
 const tags={category:existing?.category||catId,subject:existing?.subject||'',style:existing?.style||[],pose:existing?.pose||[],location:existing?.location||[]}
 if(!id&&catId&&selectedTags.category.includes(catId)){
  if(selectedTags.subject.length===1)tags.subject=selectedTags.subject[0]
  for(const k of ['style','pose','location']) tags[k]=selectedTags[k].slice()
 }
 draftPost={existing,queue:[],tags,rev:doc.rev,hidden:id&&visibility.has(photoHashes.get(id)),schema:doc.tags}
 drawPost();desk.scrollTop=0
 }catch(e){if(seq===deskSeq)panelHTML('Thư viện','<p>'+esc(e.message)+'</p>')}
}
function postCategory(id){
 const p=draftPost
 if(p.tags.category!==id){p.tags.category=id;p.tags.subject='';p.tags.style=[]}
 if(privateDoc)p.schema=privateDoc.tags
 drawPost()
}
function postPick(k,id){
 const t=draftPost.tags
 if(k==='category')return postCategory(id)
 if(k==='subject')t[k]=id
 else t[k]=t[k].includes(id)?t[k].filter(x=>x!==id):[...t[k],id]
 drawPost()
}
function postFiles(input){
 const p=draftPost
 if(!input.files.length)return
 p.queue.forEach(f=>URL.revokeObjectURL(f.url))
 p.queue=Array.from(input.files,file=>({file,url:URL.createObjectURL(file)}));drawPost()
}
function drawPost(){
 const p=draftPost,t=p.tags,category=p.schema.category.find(c=>c.id===t.category)
 const open=desk.querySelector('details')?.open,scroll=desk.scrollTop
 const chips=(k,list)=>'<div class="options">'+list.map(x=>'<button type="button" aria-pressed="'+(Array.isArray(t[k])?t[k].includes(x.id):t[k]===x.id)+'" onclick="postPick(\''+k+'\',\''+x.id+'\')">'+esc(x.name)+'</button>').join('')+'</div>'
 const fileBlock=p.existing?'<div class="editing">'+picture(p.existing)+'</div>':'<label class="pickArea">'+(p.queue.length?'Chọn lại ảnh':'＋ Chọn ảnh từ thiết bị')+'<input type="file" accept="image/*" multiple onchange="postFiles(this)"></label><small>Chọn một hoặc nhiều ảnh cùng chủ đề. Ảnh sẽ được đăng công khai.</small><div class="thumbList">'+p.queue.slice(0,10).map(f=>'<img alt="" src="'+f.url+'">').join('')+'</div>'
 const reason=!p.existing&&!p.queue.length?'Chọn ảnh để bắt đầu':!category?'Chọn một thể loại':!t.subject?'Chọn người trong ảnh':''
 panelHTML(p.existing?'Sửa ảnh':'Đăng ảnh',(deskGroup?uiButton('← Quay lại danh sách','showGroup(deskGroup)','minor'):'')+'<fieldset>'+fileBlock+'<div class="between"><h3>Thể loại</h3>'+uiButton('＋ Thêm','newCat(true)','pale')+'</div>'+chips('category',p.schema.category)+(category?'<h3>Ai trong ảnh?</h3>'+chips('subject',category.subject)+'<details '+(open?'open':'')+'><summary>Thêm thông tin (tùy chọn)</summary>'+['style','pose','location'].map(k=>{const opts=k==='style'?category.style:p.schema[k];return opts.length?'<h4>'+labels[k]+'</h4>'+chips(k,opts):''}).join('')+'</details>':'')+'<div class="postFoot"><small role="status" id="postStatus">'+(reason||'Lưu vào '+esc(category?.name||''))+'</small><button class="dark all" id="postCommit" onclick="savePost()" '+(reason?'disabled':'')+'>'+(p.existing?'Lưu thay đổi':p.queue.length?'Đăng '+p.queue.length+' ảnh':'Đăng ảnh')+'</button></div>'+(p.existing?uiButton(p.hidden?'Hiện lại cho khách':'Ẩn khỏi thư viện khách','savePost(true)','minor all'):'')+'</fieldset>')
 desk.scrollTop=scroll
}
async function savePost(hide=false){
 const p=draftPost
 if(!ownerUI()||deskBusy||!p||(!hide&&(!p.tags.subject||!p.tags.category)))return
 if(!p.existing&&!p.queue.length)return
 const note=$('#postStatus')
 deskBusy=true;desk.querySelectorAll('button,fieldset').forEach(b=>b.disabled=true)
 let message='',done=false
 try{
 if(hide){
  await dropAction('hidePhoto',{photo:p.existing.id,hide:!p.hidden})
  visibilityRev++
  const key=await photoKey(p.existing.id)
  if(p.hidden)visibility.delete(key);else visibility.add(key)
  try{localStorage.pbVisibility=JSON.stringify([...visibility])}catch{}
  publicFrom(await libraryDoc());done=true;message=p.hidden?'Đã hiện lại ảnh':'Đã ẩn ảnh'
 }else{
  let doc=await libraryDoc(),failures=[]
  if(doc.rev!==p.rev&&p.existing)throw Error('Dữ liệu đã đổi. Đóng và mở lại ảnh trước khi sửa.')
  if(!p.existing){
   for(const [index,entry] of p.queue.entries()){
    if(entry.id)continue
    note.textContent='Đang tải ảnh '+(index+1)+' / '+p.queue.length+' lên Drive…'
    try{const data=await window.prepareJPEG(entry.file)
     entry.id=await rpc('upload',{data,dir:root,name:entry.file.name.replace(/\.[^.]+$/,'').slice(0,170)+'.jpg'})
    }catch(e){failures.push(entry.file.name+': '+e.message)}
   }
   if(!p.queue.some(x=>x.id))throw Error(failures.join(' · '))
   note.textContent='Đang cập nhật thư viện…'
   doc=await libraryDoc(true)
  }
  const changes=(p.existing?[p.existing]:p.queue.filter(x=>x.id)).map(f=>({id:f.id,tags:p.tags}))
  const result=await dropAction('catalogAssign',{rev:doc.rev,changes})
  await acceptDoc(result)
  if(failures.length){
   p.queue.filter(x=>x.id).forEach(x=>URL.revokeObjectURL(x.url));p.queue=p.queue.filter(x=>!x.id);p.rev=result.rev
   message='Đã đăng '+changes.length+' ảnh. Thử lại các ảnh lỗi: '+failures.join(' · ')
  }else{
   done=true;message=p.existing?'Đã lưu thay đổi':'Đã đăng '+changes.length+' ảnh'
   if(!p.hidden){selectedTags=blank();selectedTags.category=[p.tags.category];q='';typing=false;history.pushState(null,'',searchUrl(selectedTags,q));page=0}
  }
 }
 }catch(e){privateDoc=null;message=(p.queue.some(x=>x.id)?'Đã có ảnh trên Drive. Thử lưu nhãn lại. ':'')+e.message}
 finally{
  deskBusy=false
  if(done){desk.close();render();scrollTo(0,0);notify(message)}
  else{drawPost();$('#postStatus').textContent=message;$('#postStatus').scrollIntoView({block:'nearest'})}
 }
}

function studioPage(){
 if(guestView)return '<h1>Chế độ khách</h1><p>Bạn đang xem giao diện dành cho khách trên tài khoản của mình.</p>'+uiButton('Trở lại quản lý','asGuest(false)','dark all')
 const content='<div class="between"><h1>Quản lý</h1>'+(ownerUI()?uiButton('Xem như khách','asGuest(true)','minor'):'')+'</div>'
 if(!mail)return content+'<section class="boxS"><h2>Đăng nhập Studio</h2><p>Dùng tài khoản Google của chủ studio hoặc thành viên được mời để quản lý ảnh và album.</p>'+uiButton('Đăng nhập bằng Google','loginProfile()','dark all')+'<small id="loginInfo">Khách xem ảnh hoặc gửi file không cần đăng nhập.</small></section><a class="item" href="/upload">Gửi file cho studio →</a><details class="settings"><summary>Quản trị bằng mã</summary><a class="minor" href="/upload#admin">Mở quản trị Drop</a></details>'
 const photos=ownerUI()?uiButton('＋ Đăng ảnh mới','startPost()','dark all')+'<section id="libraryRows"></section>':uiButton('Mở thư viện được chia sẻ','loginProfile()','item')
 const drop=studioOwner?'<details class="settings"><summary>Nhận file từ khách</summary><p>Gửi link để khách tải file gốc lên Drive của bạn.</p>'+uiButton('＋ Tạo link nhận file','newInvite()','dark all')+'<details class="settings"><summary>Link và file đã nhận</summary>'+uiButton('Làm mới','loadLinks()','minor')+'<div id="receipts"></div></details></details>':''
 return content+photos+drop+'<details class="settings"><summary>Tài khoản và đồng bộ</summary><button class="minor" onclick="loginProfile()">Công cụ Drive và thành viên</button><div id="identity"></div><a class="minor" href="/upload#admin">Quản trị Drop bằng mã</a>'+uiButton('Đăng xuất',"document.getElementById('logoutStudio').click()",'minor')+'</details>'
}
function displayLinks(){
 const box=$('#receipts');if(!box)return
 box.innerHTML=(ticketsBusy?'<p>Đang lấy danh sách…</p>':'')+(dropError?'<p role="alert">'+esc(dropError)+'</p>':'')+(dropRows.length?dropRows.map((k,i)=>uiButton('<span class="symbol">'+icon(3)+'</span><span class="grow"><strong>'+esc(k.label)+'</strong><small>'+keyStatus(k)+' · '+(k.received||[]).length+' thư mục đã nhận</small></span>›','linkInfo('+i+')','item')).join(''):!ticketsBusy&&!dropError?'<p>Chưa có link. Tạo link đầu tiên cho khách ở trên.</p>':'')
}
function keyStatus(k){return k.locked?'Đã khóa':k.until<=Date.now()?'Hết hạn':k.used>=k.limit?'Hết dung lượng':'Đang nhận'}
async function dropAction(op,params={}){
 const who=mail,channel=rpc
  if(!studioOwner||!channel||!who)throw Error('Chỉ chủ studio có quyền thực hiện thao tác này.')
 const ticket=await channel('dropTicket')
 if(!who||who!==mail||channel!==rpc||typeof ticket!=='string'||!ticket)throw Error('Hãy kết nối lại Studio.')
 const res=await fetch('/drop-api',{method:'POST',body:JSON.stringify({op,ticket,...params}),credentials:'omit',cache:'no-store'})
 if(!res.ok)throw Error('Không kết nối được Drop. Vui lòng thử lại.')
 const data=await res.json()
 if(data.error)throw Error(data.error)
 if(who!==mail||channel!==rpc)throw Error('Phiên đã đóng.')
 return data.data
}
async function loadLinks(){
 if(ticketsBusy||!studioOwner||!mail)return
 ticketsBusy=true;dropError='';displayLinks()
 try{const rows=await dropAction('list');dropRows=rows.reverse();dropMail=mail
  if(actions.open&&selectedLink&&$('#showCode')){
   const match=rows.find(r=>r.code===selectedLink.code)
   if(match)showLink(match)
  }
 }
 catch(e){dropError=e.message}
 finally{ticketsBusy=false;displayLinks()}
}
function clearStudio(){
 guestView=false;privateDoc=null;fetching=null;catalogEpoch++;desk.close();$('#newCategory').close()
 studioOwner=false;dropRows=[];dropMail='';dropError='';actions.close();actions.replaceChildren()
}
function newInvite(){
 const dt=new Date(Date.now()+604800000)
 sheet('Tạo link nhận file','<p>Mỗi lần khách gửi sẽ tạo một thư mục riêng trên Drive.</p><form id="newInvite"><label>Tên thư mục<input name="label" required maxlength="80" pattern="[^/]+" placeholder="Ví dụ: Lễ cưới An và Minh"></label><label>Nhận file đến<input type="datetime-local" name="until" required value="'+new Date(+dt-dt.getTimezoneOffset()*60000).toISOString().slice(0,16)+'"></label><label>Dung lượng tối đa (GiB)<input type="number" name="quota" required min="0.01" max="100" step="0.01" value="1"></label><p>Chỉ gửi link cho người bạn tin tưởng. Người có link nhận file có thể dùng hạn mức này.</p><button class="dark all">Tạo link</button><p role="alert"></p></form>')
 $('#newInvite').onsubmit=async e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('button'),v=new FormData(f)
  const label=v.get('label').trim(),until=+new Date(v.get('until')),limit=Math.round(Number(v.get('quota'))*1073741824)
  if(!label||!(until>Date.now())){f.querySelector('[role=alert]').textContent='Nhập tên và thời gian trong tương lai.';return}
  b.disabled=true;b.textContent='Đang tạo…'
  try{
   const code=await dropAction('issue',{label,limit,until})
   if(typeof code!=='string')throw Error('Không tạo được link.')
   if(actions.open&&f.isConnected)showLink({code,label,limit,until,used:0,received:[]})
   await loadLinks()
  }catch(err){b.disabled=false;b.textContent='Tạo link';f.querySelector('[role=alert]').textContent=err.message}
 }
}
let selectedLink
function linkInfo(i){showLink(dropRows[i])}
function showLink(k){
 selectedLink=k
 const send=dropURL+'#send='+k.code
 const invite=k.code&&keyStatus(k)==='Đang nhận'
 sheet(k.label,'<p>'+keyStatus(k)+' · Đến '+new Date(k.until).toLocaleString('vi')+'<br>Đã dùng '+(k.used/1073741824).toLocaleString('vi',{maximumFractionDigits:3})+' / '+(k.limit/1073741824).toLocaleString('vi',{maximumFractionDigits:2})+' GiB</p>'+
 (invite?uiButton('Sao chép link gửi khách','copyInvite(this,true)','all dark')+'<a class="all light" target="_blank" rel="noopener" href="'+esc(send)+'">Xem như khách ↗</a><label>Mã gửi file<input readonly id="showCode" value="'+esc(k.code)+'"></label>'+uiButton('Sao chép mã','copyInvite(this,false)','minor'):!k.code&&keyStatus(k)==='Đang nhận'?'<p>Mã cũ vẫn dùng được. Nếu đã mất mã, hãy tạo link mới.</p>':'')+
 (k.until>Date.now()&&k.id?uiButton(k.locked?'Mở lại link':'Khóa nhận file','changeLock(this)','all light'):'')+'<small>Khóa nhận file không thu hồi link xem đã gửi.</small><h2>Thư mục đã nhận</h2>'+
 ((k.received||[]).map(r=>'<a class="item" target="_blank" rel="noopener" href="'+dropURL+'#view='+esc(r.share)+'">'+esc(r.name)+(r.count?' · '+r.count+' file':'')+' ↗</a>').join('')||'<p>Chưa có file.</p>'))
}
async function copyInvite(b,asLink){
 const value=(asLink?dropURL+'#send=':'')+selectedLink.code
 try{await navigator.clipboard.writeText(value);b.textContent='Đã sao chép'}catch{let field=document.createElement('input');field.readOnly=true;field.value=value;b.after(field);field.select()}
}
async function changeLock(b){
 const k=selectedLink;b.disabled=true
 try{
 const rows=await dropAction('toggle',{id:k.id,locked:!k.locked})
 dropRows=rows.reverse();displayLinks()
 if(b.isConnected)showLink(rows.find(x=>x.id===k.id))
 }catch(e){b.disabled=false;b.textContent=e.message}
}
function render(){
 ownerHeader()
 document.body.dataset.page=page
 const focus=document.activeElement?.id==='query',cursor=focus?$('#query').selectionStart:0
 const nav=[0,2,3,4]
 $('nav').innerHTML=['Khám phá','Đã lưu','Buổi chụp',guestView?'Tài khoản':'Quản lý'].map((name,i)=>{
 const n=nav[i],active=page===n
 return '<button '+(active?'class="active" aria-current="page"':'')+' onclick="go('+n+')"><span><svg viewBox="0 0 24 24"><path d="'+glyph[n]+'"/></svg></span>'+name+'</button>'
 }).join('')
 let body=''
 if(page===0){
 body='<h1>Tìm dáng chụp</h1><label class="find">'+icon(1)+'<input id="query" type="search" placeholder="Tìm áo dài, tựa vai, dạo biển…" aria-label="Tìm dáng" oninput="queryChange(this.value)" onblur="typing=false"></label><section id="facets"></section><div id="status" role="status"></div>'
 }else if(page===2)body='<h1>Dáng đã lưu</h1><p>Mở ảnh để thêm vào buổi chụp.</p>'
 else if(page===3)body=sessionDetail&&(current()||sharedIndex>=0)?uiButton('← Buổi chụp','sessionDetail=false;sharedIndex=-1;render()','minor')+shootPanel():shootList()
 else body=studioPage()
 $('main').innerHTML=body+(page===4||page===3&&!sessionDetail?'':'<div id="gallery"></div>')
 if(page===4){
  if(guestView)return
  badge();displayLinks();if(ownerUI())pullDrive()
  if(studioOwner&&mail&&dropMail!==mail&&!dropError)loadLinks()
  return
 }
 if(page===0){$('#query').value=q;if(focus){$('#query').focus();$('#query').setSelectionRange(cursor,cursor)}}
 statusText();gallery()
}
const groups=['category','subject','style','pose','location']
const labels={category:'Thể loại',subject:'Đối tượng',style:'Phong cách',pose:'Tư thế',location:'Bối cảnh'}
const blank=()=>Object.fromEntries(groups.map(k=>[k,[]]))
let selectedTags=blank(),tagNames=new Map(),typing=false
function parseFilters(hash){
 const params=new URLSearchParams(hash.split('?')[1]||''),data=blank()
 for(const k of groups)data[k]=[...new Set(params.getAll(k).filter(id=>/^[a-z][a-z0-9-]{0,63}$/.test(id)))].slice(0,k==='category'?1:200)
 return {data,query:params.get('q')||''}
}
function searchUrl(data,query){
 const p=new URLSearchParams()
 for(const k of groups)for(const id of data[k])p.append(k,id)
 if(query)p.set('q',query)
 return '#home'+(p.size?'?'+p:'')
}
function photoTerms(p,names){
 return norm([p.name,...groups.flatMap(k=>[p[k]].flat().map(id=>names.get(id)))].join(' '))
}
function matches(p,filters,query,skip=''){
 if(query&&!p.terms.includes(query))return false
 return groups.every(k=>k===skip||(skip==='category'&&(k==='subject'||k==='style'))||!filters[k].length||filters[k].some(id=>Array.isArray(p[k])?p[k].includes(id):id===p[k]))
}
function indexCatalog(){
 tagNames=new Map()
 for(const c of catalogTags.category)for(const t of [c,...c.subject,...c.style])tagNames.set(t.id,t.name)
 for(const t of [...catalogTags.pose,...catalogTags.location])tagNames.set(t.id,t.name)
 for(const p of items)p.terms=photoTerms(p,tagNames)
}
function groupOptions(k){
 const c=catalogTags?.category.find(x=>x.id===selectedTags.category[0])
 return (k==='style'||k==='subject'?c?.[k]:catalogTags?.[k])||[]
}
function facet(k){
 const subset=items.filter(p=>matches(p,selectedTags,norm(q.trim()),k))
 const all=k==='category'?'<button data-key="category" data-id="" aria-pressed="'+(!selectedTags.category.length)+'">Tất cả <small>'+subset.length+'</small></button>':''
 let counts=new Map()
 for(const p of subset)for(const id of [p[k]].flat())counts.set(id,(counts.get(id)||0)+1)
 const choices=groupOptions(k).filter(t=>counts.has(t.id)||(k==='category'&&ownerUI()&&!q)).map(t=>'<button data-key="'+k+'" data-id="'+t.id+'" aria-pressed="'+selectedTags[k].includes(t.id)+'">'+esc(t.name)+' <small>'+(counts.get(t.id)||0)+'</small></button>').join('')
 return choices||all?'<div class="facet '+k+'" role="group" aria-label="'+labels[k]+'">'+all+choices+'</div>':''
}
function filterControls(){
 const f=$('#facets')
 if(!f)return
 const active=groups.flatMap(k=>selectedTags[k].map(id=>'<button data-key="'+k+'" data-id="'+id+'" data-remove="true" aria-label="Bỏ '+esc(tagNames.get(id)||id)+'">'+esc(tagNames.get(id)||id)+' ×</button>'))
 if(q)active.unshift('<button data-key="q" aria-label="Bỏ từ khóa">'+esc(q)+' ×</button>')
 const extra=selectedTags.pose.length+selectedTags.location.length
 f.innerHTML='<div class="catRail">'+facet('category')+(ownerUI()?'<button aria-label="Thêm thể loại" class="createCat" onclick="newCat()">＋</button>':'')+'</div>'+facet('subject')+facet('style')+'<div class="resultBar"><span role="status">'+(busy&&!items.length?'Đang tải…':list.length+' ảnh')+'</span><button id="moreTags" aria-haspopup="dialog" onclick="openFilters()">Bộ lọc'+(extra?' ('+extra+')':'')+' ▾</button></div>'+(active.length?'<div class="applied">'+active.join('')+'<button data-key="clear">Xóa bộ lọc</button></div>':'')
 const rail=f.querySelector('.category'),chosen=rail?.querySelector('[aria-pressed=true]')
 if(chosen&&rail)rail.scrollLeft=Math.max(0,chosen.offsetLeft-rail.offsetLeft-rail.clientWidth/2+chosen.offsetWidth/2)
 const dlg=$('#filterDialog')
 if(dlg?.open)drawExtra()
}
function drawExtra(){
 const pose=facet('pose'),place=facet('location')
 $('#extraChoices').innerHTML=(pose?'<h3>Tư thế</h3>'+pose:'')+(place?'<h3>Bối cảnh</h3>'+place:'')+(!pose&&!place?'<p>Không có lựa chọn phù hợp. Thử bỏ bớt bộ lọc.</p>':'')+'<div class="resultBar"><button data-key="clear">Xóa bộ lọc</button><button class="dark" onclick="this.closest(\'dialog\').close()">Xem '+list.length+' ảnh</button></div>'
}
function openFilters(){
 const dlg=$('#filterDialog')
 const r=$('#moreTags').getBoundingClientRect()
 dlg.style.setProperty('--anchor',Math.min(r.bottom+6,innerHeight-260)+'px')
 dlg.style.setProperty('--edge',Math.max(16,innerWidth-r.right)+'px')
 drawExtra();dlg.showModal()
}
function commitFilters(replace=false){
 const url=searchUrl(selectedTags,q)
 if(location.hash!==url)history[replace?'replaceState':'pushState'](null,'',url)
 if($('#query').value!==q)$('#query').value=q
 gallery()
}
function queryChange(value){
 q=value;commitFilters(typing);typing=true
}
document.addEventListener('click',event=>{
 const b=event.target.closest('#facets button[data-key],#filterDialog button[data-key]')
 if(!b)return
 const {key:k,id,remove}=b.dataset,within=b.closest('dialog')||$('#facets')
 typing=false
 if(k==='clear'){selectedTags=blank();q=''}
 else if(k==='q')q=''
 else if(k==='category'){
   if(remove||selectedTags.category[0]!==id){selectedTags.category=!remove&&id?[id]:[];selectedTags.subject=[];selectedTags.style=[]}
 }else selectedTags[k]=selectedTags[k].includes(id)?selectedTags[k].filter(v=>v!==id):[...selectedTags[k],id]
 commitFilters()
 const next=[...within.querySelectorAll('button')].find(x=>x.dataset.key===k&&x.dataset.id===id&&x.dataset.remove===remove)
 const focus=next||within.querySelector('button')
 focus?.focus({preventScroll:true})
 if(next?.parentElement.classList.contains('facet'))next.scrollIntoView({block:'nearest',inline:'nearest'})
})

const masonry = typeof ResizeObserver==='function' ? new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    if(!target.isConnected||!contentRect.height)continue
    target.parentElement.style.gridRowEnd='span '+Math.ceil((contentRect.height+10)/2)
  }
}) : null
function gallery(){
 masonry?.disconnect()
 const shown=shared[sharedIndex],g=$('#gallery')
 if(!g)return
 list=page===0?items.filter(p=>matches(p,selectedTags,norm(q.trim()))):page===2?chosen('fav'):shown?shown.set.map(get).filter(Boolean):chosen('set')
 if(page===0)filterControls()
 g.className=list.length?(masonry?'grid masonry':'grid'):'empty'
 if(!list.length){
 g.innerHTML=busy?'Đang tải ảnh…':page===2?'Chạm trái tim trên ảnh để lưu dáng.':page===3?'Mở ảnh trong Khám phá để thêm vào buổi chụp.':q?'Không có kết quả. Thử tìm bằng từ khác.':'Không tìm thấy ảnh. Hãy bỏ bớt một nhãn ở trên.'
 if(page===0&&!busy&&ownerUI()&&!q&&selectedTags.category.length&&!items.some(p=>selectedTags.category.includes(p.category))){
  g.innerHTML='<h2>'+esc(tagNames.get(selectedTags.category[0])||'Thể loại này')+' chưa có ảnh</h2><p>Đăng ảnh đầu tiên để khách thấy mục này.</p>'+uiButton('＋ Đăng ảnh','startPost()','dark');return
 }
 if(!busy&&page!==3)g.innerHTML+='<br>'+uiButton(page===0&&!items.length?'Thử lại':'Xem tất cả dáng',page===0&&!items.length?'sync()':'go(0)','minor')
 return
 }
 g.innerHTML=list.map((p,i)=>{
 const fav=state.fav.includes(p.id),done=(shown||state).done?.includes(p.id)
 return '<div class="wrap" style="--ratio:'+((Number(p.width)||3)+'/'+(Number(p.height)||4))+'"><button class="photo" onclick="openAt('+i+')">'+picture(p)+'</button>'+(ownerUI()&&page===0?'<button class="editQuick" aria-label="Sửa ảnh '+(i+1)+'" onclick="editAt('+i+')">'+pen+'</button>':'')+(shown?'':'<button aria-label="'+(fav?'Bỏ lưu':'Lưu')+' '+title(p)+'" aria-pressed="'+fav+'" class="heart '+(fav?'on':'')+'" onclick="toggle(\'fav\',list['+i+'])">'+icon(2)+'</button>')+(done&&page===3?'<small class="taken">✓ Đã chụp</small>':'')+'</div>'
 }).join('')
 if(masonry)g.querySelectorAll('.photo').forEach(el=>masonry.observe(el))
}

function openAt(j) {
  if (!list[j]) return;
  slides = list.slice();
  pos = j;
  d.showModal();
  view();
}
function step(n) {
  pos = (pos + n + slides.length) % slides.length;
  view();
}
function view() {
  let p = slides[pos],
    id = p.id,
    add = state.set.includes(id);
  d.className = "";
  d.innerHTML =
    '<div class=flex><button aria-label="Đóng" onclick="d.close()">✕</button><span>' +
    title(p) +
    '</span><button aria-label="Ngẫu nhiên" onclick="step(1+Math.floor(Math.random()*(slides.length-1)))">' +
    icon(4) +
    "</button></div>" +
    picture(p, true) +
    '<div class=flex><button aria-label="Ảnh trước" onclick="step(-1)">←</button>' +
    (pos + 1) +
    " / " +
    slides.length +
    '<button aria-label="Ảnh sau" onclick="step(1)">→</button></div><div class=flex><button aria-label="Yêu thích" class="' +
    (state.fav.includes(id) ? "on" : "") +
    '" onclick="toggle(\'fav\',slides[pos])">' +
    icon(2) +
    "</button><button onclick=\"toggle('set',slides[pos])\">" +
    (add ? "− Bỏ khỏi buổi chụp" : "+ Thêm vào buổi chụp") +
    "</button>" +
    (add
      ? "<button class=pill onclick=\"toggle('done',slides[pos])\">" +
        (state.done.includes(id) ? "✓ Đã chụp" : "Đánh dấu đã chụp") +
        "</button>"
      : "") +
    "</div>";
  if(sharedIndex<0){
 const controls=d.querySelector('.flex:last-child')
 controls.children[1].onclick=()=>{if(page===3&&add)toggle('set',p);else selectForShoot()}
 if(page!==3){
  controls.children[1].textContent=add?'✓ Đã thêm · Chọn buổi khác':'+ Thêm vào buổi chụp'
  if(controls.children.length>2)controls.lastElementChild.remove()
 }
}
if (sharedIndex >= 0) d.querySelector(".flex:last-child").remove();
  if(p.category){
    const info=document.createElement('small');info.className='poseInfo';info.textContent=[p.subject,...p.style,...p.pose,...p.location].map(k=>tagNames.get(k)).filter(Boolean).join(' · ')
    d.querySelector('.pic').after(info)
  }
  d.querySelector(".pic").onclick = () => d.classList.toggle("hide");
}
d.onclose = () => render();
d.ontouchstart = (e) => {
  x = e.touches.length === 1 ? e.touches[0].clientX : null;
  y = e.touches[0].clientY;
};
d.ontouchend = (e) => {
  let dx = e.changedTouches[0].clientX - x;
  if (
    x !== null &&
    Math.abs(dx) > 45 &&
    Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - y)
  ) {
    e.preventDefault();
    step(dx < 0 ? 1 : -1);
  }
  x = null;
};
d.onkeydown = (e) => {
  if (e.key === "ArrowRight") step(1);
  if (e.key === "ArrowLeft") step(-1);
};
function refresh() {
  if (!document.hidden && !desk.open && !actions.open && !d.open && !$('#filterDialog').open && Date.now() - last >= 300000) sync();
}
setInterval(refresh, 10000);
document.addEventListener("visibilitychange", refresh);
function navigate(){
 const n=({'#studio':4,'#saved':2,'#sessions':3})[location.hash.split('?')[0]]||0
 go(n,'',true)
}
window.addEventListener('popstate',()=>{if(desk.open&&!deskBusy)desk.close();if($('#filterDialog').open)$('#filterDialog').close();if(d.open)d.close();if(actions.open)actions.close();navigate()})
sync()
render()
window.addEventListener('DOMContentLoaded',()=>{
 if(location.hash)navigate()
 try{if(localStorage.pbReconnect==='1'&&!mail&&page!==4)window.connectGoogle()}catch{}
})
function askStudio(label, initial = "") {
  return new Promise((resolve) => {
    let box = document.getElementById("entryForm"),
      input = document.getElementById("entryInput");
    document.getElementById("entryLabel").textContent = label;
    input.value = initial;
    box.returnValue = "cancel";
    input.maxLength = label.startsWith("Nhập email") ? 500 : 100;
    box.onclose = () => resolve(box.returnValue === "ok" ? input.value : null);
    box.showModal();
    input.focus();
    input.select();
  });
}
