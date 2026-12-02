# OPEN QUESTIONS

Danh sách câu hỏi cần chủ dự án quyết định. Mỗi câu hỏi gồm phân tích, phương án, khuyến nghị. Không đưa giả định vào production code khi câu hỏi còn mở (Master Requirements §54).

| Trạng thái | Ý nghĩa |
|---|---|
| Open | Chưa có quyết định |
| Answered | Đã có quyết định – ghi lại tại cột Quyết định và cập nhật `changelog.md` |

---

## Hero Management & Synchronization

Tham chiếu: `docs/architecture/hero-synchronization.md`.

### OQ-HERO-01 – Nguồn dữ liệu tướng chính thức (Chặn triển khai)

**Trạng thái:** Open

**Bối cảnh:** Source tham khảo đồng bộ từ `https://herowinrate.moba.garena.vn/vn/api/config`. Ngày 2026-12-02, domain này trả về NXDOMAIN (không tồn tại DNS). Domain `lienquan.garena.vn` vẫn hoạt động. Master Requirements §14 không cho phép tự tìm nguồn khác.

Các nguồn **đã có trong source tham khảo**:

| Phương án | Mô tả | Ưu điểm | Nhược điểm |
|---|---|---|---|
| A | API config (cung cấp URL/endpoint mới còn hoạt động nếu có) | JSON có cấu trúc, có `heroID` ổn định, có thể có nhiều khu vực | Domain hiện không phân giải |
| B | Trang danh sách tướng `lienquan.garena.vn/hoc-vien/tuong-skin/` (parse HTML trực tiếp) | Còn truy cập được, có slug, tên, ảnh, class | Parse HTML dễ vỡ khi website đổi giao diện; chỉ tiếng Việt |
| C | Import file (`heroes.json` / HTML đã lưu) do Admin tải lên | Không phụ thuộc mạng, kiểm soát được dữ liệu | Thủ công, phụ thuộc người chuẩn bị file |

**Khuyến nghị:** Chủ dự án xác nhận A còn dùng được (cung cấp URL). Nếu không, chọn C làm nguồn chính (ổn định, phù hợp Local-first) và B như tiện ích tạo file. Thiết kế adapter cho phép thêm nguồn sau mà không đổi database.

**Quyết định (2026-12-02):** Chủ dự án cung cấp trang `https://lienquan.garena.vn/hoc-vien/tuong-skin/` → **phương án B**. Đã kiểm chứng khả thi (130 tướng, avatar, Splash Art). Đặc tả: `docs/architecture/hero-synchronization.md` §9.

**Trạng thái:** Answered

### OQ-HERO-02 – Định danh tướng từ nguồn

**Trạng thái:** Answered (quyết định kỹ thuật theo nguồn đã chọn)

API dùng `heroID` số (ví dụ `"133"`), website dùng slug (`"aleister"`) hoặc ID số trong URL (`/d/11596/`). Source tham khảo không có bảng ánh xạ giữa hai hệ này (chỉ khớp qua tên).

**Quyết định:** Định danh nội bộ độc lập (`HeroId`, `HeroCode`). External ID của nguồn B = đoạn path trang chi tiết (`/tuong-skin/d/{pathId}/`), duy nhất 130/130. Không dùng `data-keyword` (bị trùng ở Flowborn). Xử lý khi path thay đổi: BR-HERO-016.

### OQ-HERO-03 – Nguồn tên tướng đa ngôn ngữ

**Trạng thái:** Answered

Hệ thống hỗ trợ `vi, en, th, id, zh-Hant, zh-Hans` (§43). Source tham khảo chỉ có một bộ tên từ endpoint Việt Nam. Nguồn B (đã chọn) cũng chỉ có tiếng Việt; đa số tên trùng tên quốc tế, riêng Ngộ Không, Điêu Thuyền, Triệu Vân, Lữ Bố là tên Việt hóa.

| Phương án | Mô tả |
|---|---|
| A | Nguồn cung cấp endpoint theo khu vực/ngôn ngữ – chủ dự án cung cấp danh sách URL |
| B | Admin nhập thủ công tên cho các ngôn ngữ còn thiếu |
| C | Chủ dự án cung cấp file dịch tên tướng |

**Khuyến nghị:** Hỗ trợ B ngay (bắt buộc cho mọi phương án); bổ sung A hoặc C khi chủ dự án cung cấp nguồn. Hiển thị fallback: ngôn ngữ tài khoản → `en` → tên mặc định.

**Quyết định (2026-12-02):** Dùng tên cào từ nguồn làm tên mặc định (`DefaultName`) cho mọi ngôn ngữ. Chủ dự án bổ sung tên khác theo ngôn ngữ sau (nhập thủ công, `ValueSource = Manual`). Fallback hiển thị: ngôn ngữ tài khoản → tên mặc định.

### OQ-HERO-04 – Nguồn Splash Art

**Trạng thái:** Answered (theo nguồn đã chọn)

Source tham khảo không đồng bộ Splash Art; chỉ có một ảnh avatar/thumbnail. Trang chi tiết tướng (`detailUrl`) có trong dữ liệu nhưng không được source tham khảo sử dụng.

**Quyết định:** Lấy ảnh skin mặc định (`#heroSkin-1`) trên trang chi tiết của nguồn B – JPEG 1920×1080, có đủ 130/130 tướng. Admin vẫn có thể thay thủ công (`ValueSource = Manual`, Secure File Upload §44).

### OQ-HERO-05 – Vị trí (Position) của tướng

**Trạng thái:** Answered

`flex` trong `heroes.json` được suy ra 1–1 từ class (WARRIOR→DSL, MAGE→Mid, MARKSMAN→AD, ASSASSIN→Jungle, TANK/SUPPORT→Support), không phản ánh vị trí thi đấu thực tế (ví dụ tướng flex nhiều đường). Nguồn B chỉ có class (6 loại, có tướng 2 class), **không có dữ liệu vị trí**.

| Phương án | Ưu điểm | Nhược điểm |
|---|---|---|
| A. Đồng bộ theo ánh xạ class → vị trí | Tự động | Sai với tướng đa vị trí |
| B. Admin/Referee Lead quản lý thủ công | Chính xác | Tốn công nhập ban đầu |
| C. A làm giá trị khởi tạo, sau đó chỉnh thủ công (Manual không bị sync ghi đè) | Cân bằng | Cần đánh dấu nguồn giá trị |

**Khuyến nghị:** C.

**Quyết định (2026-12-02):** Chủ dự án chỉ định phân loại tướng theo danh sách class trên nguồn (`ul.st-heroes__types`: data-id, tên, icon) → đồng bộ bảng `HeroClass` và quan hệ nhiều–nhiều Hero–HeroClass. Vị trí thi đấu (lane) **không suy diễn từ class** (tránh đưa giả định vào production code); là trường optional do Admin/Referee Lead nhập thủ công. _(Quyết định kỹ thuật được chủ dự án ủy quyền – chờ review.)_

### OQ-HERO-06 – Tướng không còn trong nguồn

**Trạng thái:** Answered

**Khuyến nghị:** Không xóa, không tự chuyển `Inactive`; ghi nhận `MissingFromSource` trong lịch sử đồng bộ để Admin quyết định. Lý do: nguồn có thể trả thiếu tạm thời.

**Quyết định (2026-12-02):** Theo khuyến nghị: không xóa, không tự chuyển `Inactive`; ghi nhận `MissingFromSource`. _(Quyết định kỹ thuật được ủy quyền – chờ review.)_

### OQ-HERO-07 – Vị trí thực hiện đồng bộ trong mô hình Local/Cloud

**Trạng thái:** Answered

| Phương án | Mô tả |
|---|---|
| A | Đồng bộ tại Cloud; Local Server nhận catalog tướng + ảnh trước khi vận hành giải |
| B | Đồng bộ trực tiếp tại Local Server khi có Internet; Cloud nhận lại từ Local |

**Khuyến nghị:** A (catalog tướng là master data dùng chung, Cloud có Internet ổn định). Có thể hoãn quyết định đến khi thiết kế Data Synchronization Strategy; trước đó hệ thống chạy một server.

**Quyết định (2026-12-02):** Giai đoạn hiện tại: đồng bộ chạy trên server mà Admin thao tác (một server). Catalog tướng có `RowVersion`/`UpdatedAt`/`ContentHash` để Phase 06 đồng bộ Cloud → Local theo phương án A. _(Quyết định kỹ thuật được ủy quyền – chờ review.)_

### OQ-HERO-08 – Flowborn xuất hiện 2 lần trên nguồn

**Trạng thái:** Answered

Trang danh sách có 2 mục cùng tên `Flowborn`: `/d/flowborn/` (Xạ thủ, avatar riêng) và `/d/flowborn-2/` (Pháp sư, avatar riêng), dùng chung Splash Art.

| Phương án | Ưu điểm | Nhược điểm |
|---|---|---|
| A. Một tướng Flowborn, class gộp Xạ thủ + Pháp sư | Đúng nếu đây là một tướng có 2 dạng; Draft chỉ chọn một lần | Phải gộp 2 External ID vào một tướng |
| B. Hai tướng riêng (ví dụ "Flowborn (Xạ thủ)", "Flowborn (Pháp sư)") | Giữ nguyên cấu trúc nguồn | Sai nếu trong game chỉ là một tướng; Global Ban/Pick tính sai |

**Quyết định (2026-12-02):** **Phương án B – hai tướng riêng**, mỗi tướng là một lựa chọn Ban/Pick độc lập.

Hệ quả thiết kế:

- Mỗi mục là một `Hero` riêng với `ExternalId` riêng (`flowborn`, `flowborn-2`); đồng bộ tạo/cập nhật bình thường, không cảnh báo.
- Tên tướng **không** có ràng buộc unique; định danh luôn bằng `HeroId`/`HeroCode`.
- Global Ban/Pick, Draft, Available/Disabled Heroes tính theo `HeroId` → hai Flowborn độc lập với nhau.
- Hai tướng trùng tên hiển thị: Draft Editor/OBS phân biệt bằng avatar và class. Admin có thể đặt tên hiển thị riêng (`ValueSource = Manual`, sync không ghi đè). Hệ thống không tự đặt tên mới.
- BR-HERO-016 (khớp lại khi path đổi) sẽ không khớp duy nhất cho Flowborn → xử lý theo nhánh "tướng mới + tướng cũ MissingFromSource", Admin xử lý thủ công.

---

## Local-first & Cloud Synchronization

Tham chiếu: `docs/architecture/local-first-architecture.md`.

### OQ-SYNC-01 – Hạ tầng Cloud Server

**Trạng thái:** Đã quyết định tạm (chờ review)

Cần xác định nơi triển khai Cloud (nhà cung cấp, domain, HTTPS certificate) và cách Local Server xác thực với Cloud (node credential).

**Khuyến nghị:** Cloud chạy cùng image Docker với Local; mỗi Local Server có `NodeId` + client certificate hoặc API key riêng do Admin cấp.

**Quyết định (tạm, 2026-12-02 – chờ chủ dự án review):** Theo khuyến nghị, dùng khóa API: Cloud và Local cùng image, vai trò chọn bằng `Sync:Role`; Admin Cloud đăng ký Local Server, nhận `NodeId` + khóa (hiển thị một lần, Cloud chỉ lưu hash). Nhà cung cấp Cloud / domain / chứng chỉ HTTPS vẫn **chưa chọn** – không ảnh hưởng mã nguồn. Xem ADR-030.

### OQ-SYNC-02 – Chuyển giao quyền ghi (write lease) trước/sau giải

**Trạng thái:** Đã quyết định tạm (chờ review)

**Khuyến nghị:** Admin chủ động "Check-out" giải đấu xuống Local trước sự kiện (Cloud chuyển sang chỉ đọc cho dữ liệu của giải) và "Check-in" sau khi hàng đợi đồng bộ rỗng.

**Quyết định (tạm, 2026-12-02 – chờ chủ dự án review):** Triển khai theo khuyến nghị, thêm: Admin Cloud thu hồi được lease khi Local Server mất hẳn (thay đổi Local gửi sau đó thành xung đột). Xem ADR-031.

### OQ-SYNC-03 – Xử lý xung đột

**Trạng thái:** Đã quyết định tạm (chờ review)

**Khuyến nghị:** Không tự ghi đè; lưu bản ghi xung đột và để Admin chọn phiên bản giữ lại, có Audit Log.

**Quyết định (tạm, 2026-12-02 – chờ chủ dự án review):** Triển khai theo khuyến nghị; hai ngoại lệ tự hợp nhất có kiểm soát: trạng thái nhận/đọc/xác nhận thông báo, và mốc hoạt động (lần đăng nhập cuối). Xem ADR-032.
