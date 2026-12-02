# KỊCH BẢN SỬ DỤNG & NGHIỆM THU (UAT)

Tài liệu dành cho người kiểm thử nghiệp vụ (Admin, Trưởng trọng tài, Trọng tài, Đội, OBS). Mỗi kịch bản có mã
`UAT-xx`, các bước thao tác và **kết quả mong đợi**. Ghi lỗi theo mẫu ở cuối tài liệu.

## 1. Môi trường UAT

| Mục | Giá trị |
|---|---|
| Địa chỉ | `http://<IP máy chủ UAT>:55555/` – hiện tại `http://192.168.1.5:55555/` (Wi-Fi) hoặc `http://192.168.1.12:55555/` (dây mạng). Chỉ máy cùng mạng LAN truy cập được |
| Trình duyệt | Chrome / Edge bản mới. Mỗi người kiểm thử dùng một hồ sơ trình duyệt riêng (hoặc cửa sổ ẩn danh) cho mỗi tài khoản |
| Tài khoản | Do quản trị UAT cung cấp riêng (file `.local/uat-accounts.md` trên máy chủ, không đưa lên Git) |
| Dữ liệu có sẵn | Giải `UAT Championship …`, mùa `Mùa 1`, 4 đội (UAT Phoenix `PHX`, UAT Tiger `TGR`, UAT Dragon `DRG`, UAT Falcon `FLC`), mỗi đội 5 tuyển thủ chính + 1 dự bị, 2 trọng tài được phân công, 2 trận đã xếp lịch: `S1-M001` PHX vs TGR (BO3), `S1-M002` DRG vs FLC (BO1), 130 tướng kèm ảnh |
| Swagger (cho kỹ thuật) | `http://<IP>:55555/swagger` |

| Vai trò | Tài khoản (mẫu tên) | Dùng để |
|---|---|---|
| Admin | `admin` | Quản trị người dùng, quyền, thiết bị, đồng bộ tướng, cấu hình |
| Trưởng trọng tài | `lead…` | Quản lý giải, xếp lịch, duyệt thay đổi, xử phạt |
| Trọng tài | `ref1…`, `ref2…` | Điều hành trận |
| OBS | `obs1…`, `obs2…` | Xem trực tiếp, xác nhận thông báo |
| Đội | `teamphx…`, `teamtgr…`, `teamdrg…`, `teamflc…` | Tham gia trận trong phòng chiến thuật |

> Tài khoản Đội **chỉ đăng nhập được trên máy đã đăng ký thiết bị** (UAT-03).

## 2. Chuẩn bị (quản trị UAT – một lần)

1. Khởi động: `docker compose -p amos-uat -f deploy/docker-compose.local.yml --env-file deploy/.env.uat up -d --build`
2. Nạp dữ liệu (đã chạy): `python -I deploy/uat/seed_uat.py --base http://localhost --admin-user admin --admin-password <mật khẩu> --accounts-out .local/uat-accounts.md`
3. Kiểm tra: `http://<IP>:55555/health` trả `Healthy`.
4. Cổng web: `HTTP_PORT=55555` trong `deploy/.env.uat` (dải 55553–55555 dành cho UAT). Tường lửa Windows chỉ mở cho
   mạng LAN – chạy một lần bằng PowerShell **quyền Administrator**:
   `New-NetFirewallRule -DisplayName "AMOS UAT 55553-55555 (LAN)" -Direction Inbound -Protocol TCP -LocalPort 55553-55555 -RemoteAddress LocalSubnet -Action Allow`
   (`LocalSubnet` = chỉ máy cùng dải mạng, không mở ra Internet; không cần port forwarding trên router).
5. Xem log: `docker compose -p amos-uat -f deploy/docker-compose.local.yml logs -f backend`
6. Dừng: `... down` (giữ dữ liệu) · Làm lại từ đầu: `... down -v` rồi bước 1–2 (**xóa toàn bộ dữ liệu UAT**).

## 3. Kịch bản

### A. Đăng nhập, phân quyền, ngôn ngữ

**UAT-01 – Đăng nhập theo vai trò**
1. Đăng nhập lần lượt bằng mỗi tài khoản (trừ Đội).
2. Quan sát menu bên trái.
- Mong đợi: mỗi vai trò chỉ thấy chức năng được phép (OBS không thấy Quản trị; Trọng tài không thấy Người dùng/Quyền).
  Sai mật khẩu → thông báo lỗi, không lộ tài khoản có tồn tại hay không. Đăng nhập sai liên tục → bị tạm chặn (giới hạn/phút).

**UAT-02 – Ngôn ngữ**
1. Đổi ngôn ngữ ở góc trên (Tiếng Việt, English, ไทย, Bahasa Indonesia, 繁體中文, 简体中文).
- Mong đợi: toàn bộ giao diện và thông báo lỗi đổi theo; tên tướng hiển thị tên mặc định. Ghi lại câu dịch sai/khó hiểu.

**UAT-03 – Đăng ký thiết bị phòng chiến thuật**
1. Trên máy của phòng chiến thuật Đội PHX: đăng nhập **Admin** → Quản trị → Thiết bị → *Đăng ký trình duyệt này*
   (loại Strategy Room, vai trò được phép: Team, duyệt ngay). Ghi lại mã bí mật (hiển thị một lần).
2. Đăng xuất Admin, đăng nhập `teamphx…` trên cùng máy.
3. Thử đăng nhập `teamphx…` trên một máy **chưa** đăng ký.
- Mong đợi: bước 2 thành công; bước 3 bị từ chối vì thiết bị chưa đăng ký. Làm tương tự cho máy Đội TGR (và DRG/FLC nếu test trận 2).

**UAT-04 – Quản lý người dùng & phiên**
1. Admin tạo một người dùng mới, gán vai trò, đặt lại mật khẩu, khóa tài khoản.
2. Admin → Phiên đăng nhập → *Đăng xuất mọi nơi* một tài khoản đang mở trên máy khác.
- Mong đợi: tài khoản bị khóa không đăng nhập được; máy bị buộc đăng xuất về trang đăng nhập ngay, có thông báo lý do.

### B. Tướng và giải đấu

**UAT-05 – Danh sách tướng**
1. Mở Tướng: tìm kiếm, lọc theo lớp (Đấu sĩ, Đỡ đòn, Pháp sư, Sát thủ, Trợ thủ, Xạ thủ).
2. Admin mở Đồng bộ tướng → xem lịch sử lần đồng bộ.
- Mong đợi: 130 tướng, có ảnh đại diện; lịch sử ghi số tướng tạo/cập nhật/lỗi.

**UAT-06 – Cấu trúc giải đấu**
1. Trưởng trọng tài mở giải UAT: xem mùa, đội, roster; thêm một tuyển thủ dự bị; chuyển nhượng một tuyển thủ sang đội khác.
2. Tắt một tướng cho giải (danh sách tướng bị cấm).
- Mong đợi: lịch sử roster/chuyển nhượng được giữ; tướng bị tắt không chọn được trong Draft của giải này.

**UAT-07 – Xếp lịch thủ công**
1. Trưởng trọng tài tạo trận mới (không cần giai đoạn/bảng), đặt BO, thời gian, trọng tài phụ trách; sửa và hoãn một trận.
- Mong đợi: trận xuất hiện ở Lịch thi đấu của trọng tài được phân công; trọng tài chỉ xem, không sửa lịch.

### C. Điều hành trận (luồng chính) – trận `S1-M001` PHX vs TGR (BO3)

Cần 4 người/máy: Trọng tài (`ref1…`), Đội PHX, Đội TGR (đã đăng ký thiết bị), OBS (`obs1…`).

**UAT-08 – Chuẩn bị và vào phòng**
1. Trọng tài mở Bàn trọng tài → chọn `S1-M001` → Chuẩn bị: chọn bên (Xanh/Đỏ), đội hình 5 người mỗi đội.
2. Hai Đội đăng nhập.
- Mong đợi: Đội tự vào phòng trận; Trọng tài thấy trạng thái kết nối của từng đội; OBS nhận thông báo "trận đã chuẩn bị"
  (cần xác nhận). Chỉ một trận được hoạt động tại một thời điểm (chuẩn bị `S1-M002` lúc này bị từ chối).

**UAT-09 – Bắt đầu và Ban/Pick**
1. Trọng tài bấm Bắt đầu (cả hai đội đã vào). Thử Bắt đầu khi một đội chưa vào → yêu cầu Force Start có lý do.
2. Trọng tài nhập Ban/Pick theo thứ tự (8 Ban + 10 Pick), gán tuyển thủ cho từng Pick, Lưu Draft.
- Mong đợi: Đội và OBS thấy Draft cập nhật gần như tức thì; chọn tướng đã dùng hoặc tướng bị tắt bị chặn (chế độ Strict).

**UAT-10 – Kết thúc ván và xác nhận của Đội**
1. Trọng tài Kết thúc Game 1: chọn đội thắng, thời lượng, (thống kê nếu bắt buộc).
2. Cửa sổ xác nhận mở: đội thua chọn bên; mỗi đội chọn đội hình (có thể thay người), nhập **mật khẩu** để xác nhận.
3. Thử xác nhận với mật khẩu sai.
- Mong đợi: đồng hồ đếm ngược hiển thị như nhau ở mọi máy; đội kia không thấy lựa chọn chưa xác nhận của đối thủ; mật khẩu
  sai bị từ chối; khi cả hai xác nhận, Game 2 sẵn sàng với bên/đội hình mới.

**UAT-11 – Global Ban/Pick**
1. Ở Game 2, thử cho PHX chọn lại tướng PHX đã chọn ở Game 1.
- Mong đợi: bị chặn với thông báo Global Ban/Pick; TGR vẫn được chọn tướng đó.

**UAT-12 – Kết thúc trận**
1. Chơi đến khi một đội thắng 2 ván → Kết thúc trận.
- Mong đợi: tỷ số chính thức đúng; hai tài khoản Đội bị **tự động đăng xuất** trên mọi thiết bị; lịch sử trận đầy đủ.

### D. Tình huống ngoại lệ

**UAT-13 – Hết giờ xác nhận**: để đồng hồ xác nhận về 0 khi một đội chưa xác nhận → hệ thống áp dụng theo cấu hình
(giữ đội hình/bên cũ), ghi nhận đội quá hạn, Trọng tài thấy cảnh báo.

**UAT-14 – Trọng tài hỗ trợ (Assist) và Override**: Trọng tài xác nhận thay một đội (Assist, có lý do); tạo Override
thay đổi bên/đội hình sau khi đã xác nhận → đội đối phương chấp nhận/từ chối; để Override hết hạn.
- Mong đợi: mọi thao tác có lý do và hiện trong Audit Log; Override chỉ có hiệu lực khi đối phương chấp nhận.

**UAT-15 – Remake**: Remake ván đang chơi (lỗi kỹ thuật) → Draft mới, số ván chính thức không tăng; Remake có Draft giữ nguyên.

**UAT-16 – Hidden Draft (Ultimate Battle)**: bật Hidden Draft cho ván quyết định → OBS và đội đối phương không thấy lựa chọn
cho đến khi hết giờ/lưu cả hai bên.

**UAT-17 – Mất kết nối**: rút mạng một máy Đội 30 giây rồi cắm lại.
- Mong đợi: máy hiện "Mất kết nối/Đang kết nối lại", sau đó tự đồng bộ lại đúng trạng thái; Trọng tài thấy trạng thái kết nối đổi.

### E. Kỷ luật, phê duyệt

**UAT-18 – Sự cố, vi phạm, xử phạt**: Trọng tài ghi Sự cố (kèm ảnh bằng chứng), ghi Vi phạm, đề xuất Xử phạt;
Trưởng trọng tài duyệt; thử xử thua ván/xử thua trận/Walkover.
- Mong đợi: kết quả trận cập nhật theo xử phạt; thu hồi xử phạt trả lại kết quả; bằng chứng chỉ nhân sự kỷ luật xem được.

**UAT-19 – Yêu cầu thay đổi (Approval)**: Trọng tài gửi yêu cầu sửa kết quả/đội hình sau trận → Trưởng trọng tài duyệt/từ chối.
- Mong đợi: chỉ áp dụng sau khi được duyệt; OBS nhận thông báo cần xác nhận khi kết quả đổi.

**UAT-20 – Thông báo OBS**: OBS mở Thông báo, xác nhận (Acknowledge); Trọng tài xem trạng thái xác nhận theo từng tài khoản OBS.
- Mong đợi: chưa xác nhận không chặn trọng tài bắt đầu ván tiếp theo.

### F. Bảng xếp hạng, Competition Engine, nhật ký

**UAT-21 – Bảng xếp hạng**: sau trận `S1-M001` và `S1-M002`, mở Bảng xếp hạng: điểm, tie-breaker, xếp hạng thủ công,
công bố. Tạo giai đoạn vòng tròn (Competition Engine) cho 4 đội, sinh lịch, chạy một trận.
- Mong đợi: xếp hạng tự động không ghi đè xếp hạng thủ công; bản công bố có lịch sử.

**UAT-22 – Audit Log**: Admin/Trưởng trọng tài lọc Audit Log theo trận/người thao tác.
- Mong đợi: các thao tác quan trọng (đăng nhập, Force Start, Override, xử phạt, duyệt…) đều có người, thời điểm, lý do; không có mật khẩu/token.

## 4. Mẫu ghi lỗi

| Trường | Nội dung |
|---|---|
| Mã kịch bản | UAT-xx |
| Vai trò / tài khoản | |
| Máy / trình duyệt | |
| Các bước tái hiện | 1. … 2. … |
| Kết quả thực tế | (ảnh chụp màn hình, mã lỗi hiển thị nếu có, giờ xảy ra) |
| Kết quả mong đợi | |
| Mức độ | Nghiêm trọng / Cao / Trung bình / Thấp |

Mã lỗi hiển thị (ví dụ `MATCH_ANOTHER_ACTIVE`) tra trong `docs/api/error-codes.md`. Kèm thời điểm để đội kỹ thuật đối chiếu log.
