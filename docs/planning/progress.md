# PROGRESS

## 2026-12-02 (đêm) – Triển khai tự động Phase 01 → 06

Chủ dự án ủy quyền: "tự quyết định, bám theo requirement; build hoàn chỉnh tất cả các phase; sáng sẽ review".
Mọi quyết định tự đưa ra được ghi tại `docs/architecture/architecture-decisions.md` (trạng thái **Chờ review**) và
`docs/requirements/open-questions.md`.

### Tổng quan trạng thái

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 01 Core Platform | Solution modular monolith .NET 10, SQL Server/EF Core, JWT + refresh xoay vòng, Session, Force Logout, RBAC + permission (DB, Admin sửa được), Device registration/approval/policy, Audit Log, Outbox, SignalR, Localization (message key), rate limit | **Hoàn thành, đã kiểm thử** |
| 02 Basic Tournament Management | Tournament/Season/Stage/Group, cấu hình phân cấp Match > Stage > Season > System Default, Team (tài khoản Team), Player, Roster theo mùa (không khóa, không xóa lịch sử), Transfer, Referee assignment, bật/tắt tướng theo giải, Hero Management + Hero Sync (lienquan.garena.vn), Manual Match Scheduling | **Hoàn thành, đã kiểm thử** |
| 03 Live Match Operations | Prepare (snapshot cấu hình + đội), Match Room (auto-join, presence, connection status), Start/Force Start, Draft Editor (Sequential/Free, Strict/Warning Only, mapping tuyển thủ), Global Ban/Pick, Ultimate Battle/Hidden Draft + timer, End Game + thống kê, Side Selection, Substitution, Confirmation Window + Timer (server), End Match + Force Logout tự động, Team/OBS/Referee workspace, Notification + Acknowledge | **Hoàn thành, đã kiểm thử** |
| 04 Exception & Discipline | Referee Override (Assist + Accept/Reject), Approval Workflow (7 loại + PenaltyEdit, direct edit có lý do), Remake (3 loại), Incident, Violation, Penalty (15 loại, request/approve/revoke, tác động kết quả, Disqualification 4 chính sách), Result Correction, Evidence riêng tư | **Hoàn thành, đã kiểm thử** |
| 05 Competition Engine | Standings, Ranking Points (3 chế độ), Tie-breakers + Mini Standings, Manual Ranking (Calculated/Manual/Official), Publish, Qualification, Point Adjustment, Group draw, Round Robin, Swiss, Single/Double Elimination + progression | **Hoàn thành, đã kiểm thử** (UI Standings/Competition Engine đã có; thao tác apply/publish trên UI mới kiểm qua API) |
| 06 Hybrid Deployment | Docker Compose Local Server (SQL Server, Redis, backend, Nginx + SPA, WebSocket), tài liệu vận hành offline, thiết kế Cloud Sync | **Một phần**: Local Server sẵn sàng (Dockerfile/compose **chưa build thử** vì Docker daemon không chạy trên máy); **Cloud Synchronization chỉ có thiết kế, chưa triển khai** (OQ-SYNC-01..03) |

### Bằng chứng build/test (2026-12-02)

| Hạng mục | Kết quả |
|---|---|
| `dotnet build` toàn solution | Thành công, 0 lỗi |
| `tests/Amos.Modules.Heroes.Tests` | 95/95 pass |
| `tests/Amos.Modules.Matches.Tests` | 43/43 pass |
| `tests/Amos.Modules.Competition.Tests` | 77/77 pass |
| E2E `smoke_match_flow.py` (BO3 đầy đủ) | PASS |
| E2E `smoke_advanced.py` (Remake, Assist, Override, Hidden Draft, Game Loss, Change Request, OBS Ack) | PASS |
| E2E `smoke_concurrency.py` (2 trọng tài / 2 thiết bị đồng thời) | PASS |
| E2E `smoke_timeouts.py` (timeout Confirmation, Override hết hạn, Hidden Draft chưa Save) | PASS |
| E2E `smoke_competition.py` (Round Robin, Walkover, Standings, Manual Rank không bị ghi đè) | PASS |
| Hero Sync thật từ lienquan.garena.vn | 130 tướng, 266 ảnh (avatar, splash, icon class), 0 lỗi |
| Frontend `npm run build` | Thành công; trận BO3 đã chạy trọn trên trình duyệt (Referee / Team / OBS) |
| Rà soát bảo mật độc lập | 12 vấn đề (không có critical), 11 đã sửa – `docs/architecture/security-review.md` |

Chi tiết độ phủ §52: `docs/testing/test-scenarios.md`.

### Thay đổi database

Migration `Initial` + `AddCompetition` (`src/backend/Amos.Host/Persistence/Migrations`). 8 schema: `iam`, `hero`,
`tour`, `match`, `disc`, `comp`, `notif`, `infra`. Database dev: `AMOS_Dev` (SQL Server local, tạo mới trong phiên
này; không đụng các database có sẵn).

### API / Realtime

Swagger: `/swagger` (Development). Mã lỗi: `docs/api/error-codes.md` (208 mã). Sự kiện SignalR:
`docs/api/signalr-events.md`.

### Vấn đề còn tồn tại / việc còn lại

1. **Cloud Synchronization (Phase 06)** chưa triển khai – cần quyết định OQ-SYNC-01..03.
2. **Docker**: Dockerfile/compose chưa được build thử (Docker Desktop không chạy).
3. Rà soát bảo mật #9b: trạng thái Acknowledge của OBS chưa giới hạn theo giải được phân công (chỉ là metadata).
4. Revoke xử phạt trên trận **đã Completed** có thể để trận Completed với tỷ số chưa đủ ván thắng (hệ thống không tự
   mở lại trận đã kết thúc – cần Referee Lead xử lý qua Change Request). Đã hiển thị cảnh báo tác động.
5. Bản dịch th / id / zh-Hant / zh-Hans do AI viết – cần người bản ngữ review.
6. Một số kịch bản §52 mới kiểm bằng logic/unit (xem `test-scenarios.md`): reconnect sau mất mạng (thủ công), Local
   Server restart giữa trận, nhiều tài khoản OBS cùng Acknowledge.
7. Global tool `dotnet-ef` trên máy đã được cập nhật 9.0.16 → 10.0.15 để tạo migration.
8. Chưa có git repository – chưa commit (theo quy định chỉ commit khi được yêu cầu).
9. Giao diện – điểm còn thiếu nhỏ: kết quả Competition chỉ có tên ngắn của đội; lịch sử publish/điều chỉnh hiển thị id người thao tác; roster trong trận chưa có ghi chú lý do không đủ điều kiện; danh sách kỷ luật/duyệt hiển thị id thay vì tên với tài khoản không có quyền tra cứu người dùng; bundle JS ~1 MB (341 kB gzip) do nạp toàn bộ bản dịch.
10. Trên UI, các thao tác roster picker mới, hiển thị thống kê, giữ settings override và thông báo đăng xuất mới chỉ kiểm qua API/type-check, chưa click thử trên trình duyệt.

### Tài khoản / dữ liệu dev

Admin bootstrap và tài khoản QA: `.local/dev-credentials.md`, `.local/qa-accounts.md` (ngoài source control).
Database dev có dữ liệu test do E2E tạo (tiền tố mã ngẫu nhiên, `QA-*`).

---

## 2026-12-02 – Hero Synchronization: phân tích source tham khảo

Phân tích `D:\AOV\aov_banpickintellignet` (chỉ đọc). API cũ `herowinrate.moba.garena.vn` không còn DNS. Thiết kế:
`docs/architecture/hero-synchronization.md`.

## 2026-12-02 – Hero Synchronization: kiểm chứng nguồn `lienquan.garena.vn`

OQ-HERO-01..08 đã trả lời (nguồn, định danh, Splash Art, Flowborn = 2 tướng, tên mặc định, phân loại theo class nguồn).
