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
| ADR-030 | **Cloud Sync – hạ tầng (OQ-SYNC-01):** Cloud chạy cùng image với Local Server, chọn vai trò bằng cấu hình `Sync:Role` = `Standalone` (mặc định, không đồng bộ) / `Cloud` / `Local`. Mỗi Local Server là một *node* do Admin Cloud đăng ký: `NodeId` + khóa bí mật 256-bit (Cloud chỉ lưu SHA-256, hiển thị khóa một lần, có xoay khóa / vô hiệu hóa). Local gọi Cloud qua HTTPS với header `X-Sync-Node` / `X-Sync-Key` | Không phụ thuộc nhà cung cấp Cloud; khóa không nằm trong source (env/user-secrets) |
| ADR-031 | **Quyền ghi (OQ-SYNC-02):** quyền ghi theo **giải đấu** (write lease). Admin Local "Check-out" giải từ Cloud trước sự kiện → Cloud chỉ đọc mọi dữ liệu của giải (lỗi `SYNC_TOURNAMENT_READ_ONLY`); Local chỉ ghi được giải mình giữ (`SYNC_LEASE_REQUIRED`). "Check-in" sau sự kiện chỉ thành công khi Cloud đã nhận hết thay đổi. Admin Cloud có thể thu hồi lease khi Local Server mất hẳn; thay đổi Local gửi sau đó thành xung đột `LeaseNotHeld`. Dữ liệu dùng chung (tài khoản, đội, tuyển thủ, tướng) ghi được ở cả hai nơi, xung đột phát hiện bằng phiên bản | §41.2 "Cloud không được đồng thời chỉnh sửa dữ liệu Match thuộc quyền Local", "chuyển giao quyền ghi trước và sau thời gian vận hành" |
| ADR-032 | **Xung đột (OQ-SYNC-03):** không bao giờ tự ghi đè. Thay đổi đồng thời được lưu thành bản ghi xung đột (dữ liệu hiện tại + dữ liệu đến); Admin chọn *Giữ bản hiện tại* hoặc *Nhận bản đến* kèm lý do (Audit Log); lựa chọn được đồng bộ ngược để hai bên hội tụ. Ngoại lệ có kiểm soát: trạng thái nhận/đọc/xác nhận thông báo hợp nhất theo "có giá trị thắng null"; mốc hoạt động (`User.LastLoginAt`, `Device.LastConnectedAt`) lấy giá trị mới nhất | §41.2 "Phát hiện xung đột", OQ-SYNC-03 khuyến nghị |
| ADR-033 | **Cơ chế đồng bộ:** Change Capture ở tầng EF (interceptor) – mọi thay đổi dữ liệu nghiệp vụ ghi kèm, trong cùng transaction, một dòng Outbox có số thứ tự và *phiên bản* (máy tạo + số thứ tự, kèm phiên bản gốc). Số thứ tự cấp qua một hàng đếm bị khóa tới khi commit ⇒ thứ tự số = thứ tự commit. Bên nhận (Inbox) bỏ qua bản trùng, bỏ qua dữ liệu cũ hơn, áp dụng khi phiên bản hiện tại = phiên bản gốc, còn lại là xung đột. Bảng vận hành riêng từng máy (`[NotSynchronized]`: Session, MatchRoomPresence, OutboxMessage realtime, HeroSyncRun, CompetitionSignal) không đồng bộ | §41.2 "Outbox, Inbox, Idempotent Synchronization, Versioning" |
| ADR-034 | **Cấp dữ liệu cho Local Server:** Local khởi tạo bằng snapshot toàn bộ dữ liệu từ Cloud (tài khoản kèm mật khẩu đã băm, quyền, thiết bị, tướng + ảnh, giải đấu…), sau đó nhận thay đổi tăng dần. Local Server không chạy seeder (không tự tạo Admin) | §41.1 "dữ liệu, tài khoản, thông tin xác thực, cấu hình, hình ảnh phải được chuẩn bị tại Local Server" |
| ADR-035 | **Remote OBS:** Cloud trả `dataFreshness` trong snapshot trận của giải đang do Local Server vận hành; Stale khi Local không xác nhận (đẩy thay đổi hoặc heartbeat 5 s) quá `Sync:StaleAfterSeconds` (mặc định 20 s). Cloud phát `sync.applied` để OBS cập nhật gần realtime | §41.3 |
| ADR-036 | **Session Revocation / Notification Ack:** thu hồi toàn bộ phiên của một người dùng được đồng bộ (bản ghi `SessionRevocationNotice`) – bên kia thu hồi các phiên đăng nhập trước thời điểm đó; xác nhận thông báo ghi được ở cả hai nơi (không phụ thuộc lease) | §41.3 |
| ADR-037 | Bảng có khóa identity (AuditLog, DraftViolation, SubstitutionRecord) có thêm khóa thay thế `SyncId` (GUID) để đồng bộ. Audit Log chỉ đẩy Local → Cloud. Tệp (logo, avatar, bằng chứng, ảnh tướng) truyền kèm theo đường dẫn content-addressed, kiểm tra SHA-256 | Không trùng khóa giữa hai máy; tệp không thể bị thay nội dung |
| ADR-038 | **Thể thức Swiss "chạm N" và BO theo vòng:** cấu hình theo giai đoạn – số thắng để đi tiếp / số thua bị loại (đội đã xong không được ghép), BO cho cặp quyết định (một đội còn 1 thắng hoặc 1 thua), BO theo vòng nhánh đấu (`UB-R1`, `LB-R1`, `GF`…). `decidingGame.minimumBestOf`: luật ván quyết định chỉ áp dụng từ BO được chọn trở lên | Yêu cầu thể thức AIC 2026 (Swiss BO3/BO5, Playoff BO5/BO7, chỉ ván 7 mở lại Global Ban/Pick); tổng quát cho giải khác |
| ADR-039 | **Roster → đội hiện tại:** đưa một tuyển thủ *chưa thuộc đội nào* vào roster mùa của một đội sẽ tự ghi chuyển nhượng "Gia nhập" (Join, có Audit) và đặt Current Team; tuyển thủ đang thuộc đội khác giữ nguyên (chuyển đội vẫn là thao tác chuyển nhượng riêng). Thành viên roster loại Coach / Assistant Coach / Team Manager không bao giờ đủ điều kiện vào Starting Lineup | §12 Current Team, §12.1 "chỉ tuyển thủ hợp lệ mới vào Starting Lineup", §13 chuyển nhượng không tự sửa roster |
| ADR-040 | **Reset trận (hỗ trợ kiểm thử):** đưa trận về "Scheduled" như vừa tạo (giữ mã, đội, lịch, BO, cấu hình riêng của trận) bằng cách xóa dữ liệu vận hành: ván, lượt chơi, Draft, đội hình, cửa sổ xác nhận, override, thay người, thống kê, Change Request, presence. Chỉ bật khi cấu hình `Matches:ResetEnabled=true` (mặc định tắt; bật ở Development/UAT); quyền `Matches.Reset` (Trưởng trọng tài, Admin); bắt buộc lý do + gõ lại mã trận; Audit `Match.Reset` kèm tóm tắt dữ liệu đã xóa. Bị chặn khi trận có sự cố/vi phạm/xử phạt, hoặc trận nhánh đấu đã đưa đội sang trận sau; cảnh báo (không chặn) khi Swiss đã có vòng sau. Xóa có theo dõi (không `ExecuteDelete`) để Cloud Sync nhận được | Yêu cầu test lại trận thật (AIC26-M001…) mà không phải khôi phục cả database; không dùng cho giải đang diễn ra thật |
| ADR-041 | **Đối thủ xác nhận đã nhận thông tin đổi sân / đổi người:** khi một đội xác nhận giữa các ván có đổi bên sân hoặc thay người, thông báo (kèm tên đội, bên sân mới, vị trí: người ra → người vào) yêu cầu xác nhận từ OBS **và tài khoản đội đối thủ**; quyền `Notifications.Acknowledge` cấp thêm cho vai trò Team (migration `GrantTeamNotificationAcknowledge`). Trọng tài theo dõi trạng thái ở khung "Xác nhận đã nhận thông tin". Không chặn vận hành trận | §25.2 công khai cho đối thủ sau khi xác nhận; yêu cầu nghiệp vụ: đội đối thủ phải xác nhận đã nắm thay đổi |
| ADR-042 | **Bổ sung / sửa thống kê ván đã kết thúc:** `PUT /api/games/{id}/statistics` thay toàn bộ thống kê (K/D/A, MVP, thời lượng, thống kê đội, ảnh kết quả, ghi chú) của lượt chơi chính thức đã hoàn tất – **không đổi kết quả** (đội thắng, tỉ số dùng Change Request). Quyền `Matches.Operate` + được phân công giải (Lead/Admin không giới hạn); trận đang diễn ra, chờ kết thúc hoặc đã kết thúc; kiểm tra giống End Game theo `settings.gameStatistics` (quy tắc dùng chung `GameStatisticsRules`); bắt buộc lý do, Audit `Game.StatisticsEdit` kèm giá trị trước/sau. Đổi số trụ phá của trận đã kết thúc ⇒ tính lại bảng xếp hạng (tie-breaker) | Trọng tài quên nhập K/D/A lúc kết thúc ván; ADR-025 vẫn giữ (null = chưa nhập, không tự điền 0) |
| ADR-043 | **Mật khẩu khi đội xác nhận giữa các ván có thể tắt:** cấu hình mới `teamConfirmationPassword` ("Xác nhận của đội bằng mật khẩu", mặc định **bật** theo §25.1) ở Mặc định hệ thống / Mùa / Giai đoạn / Trận, tách riêng với `overridePasswordConfirmation` (chỉ áp dụng khi đội chấp nhận/từ chối điều chỉnh của trọng tài). Tắt ⇒ đội bấm Xác nhận bên sân/đội hình không cần nhập mật khẩu; các bước còn lại (phiên/thiết bị đã đăng ký, quyền, thời hạn, luật bên sân/thay người) giữ nguyên. Như mọi cấu hình, chụp vào trận lúc Chuẩn bị; snapshot cũ không có trường này vẫn yêu cầu mật khẩu | Yêu cầu UAT: tắt mật khẩu cho đội; §25.1 mặc định vẫn đúng đặc tả |
