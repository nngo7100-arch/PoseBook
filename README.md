# Posebook

[Xem PoseBook trực tuyến](https://posebook-vercel.vercel.app/)

Thư viện tạo dáng cho studio, sử dụng HTML, CSS và JavaScript. Khách duyệt album và lưu lựa chọn trên thiết bị. Thành viên đã đăng nhập có thể quản lý ảnh Google Drive, đồng bộ mục yêu thích và chia sẻ buổi chụp.

## Chạy thử

Cài Node.js 20 trở lên và npm. Từ thư mục dự án, chạy lần lượt

    npm ci
    npm run dev

Mở http://127.0.0.1:4173 rồi dùng Ctrl+C để dừng. Sau khi sửa mã hãy khởi động lại. Máy chủ thử nghiệm chỉ phục vụ giao diện tĩnh. Trên localhost và tên miền xem trước, thư viện mặc định trống và kết nối Drive bị tắt để tránh ghi nhầm dữ liệu của studio.

    npm test
    npm run build

Bài kiểm tra dùng dữ liệu giả để kiểm tra tách tài khoản, chia sẻ, thu hồi và xung đột phiên bản. Build xuất website vào dist. Thư mục này không chứa mã máy chủ Google.

## Cấu trúc

- index.html và style.css chứa bố cục di động, biểu mẫu và phong cách.
- gallery.js đọc danh mục, hiển thị ảnh, xử lý lựa chọn và đồng bộ.
- admin.js quản lý tải nhiều ảnh, nén JPEG cạnh dài tối đa 1600 px và kết nối Google.
- Code.gs là bản máy chủ Apps Script dành cho người phát triển. Bản này đọc cấu hình từ Script Properties và dùng trang xác nhận đăng nhập tối giản thay cho giao diện quản lý cũ riêng trên Google.
- studio.json chứa ba địa chỉ công khai của website. Đừng đặt mật khẩu, token, email cá nhân hoặc khóa riêng trong tệp này.
- vercel.json định tuyến /albums/ đến danh sách thư mục Google Drive công khai. Nếu Google đổi HTML, cần kiểm tra lại bộ đọc danh sách trong gallery.js.

## Cấu hình cho studio riêng

1. Tạo một thư mục Drive riêng cho ảnh được phép công bố. Cho phép bất kỳ ai có liên kết xem. Các thư mục con tạo thành album. Ảnh cover.jpg được ưu tiên làm bìa.
2. Tạo dự án Google Apps Script riêng và sao chép Code.gs. Trong Project Settings → Script Properties, đặt ROOT_FOLDER_ID bằng mã thư mục, OWNER_EMAIL bằng email chủ studio viết thường và SITE_ORIGIN bằng tên miền HTTPS chính thức có giao thức và không có dấu / cuối. Không chia sẻ quyền sửa mã Apps Script cho khách.
3. Deploy dưới dạng Web app, chạy bằng danh tính người truy cập, yêu cầu tài khoản Google. Cấp quyền chỉnh sửa thư mục gốc cho từng thành viên tin cậy. Apps Script có thể yêu cầu quyền Drive trên toàn tài khoản. Xem kỹ trước khi cấp. Chỉ kết nối với dự án bạn kiểm soát.
4. Sửa origin, folder và webApp trong studio.json cho khớp với SITE_ORIGIN, ROOT_FOLDER_ID và URL kết thúc bằng /exec. Build và triển khai bằng Vercel. Trình duyệt phải cho phép kết nối Google trong khung nhúng.
5. Dùng ảnh thử kiểm tra đăng nhập, tải ảnh, tạo buổi chụp, chia sẻ, thu hồi và xóa ảnh thử. Khách vẫn có thể xem tất cả ảnh công khai. Quyền chia sẻ chỉ giới hạn danh sách lựa chọn. Script Properties có giới hạn dung lượng, phù hợp studio nhỏ.

## Phát triển và triển khai

Tạo nhánh từ main, sửa mã, chạy npm test và npm run build, sau đó mở pull request. Chỉ người có quyền trên dự án mới được hợp nhất. Kiểm tra kỹ thay đổi liên quan đến quản trị, tên miền và phân quyền.

Trong Vercel → Project Settings → Git, kết nối đúng kho với nhánh sản xuất main. Khi kết nối đã hoạt động, Vercel chạy npm run build trên các commit được phép và phát hành dist khi kiểm tra thành công. Không cần đưa Vercel token vào GitHub. Kiểm tra Deployments để đối chiếu commit và trạng thái Ready. Có thể quay lại bản ổn định trước đó trong Vercel.

Vercel chỉ cập nhật website. Để thay đổi phần máy chủ, kiểm tra Code.gs trên dự án Google thử nghiệm trước, cấu hình ba thuộc tính nêu trên rồi cập nhật phiên bản Web app hiện có để giữ URL. Không xóa các thuộc tính dữ liệu pb: và data:. Không thêm dữ liệu studio, tệp .env hay thông tin xác thực vào Git.
