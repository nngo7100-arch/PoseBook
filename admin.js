(() => {
  const el = (id) => document.getElementById(id),
    modal = el("studio"),
    dir = el("folder"),
    panel = el("toolsStudio"),
    note = el("feedback"),
    fileInput = el("files");
  const endpoint = window.poseConfig.webApp;
  let port,
    frame,
    nonce,
    timer,
    changed = false,
    working = false,
    seq = 0,
    requests = new Map(),
    data,
    selected = new Set(),
    queue = [],
    urls = [],
    loginWindow;
  function closeConnection() {
    clearTimeout(timer);
    nonce = null;
    port?.close();
    port = null;
    frame?.remove();
    frame = null;
    for (let [, r] of requests) r.reject(Error("Kết nối đã đóng."));
    requests.clear();
  }
  function reset() {
    closeConnection();
    panel.hidden = true;
    el("sign").hidden = false;
    el("loginStudio").disabled = false;
    el("loginStudio").textContent = "Đăng nhập Google";
    el("account").textContent = "";
    el("pictures").replaceChildren();
    el("people").replaceChildren();
    dir.replaceChildren();
    el("dest").replaceChildren();
    el("invite").value = "";
    el("members").open = false;
    selected.clear();
    data = null;
    queue = [];
    preview();
    note.textContent = "";
  }
  window.connectGoogle=()=>{if(!port&&!nonce)connect()}
  function connect() {
    if (!endpoint) {
      note.textContent = "Chưa cấu hình Google Apps Script cho tên miền này.";
      el("loginStudio").disabled = true;
      return;
    }
    closeConnection();
    el("loginStudio").disabled = true;
    note.textContent = "Đang kiểm tra quyền Google Drive…";
    if(el('loginInfo'))el('loginInfo').textContent=note.textContent
    nonce = crypto.randomUUID().replaceAll("-", "");
    frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Kết nối Drive";
    frame.src = endpoint + "?posebook=" + nonce +
      (location.origin === "https://posebook-studio.pages.dev" ? "&pages=1" : "");
    document.body.append(frame);
    timer = setTimeout(() => {
      if (!port) {
        closeConnection();
        note.textContent =
          "Google chưa kết nối. Đăng nhập hoặc cấp quyền một lần trong cửa sổ Google rồi bấm Kết nối lại. Nếu trình duyệt chặn cookie của Google, hãy cho phép trên trang này.";
        el("loginStudio").disabled = false;
        el("reconnect").hidden = false;
      }
    }, 14000);
  }
  el("loginStudio").onclick = () => {
    loginWindow = window.open(
      endpoint,
      "posebookAuth",
      "popup,width=540,height=720",
    );
    el("reconnect").hidden = false;
    note.textContent =
      "Sau khi đăng nhập Google, quay lại đây và bấm Kết nối lại.";
    if (loginWindow) {
      let interval = setInterval(() => {
        if (loginWindow.closed || port || !modal.open) {
          clearInterval(interval);
          if (modal.open && !port) connect();
        }
      }, 1000);
    }
  };
  el("reconnect").onclick = connect;
  window.addEventListener("message", (e) => {
    if (
      !nonce ||
      e.data?.posebook !== nonce ||
      !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/.test(e.origin) ||
      !e.ports[0] ||
      port
    )
      return;
    clearTimeout(timer);
    nonce = null;
    el("loginStudio").disabled = false;
    if (!e.data.ok) {
      note.textContent =
        "Tài khoản hiện tại không có quyền chỉnh sửa hoặc thiếu quyền Drive.";
      el("reconnect").hidden = false;
      return;
    }
    port = e.ports[0];
    port.onmessage = ({ data: m }) => {
      let r = requests.get(m.id);
      if (!r) return;
      requests.delete(m.id);
      clearTimeout(r.t);
      if (m.error) r.reject(Error(m.error));
      else r.resolve(m.result);
    };
    run(async () => {
      await attachProfile(call);
      try{localStorage.pbReconnect='1'}catch{}
      await load(root);
      el("sign").hidden = true;
      panel.hidden = false;
      if(studioOwner&&modal.open)modal.close();
      return "";
    });
  });
  function call(op, args = {}) {
    return new Promise((resolve, reject) => {
      if (!port) return reject(Error("Hãy kết nối lại Google."));
      const id = ++seq,
        t = setTimeout(() => {
          requests.delete(id);
          reject(
            Error(
              "Google phản hồi chậm. Làm mới để kiểm tra trước khi thử lại.",
            ),
          );
        }, 90000);
      requests.set(id, { resolve, reject, t });
      port.postMessage({ op, id, args: { dir: dir.value || root, ...args } });
    });
  }
  async function run(fn) {
    if (working) return;
    working = true;
    panel.disabled = true;
    el("backStudio").disabled = true;
    note.textContent = "Đang xử lý…";
    try {
      note.textContent = (await fn()) || "";
    } catch (e) {
      note.textContent = e.message;
      el("reconnect").hidden = false;
      if (data && data.current) dir.value = data.current;
    } finally {
      working = false;
      panel.disabled = false;
      el("backStudio").disabled = false;
      if (waitingForAlbum) {
        waitingForAlbum = false;
        if (modal.open && !panel.hidden && data) window.openPhotos(true);
      }
    }
  }
  function button(where, text, fn) {
    let b = document.createElement("button");
    b.textContent = text;
    b.onclick = fn;
    where.append(b);
    return b;
  }
  function updateSelect() {
    el("batch").hidden = !selected.size;
    el("selectAll").textContent = selected.size
      ? "Bỏ chọn (" + selected.size + ")"
      : "Chọn tất cả";
  }
  function draw() {
    let grid = el("pictures");
    grid.replaceChildren();
    el("total").textContent = data.entries.length + " ảnh";
    el("selectAll").hidden = !data.entries.length;
    updateSelect();
    for (let [id, name] of data.entries) {
      let fig = document.createElement("figure"),
        im = new Image(),
        cap = document.createElement("figcaption"),
        row = document.createElement("div");
      im.alt = name;
      im.referrerPolicy = "no-referrer";
      im.loading = "lazy";
      im.src = "https://lh3.googleusercontent.com/d/" + id + "=w480";
      im.onerror = () => {
        im.onerror = null;
        im.src = "https://drive.google.com/thumbnail?id=" + id + "&sz=w480";
      };
      cap.textContent = name;
      row.className = "strip";
      fig.append(im, cap, row);
      grid.append(fig);
      let b = button(row, selected.has(id) ? "✓ Đã chọn" : "Chọn", () => {
        selected.has(id) ? selected.delete(id) : selected.add(id);
        b.textContent = selected.has(id) ? "✓ Đã chọn" : "Chọn";
        b.classList.toggle("dark", selected.has(id));
        updateSelect();
      });
      im.onclick = () => b.click();
      b.classList.toggle("dark", selected.has(id));
      if(data.owner&&location.origin==='https://posebook-studio.pages.dev'){
        const visibilityButton=button(row,'Đang kiểm tra…',()=>run(async()=>{
          const key=await photoKey(id),hide=!visibility.has(key)
          await dropAction('hidePhoto',{photo:id,hide})
          visibilityRev++
          if(hide)visibility.add(key);else visibility.delete(key)
          try{localStorage.pbVisibility=JSON.stringify([...visibility])}catch{}
          visibilityButton.textContent=hide?'Hiện lại':'Ẩn khỏi Khám phá'
          if(page===0)gallery()
          return hide?'Đã ẩn khỏi Khám phá. Ảnh và quyền chia sẻ trên Drive vẫn giữ nguyên.':'Đã hiện ảnh trong Khám phá.'
        }))
        visibilityButton.disabled=true
        photoKey(id).then(key=>{
          visibilityButton.textContent=visibility.has(key)?'Hiện lại':'Ẩn khỏi Khám phá'
          visibilityButton.disabled=false
        })
      }
      button(row, "Đổi tên", async () => {
        let ext = name.match(/\.[^.]+$/)?.[0] || "",
          n = (
            await askStudio("Tên ảnh", name.slice(0, name.length - ext.length))
          )?.trim();
        if (n) change("rename", { id, name: n + ext });
      });
      if (/\.jpe?g$/i.test(name) && name !== "cover.jpg")
        button(row, "Đặt bìa", () => {
          if (
            confirm(
              "Đổi tên " + name + " thành cover.jpg để hiển thị đầu album?",
            )
          )
            change("cover", { id });
        });
    }
  }
  async function load(current = dir.value || root) {
    let next = await call("list", { dir: current });
    data = { ...next, current };
    selected.clear();
    dir.replaceChildren();
    el("dest").replaceChildren();
    for (let [value, label] of data.folders) {
      dir.add(new Option(label, value, false, value === current));
      if (value !== current) el("dest").add(new Option(label, value));
    }
    if (dir.value !== current) {
      dir.selectedIndex=-1;
      throw Error("Không tìm thấy album đã chọn. Hãy làm mới trước khi tiếp tục.");
    }
    el("make").textContent=current===root?"＋ Tạo album":"＋ Tạo album con";
    el("move").disabled = !el("dest").options.length;
    el("retitle").hidden = current === root;
    el("account").textContent = data.mail;
    el("members").hidden = !data.owner;
    studioOwner=!!data.owner
    if(page===4||page===0)render()
    el("people").replaceChildren();
    for (let email of data.team)
      button(el("people"), "Thu hồi · " + email, () => {
        if (confirm("Thu hồi quyền sửa của " + email + "?"))
          change("team", { email, add: false });
      });
    draw();
  }
  function change(op, args) {
    return run(async () => {
      let id = await call(op, args);
      changed = true;
      await load(op === "create" ? id : dir.value);
      return op==="create" ? "Đã tạo album. Chọn ảnh bên dưới để đăng." : "Đã cập nhật Drive.";
    });
  }
  dir.onchange = () => run(() => load());
  el("reloadAlbum").onclick = () => run(() => load());
  async function createAlbum() {
    if (!dir.value || dir.value !== data?.current) {
      note.textContent="Hãy chọn lại album cha.";
      return true;
    }
    const label=document.createElement("label"), parent=document.createElement("select");
    label.textContent="Album cha";
    parent.id="albumParent";
    for(const [id,path] of data.folders) {
      parent.add(new Option(id===root?"Studio (cấp đầu tiên)":path,id,false,id===dir.value));
    }
    label.append(parent);
    el("entryLabel").before(label);
    let name;
    try {
      name=(await askStudio("Tên album mới"))?.trim();
    } finally { label.remove(); }
    if (!name) return false;
    if (!parent.value || !data.folders.some(([id])=>id===parent.value)) {
      note.textContent="Album cha không còn trong danh sách. Hãy làm mới.";
      return true;
    }
    await change("create", {name,dir:parent.value});
    return true;
  }
  el("make").onclick = createAlbum;
  el("retitle").onclick = async () => {
    let name = (
      await askStudio("Tên mới", dir.selectedOptions[0].text.split(" / ").pop())
    )?.trim();
    if (name) change("renameFolder", { name });
  };
  el("grant").onclick = () => {
    let input = el("invite"),
      email = input.value.trim();
    if (
      email &&
      input.reportValidity() &&
      confirm(
        "Cấp quyền sửa toàn bộ thư mục Posebook cho " +
          email +
          "? Google có thể gửi thông báo.",
      )
    ) {
      change("team", { email, add: true });
      input.value = "";
    }
  };
  el("selectAll").onclick = () => {
    selected = selected.size
      ? new Set()
      : new Set(data.entries.map((x) => x[0]));
    draw();
  };
  function batch(op) {
    let dest = el("dest").value;
    if (
      !selected.size ||
      !confirm(
        op === "move"
          ? "Chuyển " +
              selected.size +
              " ảnh đến " +
              el("dest").selectedOptions[0].text +
              "?"
          : "Chuyển " + selected.size + " ảnh đã chọn vào thùng rác Drive?",
      )
    )
      return;
    run(async () => {
      let ok = 0,
        errors = [];
      for (let id of selected) {
        try {
          await call(op, { id, dest });
          changed = true;
          ok++;
        } catch (e) {
          errors.push(e.message);
        }
      }
      await load();
      return ["Đã xử lý " + ok + " ảnh.", ...errors].join("\n");
    });
  }
  el("trash").onclick = () => batch("trash");
  el("move").onclick = () => batch("move");
  function preview() {
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    el("previews").replaceChildren();
    for (let f of queue.slice(0, 8)) {
      let im = new Image();
      im.src = URL.createObjectURL(f);
      urls.push(im.src);
      im.alt = f.name;
      el("previews").append(im);
    }
    el("queue").textContent = queue.length ? queue.length + " ảnh đã chọn" : "";
    el("send").disabled = !queue.length;
    fileInput.value = "";
  }
  fileInput.onchange = () => {
    queue = Array.from(fileInput.files);
    preview();
  };
  async function compress(f) {
    let im = new Image(),
      url = URL.createObjectURL(f);
    try {
      im.src = url;
      await im.decode();
      let scale = Math.min(
          1,
          1600 / Math.max(im.naturalWidth, im.naturalHeight),
        ),
        c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * scale));
      c.height = Math.max(1, Math.round(im.naturalHeight * scale));
      let ctx = c.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.84).split(",")[1];
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  window.prepareJPEG=compress;
  el("send").onclick = () => {
    if (
      !queue.length ||
      !confirm(
        "Đăng công khai " +
          queue.length +
          " ảnh vào " +
          dir.selectedOptions[0].text +
          "?",
      )
    )
      return;
    run(async () => {
      let failed = [],
        errors = [],
        total = queue.length,
        bar = el("progress");
      bar.hidden = false;
      bar.max = total;
      bar.value = 0;
      for (let f of queue) {
        note.textContent = "Đang tải " + (bar.value + 1) + " / " + total;
        try {
          let jpeg = await compress(f);
          await call("upload", {
            data: jpeg,
            name: f.name.replace(/\.[^.]+$/, "").slice(0, 170) + ".jpg",
          });
          changed = true;
        } catch (e) {
          failed.push(f);
          errors.push(f.name + " · " + e.message);
        }
        bar.value++;
      }
      queue = failed;
      preview();
      bar.hidden = true;
      await load();
      return [
        "Đã lưu " +
          (total - failed.length) +
          " / " +
          total +
          " ảnh lên Google Drive. Ảnh mới cần được phân loại trước khi hiện ở Khám phá.",
        ...errors,
      ].join("\n");
    });
  };
  el("mySets").onclick = () => {
    modal.close();
    go(3);
  };
  let waitingForAlbum = false;
  window.openPhotos = async (create) => {
    if (working && port && mail && panel.hidden) {
      waitingForAlbum = create;
      modal.showModal();
      modal.scrollTop = 0;
      return;
    }
    if (!port || !mail || !data || working || panel.hidden) return window.loginProfile();
    if (!modal.open) modal.showModal();
    modal.scrollTop = 0;
    if (create) {
      if (!await createAlbum()) { modal.close(); return; }
    } else {
      await run(() => load());
    }
    if (modal.open) dir.scrollIntoView({block:"center"});
  };
  window.loginProfile = () => el("manage").click();
  el("manage").onclick = () => {
    modal.showModal();
    modal.scrollTop = 0;
    if (!port || !mail) {if(!nonce)connect()}
    else run(() => load());
  };
  el("backStudio").onclick = () => modal.close();
  modal.oncancel = (e) => {
    if (working) e.preventDefault();
  };
  modal.onclose = () => {
    if (!port) closeConnection();
    if(mail&&page===4)render();
    if (changed) {
      if(studioOwner && window.poseConfig.catalogMode) dropAction("catalogRead",{refresh:true}).then(()=>{last=0;if(!busy)sync()}).catch(()=>notify("Mở Quản lý nhãn để cập nhật danh sách ảnh."))
      last = 0;
      if (!busy) sync();
      changed = false;
    }
  };
  el("logoutStudio").onclick = () => {
    if (disconnectProfile()) {
      try{localStorage.removeItem('pbReconnect')}catch{}
      reset();
      modal.close();
    }
  };
})();

function tagEditor(host,doc,save){
 let tags=JSON.parse(JSON.stringify(doc.tags)),cat=tags.category[0]?.id,group='subject'
 const groups={category:'Thể loại',subject:'Đối tượng',style:'Phong cách',pose:'Tư thế',location:'Bối cảnh'}
 function el(parent,type,text,cls){
  const node=document.createElement(type)
  if(text!=null)node.textContent=text
  if(cls)node.className=cls
  parent.append(node);return node
 }
 function draw(){
  host.replaceChildren()
  const tabs=el(host,'div',null,'tagTabs')
  for(const [k,name] of Object.entries(groups)){
   const b=el(tabs,'button',name)
   b.setAttribute('aria-pressed',k===group)
   b.onclick=()=>{group=k;draw()}
  }
  let list=tags[group]
  if(['subject','style'].includes(group)){
   const picker=el(host,'label','Thể loại đang chỉnh')
   const select=el(picker,'select')
   for(const c of tags.category)select.add(new Option(c.name,c.id,false,c.id===cat))
   select.onchange=()=>{cat=select.value;draw()}
   list=tags.category.find(c=>c.id===cat)[group]
  }
  const box=el(host,'div',null,'tagList')
  for(const item of list){
   const row=el(box,'div'),input=el(row,'input')
   input.maxLength=60;input.value=item.name;input.setAttribute('aria-label',groups[group]+' '+item.name)
   input.oninput=()=>item.name=input.value
   const remove=el(row,'button','Xóa')
   remove.disabled=list.length===1&&['category','subject'].includes(group)
   remove.onclick=()=>{
    if(!confirm('Xóa “'+item.name+'” khỏi danh sách?'))return
    list.splice(list.indexOf(item),1)
    if(group==='category'&&cat===item.id)cat=list[0].id
    draw()
   }
  }
  const add=el(host,'button','＋ Thêm '+groups[group].toLowerCase())
  const uid=()=> 't-'+crypto.randomUUID()
  add.onclick=()=>{
   const item={id:uid(),name:''}
   if(group==='category'){item.subject=[{id:uid(),name:'Đối tượng mới'}];item.style=[];cat=item.id}
   list.push(item);draw();Array.from(host.querySelectorAll('input')).at(-1).focus()
  }
  const status=el(host,'p','Đổi tên sẽ giữ liên kết với ảnh. Không thể xóa nhãn đang dùng.')
  status.setAttribute('role','status')
  const submit=el(host,'button',doc.preview?'Lưu thử trên máy này':'Lưu danh sách nhãn','dark all')
  submit.onclick=async()=>{
   host.inert=true
   try{const result=await save(tags,doc.rev);doc.rev=result.rev;status.textContent=doc.preview?'Đã lưu thử trên máy này. Drive không thay đổi.':'Đã lưu danh sách nhãn.'}
   catch(e){status.textContent=e.safe||e.message||'Không thể lưu.'}
   finally{host.inert=false}
  }
 }
 draw()
}
async function manageLabels(){
 sheet('Quản lý nhãn','<p>Đang đọc danh sách…</p>')
 try{
  const doc=await libraryDoc(true)
  if(!actions.open||!studioOwner)return
  sheet('Quản lý nhãn','<details><summary>Chưa phân loại ('+doc.pending.length+')</summary><ul></ul></details><div class="tagEditor"></div>')
  for(const p of doc.pending){let li=document.createElement('li');li.textContent=p.name;actions.querySelector('ul').append(li)}
  if(doc.preview){actions.querySelector('.tagEditor').textContent='Chưa kích hoạt danh mục.';return}
  tagEditor(actions.querySelector('.tagEditor'),doc,async(tags,rev)=>{const r=await dropAction('catalogLabels',{tags,rev});await acceptDoc(r);libraryRows();return r})
 }catch(e){if(actions.open)sheet('Quản lý nhãn','<p>'+esc(e.message)+'</p>')}
}
