const $ = (s) => document.querySelector(s),
  icons = [
    "M3 10L12 3L21 10V21H15V14H9V21H3Z",
    "M20 20L16 16M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5",
    "M12 21L3 12C-2 5 7 0 12 7C17 0 26 5 21 12Z",
    "M2 7H7L9 4H15L17 7H22V20H2ZM16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13",
    "M3 6H6C11 6 13 18 18 18H21M18 15L21 18L18 21M3 18H6C11 18 13 6 18 6H21M18 3L21 6L18 9",
  ],
  icon = (i) => '<svg viewBox="0 0 24 24"><path d="' + icons[i] + '"/></svg>';
$("#search").innerHTML = icon(1)+"Tìm ảnh theo tên, concept…";
$("#dice").innerHTML = icon(4)+"Gợi ý";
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
const title = (p) => esc(p.name),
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
async function sync() {
  if (!root) {
    msg = "Chế độ phát triển · Cấu hình studio.json để hiển thị album.";
    statusText();
    return;
  }
  if (busy) return;
  busy = true;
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
  $("#dice").disabled = !items.length;
  if ($("#status")) $("#status").textContent = msg;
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
function go(n, c = "") {
  page = n;
  cat = c;
  q = "";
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
  if (!d.open) render();
  return true;
}
function chooseShoot(i) {
  profile.active = profile.shoots[i].id;
  sharedIndex = -1;
  save();
  go(3);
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
  else render();
}
function hero(s) {
  let cover = s.set.map(get).find(Boolean);
  return (
    '<button class=hero onclick="go(3)"><div class=side><small>BUỔI CHỤP HIỆN TẠI</small><div class=title>' +
    esc(s.name) +
    "</div><p>" +
    s.set.length +
    " dáng · Đã chụp " +
    s.done.length +
    "</p><span class=pill>Mở buổi chụp　→</span></div>" +
    (cover ? picture(cover) : coverArt(v.path)) +
    "</button>"
  );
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
          ' dáng</p><div class=controls><button onclick="go(0)">＋ Thêm ảnh</button><button onclick="renameShoot()">Đổi tên</button>' +
          (mail ? '<button onclick="shareShoot()">Chia sẻ</button>' : "") +
          '<button onclick="removeShoot()">Xóa bộ</button></div>' +
          (s.to.length
            ? "<p>Người xem đã chọn · " + s.to.map(esc).join(", ") + "</p>"
            : "") +
          "</div>"
        : "") +
    ((other || s)?.set.some(get)
      ? '<button class="mini flex" onclick="openAt(0)">▶ Xem các dáng <span>→</span></button>'
      : "")
  );
}
function coverArt(name) {
 const art = /cưới|đôi/i.test(name) ? '<circle cx="40" cy="44" r="20"/><circle cx="61" cy="44" r="20"/><path d="M49 22l-8-9 4-5h10l4 5-10 9M42 13h16"/>'
 : /kỷ yếu|tốt nghiệp/i.test(name) ? '<path d="M8 33l42-19 42 19-42 18zM24 41v16q26 17 52 0V41M89 35v22l-3 8h6l-3-8"/>'
 : /cá nhân|chân dung/i.test(name) ? '<path d="M20 67q5-13 20-14l1-9q-14-17-4-28 12-13 24 0 5 5 3 12l5 9-5 2-1 7q-1 5-10 3l3 7 20 11M34 26q13 1 20-13M31 34q-1-26 19-26"/>'
 : '<path d="M12 23h21l6-9h22l6 9h21v42H12z"/><circle cx="50" cy="43" r="15"/>';
 return '<svg class="art" aria-hidden="true" viewBox="0 0 100 82">'+art+'</svg>';
}
function render() {
  $(".tools").hidden = page !== 0;
  $("nav").innerHTML = ["Thư viện", "Tìm ảnh", "Đã lưu", "Buổi chụp"]
    .map(
      (n, i) =>
        '<button class="' +
        (page === i ? "active" : "") +
        '" onclick="go(' +
        i +
        ')">' +
        icon(i) +
        n +
        "</button>",
    )
    .join("");
  $("nav").children[page]?.setAttribute("aria-current","page");
  let dir = albums.find((v) => v.id === cat),
    s = current();
  let body =
    page === 0
      ? (!dir
          ? s
            ? hero(s)
            : '<button class="mini flex" onclick="createShoot()"><b>＋ Tạo buổi chụp</b><span>Lên danh sách dáng →</span></button>'
          : "<button class=minor onclick=\"go(0,'" +
            (dir.parents.at(-2) || "") +
            "')\">← " +
            esc(dir.path.split(" / ").slice(0, -1).join(" / ") || "Trang chủ") +
            "</button>") +
        "<div class=row><h2>" +
        esc(dir?.path.split(" / ").pop() || "Bộ sưu tập") +
        '</h2><button onclick="sync()">↻ Làm mới</button></div><div id=status class=msg></div><div id=foldersGrid class=grid></div>'
      : page === 1
        ? '<h2>Tìm ảnh</h2><input type=search aria-label="Tìm theo tên hoặc concept" id=query placeholder="Tên ảnh, thể loại hoặc concept…" oninput="q=this.value;gallery()">'
        : page === 2
          ? '<div class=row><h2>Ảnh yêu thích</h2><button onclick="go(1)">＋ Tìm ảnh</button></div>'
          : shootPanel();
  $("main").innerHTML =
    "<div id=identity></div>" + body + "<div id=gallery></div>";
  badge();
  statusText();
  if (page === 1) $("#query").value = q;
  if (page === 0) {
    let sub = albums.filter((v) => (v.parents.at(-2) || "") === cat);
    $("#foldersGrid").innerHTML = sub
      .map((v, i) => {
        let photos = items.filter((p) => p.parents.includes(v.id)),
          cover =
            photos.find(
              (p) =>
                p.parents.at(-1) === v.id && p.name.toLowerCase() === "cover",
            ) || photos[0],
          count = albums.filter((z) => z.parents.at(-2) === v.id).length;
        return (
          '<button class="tile tone' +
          (i % 4) +
          '" onclick="go(0,\'' +
          v.id +
          "')\">" +
          (cover ? picture(cover) : "<span class=motif>✳</span>") +
          "<div class=label>" +
          esc(v.path.split(" / ").pop()) +
          "<span>" +
          (count ? count + " concept · " : "") +
          photos.length +
          " ảnh</span></div></button>"
        );
      })
      .join("");
  }
  gallery();
}
function gallery() {
  let shown = shared[sharedIndex];
  list =
    page === 0
      ? items.filter((p) => (p.parents.at(-1) || "") === cat)
      : page === 1
        ? items.filter((p) =>
            norm(p.path + " " + p.name).includes(norm(q.trim())),
          )
        : page === 2
          ? chosen("fav")
          : shown
            ? shown.set.map(get).filter(Boolean)
            : chosen("set");
  let g = $("#gallery");
  g.className = list.length ? "grid" : "";
  if (!list.length) {
    g.innerHTML =
      page === 0 && $("#foldersGrid").children.length
        ? ""
        : "<div class=empty>" +
          (busy
            ? "Đang tải thư viện…"
            : page === 0
              ? "Chưa có ảnh. Thành viên studio có thể tải ảnh trong Studio."
              : page === 1
                ? "Không có ảnh phù hợp. Hãy thử tên album hoặc từ khóa khác."
                : page === 2
                  ? "Chạm trái tim trên ảnh để lưu tại đây."
                  : shown
                    ? "Chưa có ảnh khả dụng."
                    : current()
                      ? "Chạm dấu + trên ảnh để thêm vào buổi chụp."
                      : "Chọn “Tạo mới” để lập danh sách dáng cho buổi chụp.") +
          "</div>";
    return;
  }

  g.innerHTML = list
    .map((p, j) => {
      let on = state.fav.includes(p.id),
        add = state.set.includes(p.id);
      if (shown)
        return (
          '<div class=wrap><button class=photo aria-label="Xem ' +
          title(p) +
          '" onclick="openAt(' +
          j +
          ')">' +
          picture(p) +
          "</button><span class=cap>" +
          title(p) +
          "</span></div>"
        );
      return (
        '<div class=wrap><button class=photo aria-label="Xem ' +
        title(p) +
        '" onclick="openAt(' +
        j +
        ')">' +
        picture(p) +
        '</button><button aria-label="Yêu thích" aria-pressed="' +
        on +
        '" class="heart ' +
        (on ? "on" : "") +
        "\" onclick=\"toggle('fav',list[" +
        j +
        '])">' +
        icon(2) +
        '</button><button class="heart add ' +
        (add ? "added" : "") +
        '" aria-label="' +
        (add ? "Bỏ khỏi" : "Thêm vào") +
        " buổi chụp\" onclick=\"toggle('set',list[" +
        j +
        '])">' +
        (add ? "✓" : "+") +
        "</button><span class=cap>" +
        (state.done.includes(p.id) ? "✓ " : "") +
        title(p) +
        "</span><span class=meta>" +
        esc(p.path) +
        "</span></div>"
      );
    })
    .join("");
}
function randomPose() {
  if (list.length) openAt(Math.floor(Math.random() * list.length));
  else if (items.length) {
    go(1);
    openAt(Math.floor(Math.random() * list.length));
  } else go(1);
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
  if (!document.hidden && !d.open && Date.now() - last >= 300000) sync();
}
setInterval(refresh, 10000);
document.addEventListener("visibilitychange", refresh);
sync();
render();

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
