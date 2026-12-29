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
 last=Date.now();
 busy=true
 try{
  const r=await fetch('/drop-api',{method:'POST',body:JSON.stringify({op:'catalogPublic'}),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(18000)})
  const doc=(await r.json()).data
  const titles=new Map(doc.tags.category.map(c=>[c.id,c.name]))
  items=doc.photos.map(p=>({...p,path:titles.get(p.category),parents:[]}))
  catalogTags=doc.tags;indexCatalog();albums=[];cat='';last=Date.now();msg=''
 }catch{
  items=[];albums=[];msg='Có lỗi khi tải thư viện. Vui lòng thử lại.'
 }finally{busy=false;if(!d.open)render()}
}
async function sync() {
  if(window.poseConfig.catalogMode===true){if(!busy)await Promise.all([readCatalog(),readVisibility()]);return}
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
function studioPage(){
 const content='<h1>Studio</h1>'
 if(!mail)return content+'<section class="boxS"><h2>Đăng nhập Studio</h2><p>Dùng tài khoản Google của chủ studio hoặc thành viên được mời để quản lý ảnh và album.</p>'+uiButton('Đăng nhập bằng Google','loginProfile()','dark all')+'<small id="loginInfo">Khách xem ảnh hoặc gửi file không cần đăng nhập.</small></section><a class="item" href="/upload">Gửi file cho studio →</a><details class="settings"><summary>Quản trị bằng mã</summary><a class="minor" href="/upload#admin">Mở quản trị Drop</a></details>'
 const photos='<section class="boxS"><h2>Ảnh và album</h2><p>Ảnh đăng ở đây sẽ xuất hiện công khai trong Khám phá.</p><div class="albumActions">'+uiButton('↑ Tải ảnh lên','openPhotos(false)','dark')+uiButton('＋ Tạo album','openPhotos(true)')+'</div>'+uiButton('Quản lý ảnh và album →','loginProfile()','minor')+'</section>'
 const drop=studioOwner?'<section class="boxS"><h2>Nhận file từ khách</h2><p>Gửi link để khách tải file gốc lên Drive của bạn.</p>'+uiButton('＋ Tạo link nhận file','newInvite()','dark all')+'<details class="settings"><summary>Link và file đã nhận</summary>'+uiButton('Làm mới','loadLinks()','minor')+'<div id="receipts"></div></details></section>':''
 return content+photos+(studioOwner?uiButton('Quản lý nhãn và ảnh chưa phân loại','manageLabels()','item'):'')+drop+'<details class="settings"><summary>Tài khoản và đồng bộ</summary><div id="identity"></div><a class="minor" href="/upload#admin">Quản trị Drop bằng mã</a>'+uiButton('Đăng xuất',"document.getElementById('logoutStudio').click()",'minor')+'</details>'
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
 const focus=document.activeElement?.id==='query',cursor=focus?$('#query').selectionStart:0
 const nav=[0,2,3,4]
 $('nav').innerHTML=['Khám phá','Đã lưu','Buổi chụp','Studio'].map((name,i)=>{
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
  badge();displayLinks()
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
 const choices=groupOptions(k).filter(t=>counts.has(t.id)).map(t=>'<button data-key="'+k+'" data-id="'+t.id+'" aria-pressed="'+selectedTags[k].includes(t.id)+'">'+esc(t.name)+' <small>'+counts.get(t.id)+'</small></button>').join('')
 return choices||all?'<div class="facet '+k+'" role="group" aria-label="'+labels[k]+'">'+all+choices+'</div>':''
}
function filterControls(){
 const f=$('#facets')
 if(!f)return
 const active=groups.flatMap(k=>selectedTags[k].map(id=>'<button data-key="'+k+'" data-id="'+id+'" data-remove="true" aria-label="Bỏ '+esc(tagNames.get(id)||id)+'">'+esc(tagNames.get(id)||id)+' ×</button>'))
 if(q)active.unshift('<button data-key="q" aria-label="Bỏ từ khóa">'+esc(q)+' ×</button>')
 const extra=selectedTags.pose.length+selectedTags.location.length
 f.innerHTML=facet('category')+facet('subject')+facet('style')+'<div class="resultBar"><span role="status">'+(busy&&!items.length?'Đang tải…':list.length+' ảnh')+'</span><button id="moreTags" aria-haspopup="dialog" onclick="openFilters()">Bộ lọc'+(extra?' ('+extra+')':'')+' ▾</button></div>'+(active.length?'<div class="applied">'+active.join('')+'<button data-key="clear">Xóa bộ lọc</button></div>':'')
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
 if(!busy&&page!==3)g.innerHTML+='<br>'+uiButton(page===0&&!items.length?'Thử lại':'Xem tất cả dáng',page===0&&!items.length?'sync()':'go(0)','minor')
 return
 }
 g.innerHTML=list.map((p,i)=>{
 const fav=state.fav.includes(p.id),done=(shown||state).done?.includes(p.id)
 return '<div class="wrap"><button class="photo" onclick="openAt('+i+')">'+picture(p)+'</button>'+(shown?'':'<button aria-label="'+(fav?'Bỏ lưu':'Lưu')+' '+title(p)+'" aria-pressed="'+fav+'" class="heart '+(fav?'on':'')+'" onclick="toggle(\'fav\',list['+i+'])">'+icon(2)+'</button>')+(done&&page===3?'<small class="taken">✓ Đã chụp</small>':'')+'</div>'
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
  if (!document.hidden && !d.open && !$('#filterDialog').open && Date.now() - last >= 300000) sync();
}
setInterval(refresh, 10000);
document.addEventListener("visibilitychange", refresh);
function navigate(){
 const n=({'#studio':4,'#saved':2,'#sessions':3})[location.hash.split('?')[0]]||0
 go(n,'',true)
}
window.addEventListener('popstate',()=>{if($('#filterDialog').open)$('#filterDialog').close();if(d.open)d.close();if(actions.open)actions.close();navigate()})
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
