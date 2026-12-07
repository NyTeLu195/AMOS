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
   **IP thật của người dùng (Docker Desktop trên Windows):** cổng publish của Docker Desktop che địa chỉ người truy cập,
   nên mọi phiên đăng nhập / nhật ký đều ghi `172.x.0.1`. Cách xử lý: **Caddy** chạy trên máy Windows nghe cổng 55555 và
   chuyển vào container với `X-Forwarded-For` (cấu hình `deploy/uat/Caddyfile`):
   - `deploy/.env.uat`: `HTTP_PORT=127.0.0.1:55554` (chỉ Caddy vào được container) và `NGINX_TRUSTED_PROXY=172.16.0.0/12`.
   - `caddy.exe` (bản chính thức, `.local/caddy/`) chạy ẩn bằng Task Scheduler `AMOS UAT Caddy` khi đăng nhập Windows
     (cùng lúc với Docker Desktop). Khởi động lại: `Start-ScheduledTask 'AMOS UAT Caddy'`.
   - Server Linux chạy Docker trực tiếp không cần bước này (`HTTP_PORT=55555`, không đặt `NGINX_TRUSTED_PROXY`).
5. Xem log: `docker compose -p amos-uat -f deploy/docker-compose.local.yml logs -f backend`
6. Dừng: `... down` (giữ dữ liệu) · Làm lại từ đầu: `... down -v` rồi bước 1–2 (**xóa toàn bộ dữ liệu UAT**).
7. **Sao lưu / khôi phục** – test thật trên một trận rồi trả mọi thứ về như cũ (kể cả mã trận):
   - Trước khi test: `powershell -ExecutionPolicy Bypass -File deploy\uat\uat-snapshot.ps1 save -Name truoc-test`
   - Sau khi test: `powershell -ExecutionPolicy Bypass -File deploy\uat\uat-snapshot.ps1 restore -Name truoc-test`
   - Danh sách: `powershell -ExecutionPolicy Bypass -File deploy\uat\uat-snapshot.ps1 list` (lưu tại `.local\uat-backups\`, không đưa lên Git).
   - Sao lưu gồm database và toàn bộ file (logo, ảnh tướng, bằng chứng). Khôi phục xóa **mọi thứ** phát sinh sau thời
     điểm sao lưu (trận, Ban/Pick, kỷ luật, audit log, tài khoản/thiết bị mới); mọi người phải đăng nhập lại; backend
     dừng khoảng 10–20 giây.
   - Bản `baseline` (2/12 11:39): UAT sau khi nạp AIC 2026, logo và ban huấn luyện.
8. **Reset một trận** (nhanh hơn khôi phục, chỉ ảnh hưởng trận đó) – Trưởng trọng tài hoặc Admin: Lịch thi đấu hoặc Bàn
   trọng tài → trận → **Reset trận** → xem danh sách dữ liệu sẽ xóa → nhập lý do và gõ lại mã trận (ví dụ `AIC26-M001`).
   Trận về "Đã lên lịch", 0–0, giữ mã/đội/lịch/BO/cấu hình; chuẩn bị và chơi lại được ngay. Không reset được khi trận đã
   có sự cố/vi phạm/xử phạt, hoặc trận nhánh đấu đã đưa đội sang trận sau (reset trận sau trước). Chỉ bật trên UAT
   (`MATCH_RESET_ENABLED=true` trong `deploy/.env.uat`); mỗi lần reset ghi Audit Log `Match.Reset`.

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
- Mong đợi: Đội tự vào phòng trận; Trọng tài thấy trạng thái kết nối của từng đội. OBS **không** nhận thông báo "trận đã
  chuẩn bị" (ADR-044); khi bắt đầu trận, OBS nhận "Trận … đã bắt đầu · Ván 1 – Xanh: …, Đỏ: …". Chỉ một trận được hoạt động tại một thời điểm (chuẩn bị `S1-M002` lúc này bị từ chối).

**UAT-09 – Bắt đầu và Ban/Pick**
1. Trọng tài bấm Bắt đầu (cả hai đội đã vào). Thử Bắt đầu khi một đội chưa vào → yêu cầu Force Start có lý do.
2. Trọng tài nhập Ban/Pick theo thứ tự (8 Ban + 10 Pick), gán tuyển thủ cho từng Pick, Lưu Draft.
- Mong đợi: Đội và OBS thấy Draft cập nhật gần như tức thì; chọn tướng đã dùng hoặc tướng bị tắt bị chặn (chế độ Strict).

**UAT-10 – Kết thúc ván và xác nhận của Đội**
1. Trọng tài Kết thúc Game 1: chọn đội thắng, thời lượng, (thống kê nếu bắt buộc).
2. Cửa sổ xác nhận mở: đội thua chọn bên; mỗi đội chọn đội hình (có thể thay người), nhập **mật khẩu** để xác nhận.
3. Thử xác nhận với mật khẩu sai.
   (Nếu mùa/giai đoạn tắt **Xác nhận của đội bằng mật khẩu**, hộp xác nhận không hỏi mật khẩu – chỉ áp dụng cho trận chuẩn bị
   sau khi đổi cấu hình. "Xác nhận điều chỉnh bằng mật khẩu" là cấu hình khác, dành cho Override ở UAT-14.)
- Mong đợi: đồng hồ đếm ngược hiển thị như nhau ở mọi máy; đội kia không thấy lựa chọn chưa xác nhận của đối thủ; mật khẩu
  sai bị từ chối; khi cả hai xác nhận, Game 2 sẵn sàng với bên/đội hình mới.

**UAT-10b – Đối thủ xác nhận đã nhận thông tin**
1. Ở UAT-10, đội thua chọn bên sân và/hoặc một đội thay người rồi xác nhận.
- Mong đợi: máy của **đội còn lại** hiện popup "Thông tin từ đối thủ" ("TGR chọn bên sân · Ván 2 – TGR [BÊN XANH] · Đội
  bạn [BÊN ĐỎ]" / "PHX thay người · Ván 2 – SP · IN B · OUT A") với nút **Đã nhận thông tin**;
  bấm xong khung biến mất trên mọi máy của đội đó. OBS cũng nhận thông báo cần xác nhận. Trọng tài: khung "Xác nhận đã
  nhận thông tin (OBS & đội)" hiển thị từng tài khoản đã/chưa xác nhận. Đội tự đổi thì không nhận yêu cầu xác nhận.

**UAT-12b – Bổ sung thống kê sau khi kết thúc ván**
1. Kết thúc một ván mà **không nhập K/D/A** (hoặc nhập thiếu).
2. Ở Bàn trọng tài, bảng "Các ván đấu" → nút **Bổ sung / sửa thống kê** của ván đó; nhập K/D/A, MVP, ghi lý do → **Lưu thống kê**.
- Mong đợi: form điền sẵn số liệu đã nhập; không đổi được đội thắng; thiếu lý do thì không lưu được; sau khi lưu, phần
  "Thống kê · Ván N" hiện số mới trên mọi máy (OBS, đội nếu trận còn diễn ra); làm được cả khi trận đã kết thúc; Nhật ký
  kiểm toán có dòng "Sửa thống kê ván" kèm lý do và giá trị cũ/mới.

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
điều chỉnh bên sân/đội hình sau khi đã xác nhận → chính đội được điều chỉnh chấp nhận/từ chối (đội còn lại chỉ xem trạng thái, rồi xác nhận đã nhận thông báo khi thay đổi được áp dụng); để Override hết hạn.
- Mong đợi: mọi thao tác có lý do và hiện trong Audit Log; Override chỉ có hiệu lực khi đội được điều chỉnh chấp nhận; đội còn lại nhận thông báo đổi bên/thay người cần xác nhận đã nhận (ADR-052).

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

**UAT-20b – Màn hình OBS gọn (ADR-044)**
1. Chơi một trận BO3: đội được quyền chọn bên sân lúc chọn bên khác ván trước, lúc chọn như ván trước; có thay người giữa các ván.
- Mong đợi: khung Thông báo của OBS chỉ có: bắt đầu trận, "Ván N: X chọn bên Đỏ" (mọi lần chọn bên: OBS và đội còn
  lại đều phải bấm "Đã nhận thông tin"; đội còn lại thấy "X chọn bên sân · Ván N" – không dùng chữ "đổi bên"),
  "Ván N: X thay người · Rừng: B IN · A OUT" (cần xác nhận), kết thúc trận kèm tỉ số. Không
  còn thông báo bắt đầu/kết thúc ván, đồng hồ, override…; không còn khung "Thay đổi gần đây".
2. Đầu màn OBS gọn (một hàng): tỉ số màu đen nằm giữa hai thẻ đội, dưới là "Thể thức BO3 · Ván N"; mỗi thẻ đội chỉ một
   hàng huy hiệu (bên sân, trạng thái xác nhận); đồng hồ xác nhận là thanh mỏng. Khung **Đội hình xuất phát**: mỗi đội một
   thẻ có logo + tên đội lớn, viền màu bên sân, vị trí viết tắt DSL / JUG / MID / ADL / SP; tuyển thủ vào sân được tô sáng, hiển thị chip xanh lá "<người vào> IN" và chip đỏ "<người ra> OUT"
   (giống thông báo thay người; thông báo chọn bên hiện tên bên trong chip màu Xanh/Đỏ).
3. Khung **Cấm/Chọn trực tiếp** mặc định thu gọn; bấm Mở rộng/Thu gọn, tải lại trang vẫn giữ lựa chọn.
4. Khung **Global Ban/Pick** hiển thị ảnh tướng lớn; bấm các nút chất tướng (Đấu sĩ, Trợ thủ…) → mỗi danh sách chỉ còn tướng
   thuộc chất đó, số đếm dạng "2/10"; nút Sao chép vẫn sao chép đủ danh sách. Thứ tự khung: ván 1 (chưa đội nào dùng
   tướng) → Đội hình ở trên, Global Ban/Pick xuống cuối trang; từ ván 2 nếu **không** thay người → Global Ban/Pick lên
   đầu (ngay dưới tỉ số), Đội hình ghi "Không thay người so với ván trước"; có thay người → Đội hình trước, Global Ban/Pick ngay sau.
5. Mở trận đã kết thúc ở tab **Lịch sử trận đấu** → cuối bảng "Các ván" mở "Cấm/Chọn · Ván N".
- Mong đợi: thấy đủ cấm/chọn của từng ván (tướng, tuyển thủ); ván có đấu lại có nút chuyển giữa các lần đấu (lần chính thức
  được chọn sẵn). Bàn trọng tài và phòng thi đấu của đội cũng có phần này.

**UAT-20c – Phòng thi đấu của đội theo chuẩn OBS (ADR-045)**
1. Đăng nhập tài khoản đội trên thiết bị phòng thi đấu khi trận đang diễn ra.
- Mong đợi: đầu trang giống OBS (logo, tên đội, bên sân, tỉ số ở giữa, huy hiệu "Đội của bạn"); khung Đội hình xuất phát
  dạng thẻ (DSL/JUG/MID/ADL/SP, chip IN/OUT); khung **Thông báo** bên phải (lọc "Chỉ trận này", nút xác nhận đã nhận).
2. Khi cửa sổ xác nhận mở: popup **Xác nhận · Ván N** tự mở (chọn bên nếu được quyền, đội hình, Lưu lựa chọn, Xác nhận).
   Đóng popup → trên trang còn thanh "Xác nhận · Ván N" (đồng hồ, bên sân, trạng thái đối thủ) với nút **Mở form xác nhận**.
   Bấm Xác nhận → popup mật khẩu (nếu bật); bấm Hủy → quay lại form, lựa chọn vẫn giữ.
3. Đối thủ chọn/giữ bên hoặc thay người → popup **Thông báo từ đối thủ** với nút "Đã nhận thông tin"; đóng popup → thanh vàng
   "N thông báo từ đối thủ…" với nút Xem. Override của trọng tài: thanh trạng thái + popup đề xuất (Chấp nhận / Từ chối).
   Chỉ một popup hiển thị tại một thời điểm.
4. Trọng tài: thẻ **Giao diện đội tuyển** ở bàn trọng tài → bỏ chọn "Hiện Global Ban/Pick" / "Hiện bảng Các ván".
- Mong đợi: màn hình của cả hai đội ẩn/hiện khung tương ứng ngay (không cần tải lại); OBS và bàn trọng tài vẫn thấy đủ;
  nhật ký có `Match.TeamView`.

**UAT-20d – Ẩn/hiện Ban/Pick live; điều chỉnh áp dụng ngay (ADR-046)**
1. Bàn trọng tài → thẻ **Giao diện đội tuyển** → bỏ chọn "Hiện Ban/Pick live".
- Mong đợi: khung Cấm/Chọn trên màn hình cả hai đội biến mất ngay (không cần tải lại); OBS và trọng tài vẫn thấy.
2. Đăng nhập Referee Lead/Admin (có quyền `Matches.OverrideWithoutAcceptance`), sau khi đội đã xác nhận → **Điều chỉnh (sau xác nhận)**.
- Mong đợi: có ô "Áp dụng ngay, không cần đội đối phương chấp nhận". Chọn ô → nút đổi thành "Áp dụng điều chỉnh" (màu đỏ),
  ghi chú phía trên đổi sang cảnh báo.
3. Đổi bên sân hoặc thay người, nhập lý do, bấm Áp dụng điều chỉnh.
- Mong đợi: thay đổi có hiệu lực ngay, đội đối phương không nhận popup chấp nhận; hai đội và OBS nhận thông báo "trọng tài đã áp dụng
  điều chỉnh" cùng thông báo bên sân/thay người; lịch sử điều chỉnh ghi trạng thái "Đã áp dụng ngay"; nhật ký có lý do.
4. Đăng nhập tài khoản Referee (không có quyền) → mở cùng popup.
- Mong đợi: không có ô áp dụng ngay; điều chỉnh vẫn phải chờ đối thủ chấp nhận. Quyền có thể cấp thêm ở **Vai trò & quyền**.

**UAT-20e – App máy phòng chiến thuật (AMOS Team Desktop, ADR-047)**
Chuẩn bị: build app (`dotnet publish src/desktop/Amos.TeamDesktop -c Release -r win-x64 --self-contained -p:PublishSingleFile=true`),
chép `AmosTeamDesktop.exe` sang máy thử (cần WebView2 Runtime – có sẵn trên Windows 11).
1. Admin: **Thiết bị** → thẻ **PIN app phòng chiến thuật** → đặt PIN 4–8 chữ số, nhập lý do.
- Mong đợi: trạng thái "Đã đặt PIN"; nhật ký không chứa PIN.
2. Máy thử: chạy app lần đầu → Cài đặt mở ra. Nhập tên máy "Phòng chiến thuật 1", địa chỉ server, bấm Kiểm tra kết nối, rồi Đăng ký máy
   (đăng nhập Admin trong hộp thoại). Bật "Khởi động cùng Windows".
- Mong đợi: Thiết bị có máy mới loại "Máy phòng chiến thuật (app)", trạng thái Hoạt động; app về khay hệ thống, màn hình chờ
  "Đang chờ trọng tài chỉ định đội".
3. Bàn trọng tài (trận đã có 2 đội) → thẻ **Máy phòng chiến thuật** → chọn đội A cho "Phòng chiến thuật 1".
- Mong đợi: trong vài giây app tự đăng nhập tài khoản đội A, không hỏi mật khẩu; chấm xanh "Trực tuyến"; thẻ Kết nối của đội liệt kê máy.
4. Bàn trọng tài → thẻ Máy phòng chiến thuật → mở **Nhắc và khóa máy**: bật "Bắt buộc xác nhận mới dùng tiếp máy", khóa sau 30 giây, Lưu.
   Bấm X để ẩn app xuống khay, mở Chrome/YouTube. Trọng tài mở cửa sổ xác nhận cho ván.
- Mong đợi: app tự hiện lại phía trước (cửa sổ thường) với dải vàng 2 dòng Việt/Anh "Đội cần xác nhận bên sân và đội hình · còn … · máy khóa sau …" / "Your team must confirm side and lineup · … left · computer locks in …";
  đội vẫn thu nhỏ được (nút trên taskbar nháy, bong bóng ở khay nhắc mỗi 30 giây). Bàn trọng tài hiện "Đang nhắc đội".
  Hết 30 giây → app bật toàn màn hình, nằm trên Chrome, dải đỏ 2 dòng "Đội cần … để dùng lại máy" / "Your team must … to use this computer again"; Alt+Tab, phím Windows
  không thoát được; màn hình phụ bị che; bàn trọng tài hiện "Đang khóa máy". Đội xác nhận xong → app về khay như trước.
  Tương tự khi có điều chỉnh cần chấp nhận hoặc thông báo cần xác nhận đã đọc.
4b. Trong lúc máy đang khóa, trọng tài bấm **Mở khóa** ở bàn trọng tài.
- Mong đợi: trong 1–3 giây máy thoát toàn màn hình, vẫn còn dải vàng nhắc, không khóa lại cho việc này. Bấm **Ẩn cửa sổ** → app ẩn xuống khay.
  Có việc mới (ván sau) thì app lại hiện lên và khóa sau 30 giây.
4c. Tắt "Bắt buộc xác nhận" rồi mở cửa sổ xác nhận.
- Mong đợi: app chỉ hiện lên và nhắc, không bao giờ khóa. Cấu hình ở Thiết bị → "Nhắc và khóa máy phòng chiến thuật" là cùng một cài đặt.
5. Trong lúc bị khóa, bấm Ctrl+Shift+F12 → nhập PIN.
- Mong đợi: sai PIN không mở; đúng PIN mở khóa 2 phút rồi khóa lại nếu đội vẫn chưa xác nhận.
6. Khay hệ thống → Cài đặt / Thoát.
- Mong đợi: đều hỏi PIN. Ngắt mạng rồi thử lại: PIN đúng đã từng dùng trên máy vẫn mở được.
7. Trọng tài chọn "Chưa gán" (hoặc kết thúc / reset trận).
- Mong đợi: app đăng xuất, về màn hình chờ; đổi máy sang đội B thì đăng nhập đội B. Gán cùng đội cho máy khác thì máy cũ tự bỏ gán.
8. Thiết bị → Thu hồi máy.
- Mong đợi: app báo "Máy đang bị khóa", không đăng nhập được nữa.
Lưu ý: Ctrl+Alt+Del của Windows không chặn được; nếu bật "Mật khẩu khi đội xác nhận" thì đội vẫn phải nhập mật khẩu khi xác nhận.

### F. Bảng xếp hạng, Competition Engine, nhật ký

**UAT-21 – Bảng xếp hạng**: sau trận `S1-M001` và `S1-M002`, mở Bảng xếp hạng: điểm, tie-breaker, xếp hạng thủ công,
công bố. Tạo giai đoạn vòng tròn (Competition Engine) cho 4 đội, sinh lịch, chạy một trận.
- Mong đợi: xếp hạng tự động không ghi đè xếp hạng thủ công; bản công bố có lịch sử.

**UAT-22 – Audit Log**: Admin/Trưởng trọng tài lọc Audit Log theo trận/người thao tác.
- Mong đợi: các thao tác quan trọng (đăng nhập, Force Start, Override, xử phạt, duyệt…) đều có người, thời điểm, lý do; không có mật khẩu/token.

**UAT-22b – Biên bản trận đấu (in / PDF)**: Trưởng trọng tài vào Giải đấu → giải AIC → Tổng quan → "Biên bản trận đấu",
tải ảnh đầu biên bản (ảnh ngang), sửa tên giải trên biên bản. Đánh xong một trận BO3 có thay người ở ván 2, bấm "Kết thúc
trận", rồi "Biên bản trận đấu".
- Mong đợi: tab mới có Match Report của 2 đội (3 cột ván, bên Xanh/Đỏ, ban/pick đúng lượt chính thức, thắng/thua, tỉ số) và
  Replacement Report chỉ của đội đã thay người (Game 2: Out / In). Ảnh đầu và tên giải đúng cấu hình. "In" mở hộp thoại in
  khổ A4, mỗi biên bản một trang; "Tải PDF" tải một file gồm đủ các trang. Trận BO5/BO7 có 5/7 cột ván.

**UAT-22c – Chuẩn bị trận khi trận khác đang đấu, ký chọn sân (ADR-049)**: trong khi trận A đang đấu, mở trận B (Bàn
trọng tài → Danh sách trận) và Chuẩn bị trận. Ở thẻ "Ký chọn sân — Ván 1", đưa máy cho đại diện từng đội ký, bấm Lưu.
- Mong đợi: trận B ở trạng thái "Đã chuẩn bị", 2 đội của trận B vào được phòng trận B; nút "Chuẩn bị bắt đầu" khoá ("Đang có
  trận khác hoạt động") đến khi trận A kết thúc. OBS vẫn hiện trận A, tab Lịch thi đấu sắp tới có trận B ở đầu.
- Sau khi trận A kết thúc, bấm "Chuẩn bị bắt đầu" ở trận B: trạng thái "Chờ các đội", OBS chuyển sang trận B, rồi Bắt đầu.
- Bật "Bắt buộc ký chọn sân" (Cài đặt trận): "Chuẩn bị bắt đầu" chỉ mở khi 2 đội đã ký ván 1; ở ván 2+ đội không bấm được
  Xác nhận khi chưa ký. Tắt: ký không bắt buộc.
- Sau trận, Biên bản trận đấu: ô "Sign for Camp Selection" của từng ván có chữ ký đúng đội (In và Tải PDF đều có);
  ván do trọng tài xác nhận hộ / hết giờ ghi "(Referee)" / "(Time out)".

**UAT-22e – Xác nhận & khóa lựa chọn ván 1 (ADR-051)**: trong khi trận A đang đấu, chuẩn bị trận B và cho 2 đội ký ván 1.
- Mong đợi: nút **Xác nhận & khóa lựa chọn** bấm được ngay (dù trận A đang đấu); sau khi bấm, ô ký có "Đã khóa", không còn nút
  Ký lại, hiện "Đã xác nhận và khóa lựa chọn lúc …"; "Chuẩn bị bắt đầu" vẫn chờ trận A kết thúc.
- **Mở khóa lựa chọn**: bắt buộc nhập lý do; sau đó ký lại được, rồi xác nhận lại. Audit Log có `Match.SelectionConfirmed` /
  `Match.SelectionUnlocked`.
- Bật "Bắt buộc ký chọn sân": chưa đủ 2 chữ ký thì nút Xác nhận bị khóa ("Hai đội phải ký chọn sân trước.").

**UAT-22d – Ghi màn hình máy phòng chiến thuật (ADR-050)**: trên máy phòng chiến thuật có app AMOS Team Desktop bản mới,
cho đội xác nhận bên sân / đội hình một ván (và trả lời một đề xuất điều chỉnh của trọng tài).
- Mong đợi: khi đội phải xác nhận, dải nhắc có "● Đang ghi màn hình"; khoảng 8 giây sau khi đội xác nhận thì dừng ghi.
- Chuột phải biểu tượng AMOS ở khay hệ thống → "Xem bản ghi màn hình…": tài khoản Đội / OBS bị từ chối; tài khoản Trọng
  tài đăng nhập được, danh sách có bản ghi đúng trận / ván / đội / nội dung; "Xem" mở video toàn màn hình (có con trỏ chuột
  và nhãn máy · trận · ván · đội · giờ ở góc dưới phải).
- Tắt "Ghi màn hình khi đội xác nhận" (Thiết bị): lần xác nhận sau không ghi. Bật lại để tiếp tục.
- Theo dõi Task Manager trong lúc ghi: CPU của AmosTeamDesktop thấp (vài %).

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

## 5. Giải AIC 2026 (dữ liệu thật trên UAT)

Nhập bằng `deploy/uat/import_tournament.py --spec .local/aic2026.json --team-accounts --referees <trọng tài>`
(file spec chỉ chứa tên đội, tên thi đấu, vị trí, quốc tịch – lấy từ sheet `AIC 2026` và Liquipedia; **không** chứa
tài khoản/mật khẩu game của file Excel nguồn).

| Mục | Cấu hình trong hệ thống |
|---|---|
| Đội | 16 đội (SGP, FPL, BME, BOX, BRU, FS, EA, TEN, ANK, DCG, FW, HKA, BMG, ONE, KOG, SLX), 101 tuyển thủ (tên thi đấu không kèm tag đội, đã gắn đội hiện tại), dự bị đánh dấu Substitute, 24 thành viên ban huấn luyện (Coach / Assistant Coach – không được vào đội hình ra sân); mỗi đội 1 tài khoản Team `aic2026_<tag>` |
| Mùa giải `AIC26` | BO3, **Global Ban/Pick bật** (tướng một đội đã chọn ở ván trước trong trận thì đội đó không dùng lại), ván quyết định: chỉ áp dụng cho **BO7** → ván 7 mở lại toàn bộ tướng, cấm/chọn bình thường (không hidden, không mirror) |
| Tướng bị cấm toàn giải | **Volkath** (Volkart) |
| Giai đoạn `Swiss Stage` | BO3, chạm 3 thắng đi tiếp / 3 thua bị loại, trận quyết định (một đội còn 1 thắng hoặc 1 thua) **BO5**, lấy **8 đội** |
| Giai đoạn `Playoffs` | Nhánh thắng/nhánh thua, mặc định **BO7**; **UB tứ kết (`UB-R1`) và LB vòng 1 (`LB-R1`) BO5**; tự động đưa đội sang trận kế tiếp |
| Round 1 | 8 trận theo lịch 3–4/12/2026 (13:00, 15:00, 17:00, 19:00 ICT), BO3 |

**UAT-23 – Vận hành Swiss AIC**: sau mỗi vòng, Competition Engine → Swiss → Xem trước vòng kế: kiểm tra W-L, trạng thái
(Đi tiếp/Bị loại), cặp quyết định gợi ý BO5 → Áp dụng → đặt giờ thi đấu.
**UAT-24 – Playoffs**: khi Swiss xong, Bảng xếp hạng Swiss có 8 đội Qualified → Playoffs → tạo nhánh với hạt giống theo
thứ hạng → trận UB-R1/LB-R1 là BO5, các vòng sau BO7.
**UAT-25 – Global Ban/Pick & ván 7**: trong một trận BO7, đội chọn lại tướng đã dùng ở ván trước bị chặn; ở ván 7 (3–3) chọn lại được.
Trận BO5 2–2: ván 5 vẫn áp dụng Global Ban/Pick. Volkath không chọn/cấm được ở mọi trận.
