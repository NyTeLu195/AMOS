# ARCHITECTURE DECISIONS (ADR LOG)

Các quyết định kỹ thuật được đưa ra trong quá trình triển khai tự động (chủ dự án ủy quyền ngày 2026-12-02: "tự quyết định, bám theo requirement, sẽ review lại"). Mỗi mục ghi **Trạng thái: Chờ review** cho đến khi chủ dự án xác nhận.

| ID | Quyết định | Lý do | Trạng thái |
|---|---|---|---|
| ADR-001 | .NET 10 (LTS), ASP.NET Core Web API, EF Core 10, SQL Server 2022 | §4.1; .NET 8 hết hỗ trợ 11/2026, .NET 10 là LTS hiện hành và đã có trên máy dev | Chờ review |
| ADR-002 | Modular Monolith: mỗi domain module là một project (`Amos.Modules.*`), dùng chung `Amos.BuildingBlocks`; `Amos.Host` là composition root | §5: ranh giới rõ, project reference một chiều → compiler chặn circular dependency | Chờ review |
| ADR-003 | Một `AmosDbContext` duy nhất (một database), mỗi module tự đăng ký entity configuration, mỗi module một SQL schema (`iam`, `hero`, `tour`, `match`, `disc`, `comp`, `notif`, `infra`) | Cho phép transaction + outbox trong cùng database, vẫn tách dữ liệu theo module | Chờ review |
| ADR-004 | Database là nguồn trạng thái chính thức; sự kiện realtime đi qua Transactional Outbox (`infra.OutboxMessages`) → background dispatcher → SignalR | §40: không phát sự kiện trước khi commit | Chờ review |
| ADR-005 | JWT access token ngắn hạn (15 phút) chứa `sid` (Session ID); Refresh Token xoay vòng, lưu hash; mỗi request kiểm tra Session chưa bị thu hồi (cache bộ nhớ ngắn hạn) | §38: Force Logout phải từ chối Access Token của Session đã thu hồi | Chờ review |
| ADR-006 | Device Credential = Device ID + Device Secret ngẫu nhiên 256-bit, hiển thị một lần khi phê duyệt, lưu hash SHA-256; trình duyệt lưu trong localStorage, gửi qua header khi đăng nhập | §18.3: không dùng IP/User-Agent/fingerprint. Giới hạn: secret trong trình duyệt có thể bị sao chép bởi người có quyền truy cập máy – không phải Hardware ID | Chờ review |
| ADR-007 | Mật khẩu: ASP.NET Core `PasswordHasher` (PBKDF2); rate limit đăng nhập/re-auth bằng `Microsoft.AspNetCore.RateLimiting` | §44 | Chờ review |
| ADR-008 | Redis là tùy chọn: dùng `IDistributedCache` (Redis khi cấu hình, bộ nhớ khi không); SignalR chạy một instance trên Local Server | §4.1 có Redis; Local Server một node (§41.4) nên Redis không bắt buộc để vận hành | Chờ review |
| ADR-009 | Background job dùng `BackgroundService` (không dùng Hangfire) | Ít phụ thuộc, đủ cho outbox, timer, hero sync | Chờ review |
| ADR-010 | "Chỉ một Match hoạt động": cột `OperationLock` + filtered unique index trên bảng Match | §15: đảm bảo tại database, chống race nhiều request | Chờ review |
| ADR-011 | Confirmation "First Valid Wins": cập nhật có điều kiện + RowVersion; request thua nhận 409 và snapshot mới nhất | §25.3 | Chờ review |
| ADR-012 | Timer do server quản lý: lưu `StartedAt`, `DurationSeconds`, `PausedAt`, `PausedSeconds`; hết hạn được xử lý bởi background worker và kiểm tra lại ở mọi request | §26: không tin đồng hồ client, khôi phục sau restart | Chờ review |
| ADR-013 | Frontend: React 18 + TypeScript + Vite, React Router, TanStack Query, i18next (6 ngôn ngữ), `@microsoft/signalr` | §4.2 | Chờ review |
| ADR-014 | Hero sync: nguồn `lienquan.garena.vn`, parse HTML bằng AngleSharp; ảnh lưu file system theo hash | `hero-synchronization.md` | Chờ review |
| ADR-015 | Localization backend: lỗi/thông báo trả Message Key + Parameters; frontend dịch | §43 | Chờ review |
| ADR-016 | Audit Log ghi trong cùng transaction với thay đổi nghiệp vụ; bảng chỉ INSERT | §42 | Chờ review |

## Technical Proposals – giá trị mặc định (System Default)

Các giá trị chưa được chủ dự án xác định (§10, §55). Tất cả cấu hình được ở Season/Stage/Match.

| Cấu hình | Mặc định đề xuất |
|---|---|
| Best Of | 3 |
| Confirmation Time Limit | 120 giây |
| Override Confirmation Time Limit | 60 giây |
| Global Ban/Pick | Tắt |
| Draft Validation Mode | Strict |
| Ban/Pick Sequence | 8 Ban + 10 Pick: Ban B-R-B-R → Pick B-R-R-B-B-R → Ban R-B-R-B → Pick R-B-B-R |
| Hidden Draft Duration | 60 giây |
| Deciding Game Rules | Ignore Global Ban/Pick = Bật, Allow Mirror Pick = Bật, Hidden Draft = Bật |
| Substitutions | Không giới hạn |
| Override Password Confirmation | Bật |
| Device Registration Policy | Team bắt buộc; Referee, Referee Lead, Admin, OBS không bắt buộc |
| Access Token / Refresh Token | 15 phút / 12 giờ |

## Quyết định bổ sung trong quá trình triển khai (chờ review)

| ID | Quyết định | Lý do |
|---|---|---|
| ADR-017 | Không dùng `EnableRetryOnFailure`; thao tác nhiều bước chạy trong một transaction tường minh (`UnitOfWork.InTransactionAsync`) | Tính nguyên tử cho End Game, Remake, End Match, xử phạt, Change Request |
| ADR-018 | `MatchResultType` thêm `Adjusted` (tỷ số chính thức sửa qua Approval) và `Voided` (hủy kết quả, loại khỏi Standings) | §28 "Sửa kết quả Match", "Hủy kết quả" mà không ghi đè Actual Result |
| ADR-019 | Remake Game đã kết thúc chỉ khi Match chưa Completed và chưa có Game sau đã bắt đầu; Game sau (chưa chơi) được tái sử dụng để Game Number không nhảy số | §29.4 "Game Number chính thức không tăng khi Remake" |
| ADR-020 | Bên sân sau Game bị xử thua: không ai có quyền chọn mặc định, Referee quyết định qua `side-decision` | §24, §31.5 |
| ADR-021 | Disqualification hỗ trợ 4 chính sách: giữ kết quả + xử thua phần còn lại; hủy kết quả + hủy trận còn lại; xử thua tất cả; quyết định từng trận; có API xem trước tác động | §31.7 |
| ADR-022 | Chỉnh sửa xử phạt ảnh hưởng kết quả (Game/Match Loss, Forfeit, Walkover, Disqualification) = thu hồi + ban hành lại; các loại khác sửa trực tiếp hoặc qua Change Request `PenaltyEdit` | Lịch sử rõ ràng, tránh trạng thái kết quả không nhất quán |
| ADR-023 | Draft: lượt Pick bắt buộc đủ khi Save Draft; lượt Ban được để trống (= không cấm) | Thực tế thi đấu cho phép bỏ lượt cấm |
| ADR-024 | Global Ban/Pick tính theo các Game có `OfficialAttemptId` và `CountsForGlobalBanPick`; ván quyết định bỏ qua theo cấu hình | §21, §22 |
| ADR-025 | Thống kê: `null` = chưa nhập, khác 0; Required/Disabled kiểm tra ở backend khi End Game | §23.1 |
| ADR-026 | Bằng chứng (evidence, ảnh kết quả) lưu riêng tư, chỉ nhân sự kỷ luật/trọng tài tải được; logo/avatar/ảnh tướng công khai | §44 |
| ADR-027 | Giới hạn tần suất đăng nhập / xác thực lại cấu hình được (`RateLimiting:*`), mặc định 10/phút/IP hoặc tài khoản | §44 |
| ADR-028 | Competition: các quyết định chi tiết (Head-to-Head chỉ khi mọi cặp đã gặp nhau, Swiss bye không có điểm, Grand Final một trận, đội bị truất quyền xếp cuối, tự công bố chỉ khi không có thao tác thủ công) | Xem `competition-engine.md` |
| ADR-029 | Hero Sync: các điều chỉnh so với thiết kế (DefaultNameSource, ClassIcon, LastSourceName, restore-synced, trạng thái Warning) | Xem `hero-synchronization.md` §10 |
