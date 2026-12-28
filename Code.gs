// Google Apps Script backend. Set these three Script Properties before deploying.
const properties = PropertiesService.getScriptProperties();
const ROOT = properties.getProperty("ROOT_FOLDER_ID");
const OWNER = properties.getProperty("OWNER_EMAIL");
const ORIGIN = properties.getProperty("SITE_ORIGIN");

function check_() {
  const mail = Session.getActiveUser().getEmail().toLowerCase();
  if (
    !mail ||
    !ROOT ||
    !OWNER ||
    !ORIGIN ||
    mail !== Session.getEffectiveUser().getEmail().toLowerCase()
  )
    throw Error("Không thể xác nhận tài khoản.");
  const r = DriveApp.getFolderById(ROOT);
  if (
    r.isTrashed() ||
    (mail !== OWNER && r.getAccess(mail) !== DriveApp.Permission.EDIT)
  )
    throw Error("Bạn chưa có quyền chỉnh sửa Posebook.");
  return mail;
}
function doGet(e) {
  let ok = false;
  try {
    ok = !!check_();
  } catch (err) {}
  const nonce = e?.parameter?.posebook || "";
  if (!/^[a-f0-9]{32}$/.test(nonce))
    return HtmlService.createHtmlOutput(
      ok
        ? "Đã kết nối. Hãy trở lại Posebook và chọn Kết nối lại."
        : "Bạn cần quyền chỉnh sửa thư mục Posebook.",
    );
  if (!/^https:\/\/[a-z0-9.-]+$/.test(ORIGIN))
    throw Error("SITE_ORIGIN không hợp lệ");
  const html =
    '<html><body><script>const ch=new MessageChannel();const out=obj=>ch.port1.postMessage(obj);ch.port1.onmessage=evt=>{const {id,op,args}=evt.data;google.script.run.withSuccessHandler(result=>out({id,result})).withFailureHandler(e=>out({id,error:e.message})).api(op,args)};window.top.postMessage({posebook:"' +
    nonce +
    '",ok:' +
    ok +
    '},"' +
    (e?.parameter?.pages === "1" && ORIGIN === "https://posebook-vercel.vercel.app" ? "https://posebook-studio.pages.dev" : ORIGIN) +
    '",[ch.port2]);</script></body></html>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(
    HtmlService.XFrameOptionsMode.ALLOWALL,
  );
}
function inside_(obj) {
  let v = obj;
  for (let i = 0; i < 80; i++) {
    if (v.isTrashed()) break;
    if (v.getId() === ROOT) return obj;
    let p = v.getParents();
    if (!p.hasNext()) break;
    v = p.next();
  }
  throw Error("Mục này không nằm trong Posebook.");
}
function folder_(id) {
  return inside_(DriveApp.getFolderById(id));
}
function clean_(n) {
  n = String(n || "").trim();
  if (!n || n.length > 200 || n.includes("/")) throw Error("Tên không hợp lệ");
  return n;
}
function api(op, a) {
  const mail = check_(),
    owner = mail === OWNER,
    r = folder_(ROOT);
  if (op === "dropTicket" && owner) return dropTicket_();
  if (op === "profile" || op === "saveProfile")
    return studioSync_(op, a, mail, r);
  if (op === "team") {
    if (!owner) throw Error("Chỉ chủ studio");
    let email = String(a.email || "")
      .trim()
      .toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email === OWNER)
      throw Error("Email không hợp lệ");
    if (a.add) r.addEditor(email);
    else r.removeEditor(email);
    return true;
  }
  const f = folder_(a.dir || ROOT);
  if (op === "list") {
    let entries = [],
      folders = [];
    function walk(o, path) {
      folders.push([o.getId(), path]);
      let it = o.getFolders();
      while (it.hasNext()) {
        let s = it.next();
        if (!s.isTrashed()) walk(s, path + " / " + s.getName());
      }
    }
    walk(r, "Studio");
    let it = f.getFiles();
    while (it.hasNext()) {
      let x = it.next();
      if (!x.isTrashed() && x.getMimeType().startsWith("image/"))
        entries.push([x.getId(), x.getName()]);
    }
    return {
      folders,
      entries,
      mail,
      owner,
      team: owner ? r.getEditors().map((x) => x.getEmail()) : [],
    };
  }
  if (op === "create") return f.createFolder(clean_(a.name)).getId();
  if (op === "renameFolder" && f.getId() !== ROOT) {
    f.setName(clean_(a.name));
    return true;
  }
  if (op === "upload") {
    if (
      typeof a.data !== "string" ||
      a.data.length > 8000000 ||
      !a.data.startsWith("/9j/")
    )
      throw Error("Ảnh JPEG không hợp lệ");
    let name = clean_(a.name);
    if (f.getFilesByName(name).hasNext()) name = Date.now() + "-" + name;
    return f
      .createFile(
        Utilities.newBlob(Utilities.base64Decode(a.data), "image/jpeg", name),
      )
      .getId();
  }
  let file = inside_(DriveApp.getFileById(a.id));
  if (
    !file.getMimeType().startsWith("image/") ||
    file.getParents().next().getId() !== f.getId()
  )
    throw Error("Ảnh đã thay đổi.");
  if (op === "cover") {
    let c = f.getFilesByName("cover.jpg");
    if (c.hasNext() && c.next().getId() !== file.getId())
      throw Error("Đổi tên ảnh bìa cũ trước.");
    if (file.getMimeType() !== "image/jpeg") throw Error("Chọn ảnh JPEG.");
    file.setName("cover.jpg");
  } else if (op === "rename") file.setName(clean_(a.name));
  else if (op === "move") file.moveTo(folder_(a.dest));
  else if (op === "trash") file.setTrashed(true);
  else throw Error("Sai thao tác");
  return true;
}
function studioSync_(op, a, mail, r) {
  const guard = LockService.getScriptLock();
  guard.waitLock(18000);
  try {
    const db = PropertiesService.getScriptProperties(),
      records = db.getProperties(),
      key = "pb:" + mail;
    const read = (k) => {
      let meta = JSON.parse(records[k] || "null");
      if (!meta) return { rev: 0, fav: [], shoots: [], active: "" };
      let text = "";
      for (let i = 0; i < meta.parts; i++) text += records[meta.prefix + i];
      return JSON.parse(
        Utilities.ungzip(
          Utilities.newBlob(Utilities.base64Decode(text), "application/x-gzip"),
        ).getDataAsString("UTF-8"),
      );
    };
    let me = read(key);
    if (op === "profile") {
      let shared = [];
      for (let k of Object.keys(records)) {
        if (!k.startsWith("pb:") || k === key) continue;
        let meta = JSON.parse(records[k]);
        if (!meta.to.includes(mail)) continue;
        let author = k.slice(3);
        if (
          author !== OWNER &&
          r.getAccess(author) !== DriveApp.Permission.EDIT
        )
          continue;
        for (let s of read(k).shoots)
          if (s.to.includes(mail))
            shared.push({ author, id: s.id, name: s.name, set: s.set });
      }
      return { mail, me, shared };
    }
    if (a.rev !== me.rev)
      throw Error(
        "Dữ liệu đã thay đổi trên máy khác. Hãy tải lại dữ liệu tài khoản.",
      );
    const ids = (arr) =>
      Array.from(
        new Set(
          arr.filter(
            (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{10,100}$/.test(v),
          ),
        ),
      );
    let keys = new Set(),
      to = new Set();
    let shoots = a.profile.shoots.map((s) => {
      let id = ids([s.id])[0],
        name = String(s.name).trim().slice(0, 100);
      if (!id || !name || keys.has(id)) throw Error("Buổi chụp không hợp lệ");
      keys.add(id);
      let set = ids(s.set),
        done = ids(s.done).filter((i) => set.includes(i));
      let recipients = Array.from(
        new Set(s.to.map((v) => String(v).trim().toLowerCase())),
      );
      for (let address of recipients) {
        if (address === mail || !/^\S+@\S+\.\S+$/.test(address))
          throw Error("Kiểm tra email người nhận.");
        if (
          !me.shoots.some((old) => old.id === id && old.to.includes(address)) &&
          address !== OWNER &&
          r.getAccess(address) !== DriveApp.Permission.EDIT
        )
          throw Error("Người nhận chưa là thành viên studio.");
        to.add(address);
      }
      return { id, name, set, done, to: recipients };
    });
    let next = {
      rev: me.rev + 1,
      fav: ids(a.profile.fav),
      shoots,
      active: keys.has(a.profile.active) ? a.profile.active : "",
    };
    let payload = Utilities.base64Encode(
      Utilities.gzip(
        Utilities.newBlob(JSON.stringify(next), "application/json"),
      ).getBytes(),
    );
    let parts = payload.match(/.{1,7900}/g),
      prefix = "data:" + Utilities.getUuid() + ":",
      batch = {};
    parts.forEach((v, i) => (batch[prefix + i] = v));
    let prev = JSON.parse(records[key] || "null");
    try {
      db.setProperties(batch);
      db.setProperty(
        key,
        JSON.stringify({ prefix, parts: parts.length, to: Array.from(to) }),
      );
    } catch (err) {
      for (let k of Object.keys(batch)) db.deleteProperty(k);
      throw err;
    }
    if (prev)
      for (let i = 0; i < prev.parts; i++) db.deleteProperty(prev.prefix + i);
    return next.rev;
  } finally {
    guard.releaseLock();
  }
}

function dropTicket_(){
 const root=DriveApp.getFoldersByName('POSEBOOK DROP')
 while(root.hasNext()){
  const f=root.next()
  if(f.isTrashed()||f.getSharingAccess()!==DriveApp.Access.PRIVATE||f.getEditors().length||f.getViewers().length||f.getOwner().getEmail().toLowerCase()!==OWNER)continue
  const it=f.getFilesByName('PoseBook Studio - PRIVATE.key')
  if(!it.hasNext())continue
  const file=it.next()
  if(file.isTrashed()||file.getSharingAccess()!==DriveApp.Access.PRIVATE||file.getEditors().length||file.getViewers().length||file.getOwner().getEmail().toLowerCase()!==OWNER)continue
  const secret=file.getBlob().getDataAsString(),ts=String(Date.now()+600000)
  if(/^[a-f0-9]{64}$/.test(secret))return ts+'.'+Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('pb-drop:'+ts,secret))
 }
 throw Error('Chưa kết nối Drop. Dùng mã quản trị dự phòng.')
}
