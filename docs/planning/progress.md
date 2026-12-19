# PROGRESS

## 2026-12-19 – Kiểm tra cấm tướng: nhận ô tướng bị che

- Ảnh "Ban heroes" có ô bị che một phần (danh sách cuộn dưới mép panel, menu vai trò phủ tối lên hàng đầu) trước đây
  bị bỏ qua: ảnh thật của FPL ván 6 chỉ nhận 19/26 ô. `BanTileDetector.FindTiles` giờ trả cả ô bị cắt kèm phần chiều
  cao còn thấy (`DetectedTile.VisibleTop/VisibleBottom`): ô có một cạnh trên/dưới + 2 cạnh bên, ô chỉ còn 2 cạnh bên
  (ảnh nhỏ, theo cột của lưới, phải có ô khác cùng hàng), ô có khung tối hẳn ở một đầu (menu trong suốt, xét theo cả
  hàng). Loại viền của hình lớn phía sau bằng khe tối giữa các cột.
- So khớp chỉ phần còn thấy: `IconFeatures.Band(top, bottom)` so cùng dải đó của mọi tham chiếu. Ô bị cắt không được
  học làm mẫu (`IconScanTile.Cut`), vì ảnh xem trước có cả phần che.
- Test: ảnh thật (26 ô), và 108 ca che ô (từ trên/dưới, che kín / phủ tối / phủ nhạt, 5–65 %, ảnh 1080p và ảnh nhỏ
  nén mạnh ×0.6). Với dữ liệu tướng UAT, ảnh thật cho 26/26 đúng tướng ở mức Chắc chắn. Giới hạn: phải còn thấy
  ≥ 30 % chiều cao ô; ảnh nhỏ chỉ đảm bảo đến che 50 % bằng panel / menu tối.

## 2026-12-19 – Quyền chọn bên ưu tiên trên trận đấu

- Trận có cấu hình **Quyền chọn bên ưu tiên** (`Matches.SidePriorityTeam` TeamA/TeamB + `SidePriorityGames`, migration
  `MatchSidePriority`): đội này chọn bên ở ván 1 … N dù thắng hay thua (vd. đội vào thẳng chung kết); sau đó trở lại
  luật thường (đội thua ván trước chọn). Ván 1: màn Chuẩn bị trận nhắc trọng tài chọn bên theo đội này; từ ván 2 hệ
  thống tự giao quyền chọn bên. Lưu theo vị trí Đội A/B nên vẫn đúng khi nhánh đấu đổi đội. Sửa trong form trận ở
  Lịch thi đấu; danh sách hiện "Chọn bên: X · Ván 1 – N" dưới BO.
- Trận nhánh đấu chờ đội cũng đặt được quyền này (form Sửa của bảng "Trận chờ xác định đội"): lưu trên node
  (`BracketNodes.SidePriorityTeam/Games`, migration `BracketNodeSidePriority`) theo vị trí Đội A / Đội B và được chép
  sang trận khi trận được tạo; sửa khung giữ nguyên giá trị này.

## 2026-12-18 – Sửa khung nhánh đấu sau khi đã bắt đầu

- "Sửa khung" (bước 1) mở được cả khi nhánh đã có trận. Khung mới giữ các node theo mã: trận đã tạo, đội ở ô vòng đầu
  và kết quả được giữ; đường đi thắng/thua, ô A/B, BO, tên, giờ đổi được; đội được xếp lại theo đường đi mới khi lưu.
  Trận chưa bắt đầu đi theo đội mới (đội, BO, giờ, có audit). Bị từ chối khi: xoá/đổi mã node đã có trận
  (`BRACKET_LAYOUT_MATCH_REMOVED`), đổi đội của trận đã đá/đang đá (`BRACKET_LAYOUT_PLAYED_CONFLICT`), hoặc trận đã tạo
  bị mất đội (`BRACKET_LAYOUT_MATCH_TEAMS_LOST`). Khi đã bắt đầu, "Dùng mẫu" và bước 2 bị khoá.

## 2026-12-18 – Trận nhánh đấu chờ đội hiện ở các danh sách trận sắp đấu

- Bàn trọng tài, Lịch thi đấu và tab Lịch thi đấu sắp tới của OBS có thêm bảng **Trận chờ xác định đội**
  (`GET /api/competition/bracket-pending`): "SGP vs TBD" / "TBD vs TBD" kèm nguồn đội ("Thắng UB-R1-M1"), BO và giờ dự
  kiến; trọng tài chỉ thấy giải được phân công. Trận rời bảng này khi đã được tạo.
- Trên Lịch thi đấu, trận chờ đội có nút **Sửa** mở form giống trận thường nhưng chỉ sửa được giờ (và lý do); giải, mùa,
  đội, BO, giai đoạn, vị trí nhánh bị khoá. `PUT /api/competition/bracket-nodes/{id}/schedule` nay nhận
  `Competition.Manage` hoặc `Matches.Schedule`.

## 2026-12-17 – Lên lịch trận nhánh đấu khi chưa biết đội

- Mỗi trận trong khung nhánh có **giờ thi đấu dự kiến** (`BracketNodes.ScheduledStartTime`, migration
  `BracketNodePlannedStart`): đặt ở màn dựng khung (bước 1) hoặc nút **Lên lịch** trên sơ đồ nhánh, kể cả khi trận chưa
  có đội.
- Khi đủ hai đội và trận được tạo (tự động, Cập nhật nhánh đấu hoặc Tạo trận), trận nhận luôn giờ đã đặt. Trận đã tạo
  nhưng chưa bắt đầu: đổi giờ ở đây cũng dời giờ của trận (có Audit Log); trận đã đấu / miễn đấu / bị hủy không đổi được.
- Sơ đồ nhánh và màn dựng khung hiện giờ dự kiến trên từng trận.

## 2026-12-12 – Sơ đồ nhánh đấu gọn hơn, đường nối không đè lên trận

- Mọi cột trận (nhánh thắng, nhánh thua, chung kết tổng) cùng một độ rộng nên thẳng hàng; đường nối chạy trong khe giữa
  các cột và nằm dưới khối trận, không còn cắt ngang khối.
- Đường đội thua chỉ hiện khi rê chuột vào trận (hoặc trận đang chọn ở màn dựng khung); ô chưa có đội ghi luôn nguồn
  ("Thắng UB-R1-M1" / "Thua UB-R2-M1").
- Khối trận gọn hơn: BO cạnh trạng thái ở dòng đầu, bỏ dòng "Chưa có trận" và dòng "Đội thắng → … · Đội thua → …" (xem
  khi rê chuột vào mã trận), chỉ hiện "Chưa có giờ" với trận chưa đấu; tên đội dài bị cắt "…".
- Màn dựng khung (Competition Engine): khung sửa trận và **Kiểm tra khung** có tiêu đề, lề trong; chia 2 : 1, khung
  Kiểm tra khung (kèm nút **Lưu khung**) đi theo khi cuộn; nhóm "Đường đi sau trận", ô A/B hẹp và ẩn khi đội vô địch /
  bị loại.

## 2026-12-12 – Tự dựng khung nhánh đấu, hết Swiss chỉ cần ghép cặp (ADR-058)

- Màn **Nhánh đấu** (Competition Engine) có hai bước. **Bước 1 · Dựng khung nhánh đấu** (làm lúc nào cũng được): chọn
  mẫu (Nhánh thắng – nhánh thua / Loại trực tiếp, số đội) rồi chỉnh, hoặc **Thêm trận**; bấm vào trận để đặt tên, nhánh,
  vòng, **BO1/BO3/BO5/BO7**, **đội thắng đi tới** và **đội thua đi tới** (trận + ô A/B), hạt giống của ô nhận đội, xóa
  trận. Đường đội thắng màu xanh, đội thua màu đỏ nét đứt; ô **Kiểm tra khung** báo lỗi trùng ô, vòng lặp, thiếu chung
  kết… trước khi **Lưu khung**.
- **Bước 2 · Ghép cặp vòng đầu** (khi giai đoạn trước kết thúc): **Lấy đội đi tiếp** từ Swiss, **Ghép theo hạt giống**
  hoặc chọn tay từng ô (báo khi một đội bị chọn hai lần, ô trống = miễn đấu), **Xác nhận ghép cặp**. Sau đó đội thắng /
  đội thua tự sang trận kế tiếp theo khung như trước. Chưa có trận nào thì vẫn **Sửa khung** được.
- Màn xem nhánh đấu vẽ thêm đường đội thua và hiện BO từng trận.
- Thử trên dev (mùa thử "S1", giai đoạn Playoffs): mẫu 4 đội, BO5 + tên cho chung kết nhánh thắng, lưu, ghép 4 đội (bắt
  được đội trùng), xem nhánh, mở lại Sửa khung; đã xóa nhánh thử. 369 test đạt (thêm 7 test khung nhánh đấu).

## 2026-12-11 – Bàn trọng tài: con trỏ luôn ở ô tìm tướng khi nhập ban/pick

- Bấm vào một ô ban/pick, hoặc tự chuyển sang ô kế tiếp sau khi chọn tướng, con trỏ nằm sẵn trong ô "Tìm tướng" để gõ
  ngay, không phải bấm chuột vào ô tìm kiếm nữa. Ô tìm kiếm không còn bị khóa trong lúc đang lưu (trước đây khóa làm mất
  con trỏ); chọn tướng vẫn bị chặn cho tới khi lưu xong. Không giành con trỏ khi đang ở ô nhập khác hoặc hộp thoại.

## 2026-12-11 – Xem lại lần kiểm tra cấm tướng, chọn tướng có tìm kiếm (ADR-057)

- Thẻ "In-game ban check" có nút **Xem lại**: mở lại lần kiểm tra đã lưu như lúc xác nhận — ảnh cắt từng ô cạnh avatar
  tướng đã chọn, độ tin cậy, "Đã sửa (máy nhận: …)" khi người kiểm tra đổi tướng, tướng thêm tay, thiếu / thừa và ảnh chụp.
  Lần kiểm tra lưu trước bản này chỉ còn kết quả và ảnh chụp (chưa giữ từng ô).
- Ô chọn tướng mới: gõ một phần tên (không cần dấu, bỏ qua dấu nháy: "azzenka", "krik"), mũi tên + Enter để chọn, Esc
  để đóng; tướng gợi ý lên đầu, tướng phải cấm có dấu ✓. Dùng cho từng ô, "Tướng có trong ảnh nhưng không nhận ra" và màn
  Mẫu nhận diện tướng (lọc, đổi tướng).
- Thử trên dev với ảnh 6 tướng: đủ 6 ô, chọn bằng bàn phím, lưu, xem lại đúng; dữ liệu thử đã dọn. 362 test đạt.

## 2026-12-10 – Cắt ảnh khi kiểm tra cấm tướng, màn Mẫu nhận diện tướng (ADR-057)

- Hộp thoại kiểm tra: mỗi ảnh có nút **Cắt ảnh** — kéo chuột quanh danh sách Cấm tướng (kéo trong khung để di chuyển,
  hiện kích thước gốc), **Dùng phần này** thay ảnh bằng phần đã cắt (độ phân giải gốc). Bộ tìm ô nhận cả ảnh cắt sát một
  hàng; bỏ các khung vuông sáng khác cỡ ô tướng.
- Màn mới **Tướng → Mẫu nhận diện tướng** (quyền `Heroes.ManageIconSamples`, mặc định OBS / trọng tài / trưởng trọng tài /
  Admin): mỗi mẫu đã học hiện ảnh trong game cạnh avatar tướng, người xác nhận, thời gian; lọc theo tướng hoặc **chỉ mẫu
  trùng với tướng khác** (cùng một ảnh được học cho hai tướng → một bên bị chọn nhầm); **Đổi tướng** hoặc **Xóa** (ghi
  Audit Log, có hiệu lực ngay cho lần quét sau).
- Thử trên dev: ảnh cắt vẫn tìm đủ 11/11 ô; cố ý xác nhận sai một ô → màn mẫu đánh dấu "Trùng với …" cho cả hai mẫu; đổi
  tướng và xóa hoạt động. Dữ liệu thử đã dọn.
- Sửa: ô tướng có ảnh màu đậm (vd. Lorion xanh thẫm) làm viền ô bị nhuốm màu nên bị bỏ sót (ảnh 6 tướng chỉ nhận 5).
  Sau khi tìm được hàng cấm, các ô còn trống trong đúng hàng đó được xét lại chỉ theo độ sáng của viền. Thêm ảnh mẫu
  `ban-screen-row.webp` và test (6/6 ô).

## 2026-12-10 – Kiểm tra màn cấm tướng trong game (ADR-057)

- OBS / trọng tài bấm **Kiểm tra** ở thẻ **Kiểm tra cấm tướng trong game** (màn OBS và bàn trọng tài), chọn đội, tải / kéo
  thả / dán (Ctrl+V) 1–4 ảnh chụp danh sách Cấm tướng → AMOS tìm từng ô tướng và đoán tướng (máy chủ tự so ảnh, không dùng
  AI hay dịch vụ ngoài) → người kiểm tra xem ảnh cắt cạnh tướng đoán, sửa nếu sai, thêm tướng bị sót → **Lưu kết quả**.
- So với danh sách cần cấm của đội ở ván mới nhất (tướng đã chọn ở các ván trước khi Global Ban/Pick áp dụng + tướng bị
  khóa): **Đúng / Thiếu / Thừa**. Kết quả lưu theo ván và đội kèm ảnh làm bằng chứng; trọng tài thấy ngay ai kiểm tra, lúc
  nào, cấm thiếu / nhầm tướng nào; tự báo **Cần kiểm tra lại** khi danh sách cần cấm thay đổi.
- Hệ thống học từ các ô đã xác nhận: lần đầu nhiều ô "Chưa chắc" (avatar web khác icon trong game), sau đó cùng tướng được
  nhận "Chắc chắn". Thử trên dev với ảnh thật 1920×1080: tìm đủ 11/11 ô; sau khi học 11/11 "Chắc chắn"; quét ~0,7 giây
  (lần đầu sau khởi động ~7 giây để dựng chỉ mục).
- Quyền mới **Kiểm tra màn cấm tướng trong game** `Matches.CheckBanScreen` (OBS, trọng tài, trưởng trọng tài, Admin).
  Bảng `match.BanScreenChecks`, `hero.HeroIconSamples` (migration `BanScreenChecks`). Thư viện SkiaSharp (MIT).

## 2026-12-10 – Duy trì đăng nhập

- Màn đăng nhập có ô **Duy trì đăng nhập** (trình duyệt nhớ lựa chọn lần trước). Phiên có tick tự gia hạn mỗi lần làm mới
  token: chỉ hết khi không dùng `Jwt:RememberMeDays` ngày (mặc định 30). Phiên không tick giữ như cũ: hết sau
  `Jwt:RefreshTokenHours` (12 giờ) kể từ lúc đăng nhập.
- Cột `iam.Sessions.RememberMe` (migration `SessionRememberMe`). Thu hồi phiên, đổi mật khẩu, khoá thiết bị vẫn đăng xuất
  ngay như trước; máy phòng chiến thuật (đăng nhập bằng thiết bị) không đổi.
- Sửa câu thông báo khi trọng tài chọn bên giúp đội: nêu đúng đội chọn và bên đã chọn.

## 2026-12-09 – Key quyền riêng cho từng màn hình

- Màn hình trước đây mượn quyền của màn khác nay có key riêng (hiện trong Vai trò & quyền):
  **Khu thi đấu** `Venues.View` / `Venues.Manage` (trước là Tournaments.Manage), **Discord** `Discord.View` /
  `Discord.Manage` (trước là Tournaments.Manage), **Duyệt vật dụng** xem bằng `Items.View` (trước là Matches.Operate),
  **Biên bản trận** `Matches.ViewReport` (trước là Matches.Operate). `Items.Review` chuyển vào nhóm Trận đấu.
- Migration `ScreenPermissionKeys` cấp key mới cho mọi vai trò đang có key cũ, nên không ai mất màn hình; Admin bỏ bớt theo
  vai trò nếu cần. Trang Discord ẩn các thao tác khi chỉ có Discord.View; nút Biên bản trận trên bàn trọng tài theo
  Matches.ViewReport.
- Nhắc hạn nộp cấu hình được ở Mặc định hệ thống / Mùa giải / Giai đoạn / Trận (mục **Nhắc hạn nộp**): bật riêng nhắc đội
  hình, nhắc vật dụng, tối đa 6 mốc 5 phút – 30 ngày; mặc định cả hai, 1 ngày và 1 giờ.

## 2026-12-08 – Bot Discord nhắc nhở và thông báo cho đội (ADR-056)

- Module mới `Amos.Modules.Discord` (Discord.Net): bot chạy khi đặt `DISCORD_BOT_TOKEN`, slash command `/amos connect`
  (mã liên kết một lần lấy trên AMOS, ngôn ngữ English / Tiếng Việt, tag người hoặc role), `/amos mention add|remove`,
  `/amos language`, `/amos status`, `/amos test`, `/amos disconnect`; chỉ người có quyền Manage Channels dùng được.
- Kênh của đội nhận: nhắc nộp đội hình ván 1, nhắc đăng ký vật dụng, vật dụng được duyệt / duyệt một phần / duyệt tất cả /
  bị từ chối / bị hủy duyệt; embed theo ngôn ngữ kênh, tag người/role đã cấu hình, nút mở trang trận nếu đặt
  `DISCORD_PUBLIC_BASE_URL`. Thử lại tối đa 5 lần; mất quyền / kênh bị xóa → trạng thái Lỗi.
- Nhắc hạn (module Trận, mỗi phút; không chạy trên Local Server): 24 giờ và 1 giờ trước hạn (hoặc giờ bắt đầu nếu không có
  hạn), cho đội chưa nộp đội hình và đội chưa có vật dụng / còn nháp / còn bị từ chối chưa gửi lại; cũng hiện trên chuông web.
- Trang **Discord** (nay Discord.View / Discord.Manage): trạng thái bot, link mời, mỗi đội của giải: server, kênh, ngôn ngữ, tag, trạng thái,
  lần gửi cuối; Tạo mã / Gửi thử / Bỏ tag / Ngắt kết nối. Migration `DiscordBotAndReminders`.

## 2026-12-07 – Cổng đội trên web: đội hình ván 1, đăng ký vật dụng, khu thi đấu (ADR-055)

- Cấu hình trận (Hệ thống → Mùa → Giai đoạn → Trận) có nhóm mới **Cổng đội & đăng ký trước trận**: phòng thi đấu trên web
  (tắt = chỉ vào phòng bằng AMOS Team Desktop), hạn nộp đội hình ván 1, hạn đăng ký vật dụng (Tắt / Không hạn / Giờ cố định
  trong ngày hoặc N ngày trước / X phút trước giờ bắt đầu), múi giờ sự kiện.
- Tài khoản đội trên web: trang **Lịch thi đấu & đăng ký** với các trận sắp tới (đối thủ, giờ, khu thi đấu, trạng thái đội
  hình và vật dụng, hạn chốt), kết quả gần đây; mỗi trận có tab **Đội hình ván 1** (lưu là nộp, sửa được đến hạn) và
  **Vật dụng** (nháp, gửi duyệt nhiều cái, sửa & gửi lại khi bị từ chối, hủy, sao chép từ trận trước, lọc theo khu vực,
  lịch sử từng vật dụng). Khi trận đang mở và web được phép, trang đội vẫn hiện phòng thi đấu như trước.
- Trọng tài: form Chuẩn bị trận điền sẵn đội hình đội đã nộp (vẫn sửa được); khác bản đội nộp thì đội được báo và lịch sử ghi lại.
- Trang **Duyệt vật dụng** (Trưởng trọng tài, Admin; trọng tài xem): duyệt toàn bộ / một số khu vực (kèm lý do), từ chối,
  hủy duyệt, duyệt tất cả của một đội, in theo khu vực. Quyền mới `Items.Review` (migration cấp cho Trưởng trọng tài và Admin).
- Trang **Khu thi đấu**: danh mục khu thi đấu và khu vực (mẫu 4 khu vực khi tạo); gán cho mùa, giai đoạn, vòng; ghi đè theo
  trận trong form lịch thi đấu.
- Khu thi đấu và khu vực có thêm **Tên tiếng Anh** (không bắt buộc; mẫu khu vực điền sẵn). Giao diện ngôn ngữ khác tiếng Việt
  hiện tên tiếng Anh; bản in theo khu vực và lịch sử vật dụng ghi cả hai tên ("Phòng đội (Team room)"). Sao chép vật dụng giữa
  hai khu thi đấu khớp khu vực theo tên tiếng Việt, rồi theo tên tiếng Anh. Migration `VenueEnglishNames`.
- Lịch sử vật dụng: các mục ghi trong cùng một thao tác (Tạo + Gửi, Sửa + Gửi lại) cách nhau ít nhất 1 ms để luôn đúng thứ tự.
- Migration `TeamPortalItemsAndVenues` (Venues, VenueAreas, StageRoundVenues, Season/Stage/Match.VenueId,
  TeamLineupSubmissions, ItemRequests, PreMatchHistory). Ảnh vật dụng lưu trong kho file (`items/…`), xem qua `GET /api/item-images`.

## 2026-12-06 – Sửa bên sân và đội hình ván 1 trước khi khóa lựa chọn (ADR-054)

- Trận Đã chuẩn bị, chưa khóa: nút **Sửa bên sân & đội hình** mở lại form Chuẩn bị với lựa chọn hiện tại; **Lưu thay đổi**
  gọi `PUT /api/matches/{id}/prepare`. Đổi bên sân thì xóa chữ ký ván 1 (hai đội ký lại), chỉ đổi đội hình thì giữ.
- Đã khóa: nút bị vô hiệu, server từ chối; Mở khóa lựa chọn (kèm lý do) để sửa.

## 2026-12-06 – Ký nhận màu: đội nhận màu ký khi nhận màu, khung xác nhận chỉ còn đội hình (ADR-053)

- Ván 2+: đội chọn phe vẫn ký trong hộp thoại Xác nhận. Đội còn lại chỉ xác nhận đội hình, không bị chặn vì chưa ký.
- Đối thủ đã chọn màu trước khi đội submit: màu hiện ngay trên form, ô **Ký nhận màu** nằm trong hộp thoại Xác nhận, thông
  báo màu tự được đánh dấu đã nhận. Đội submit trước: bước riêng, thông báo màu có ô ký và nút **Ký nhận màu**; thanh xác
  nhận cũng có nút này nếu thông báo đã bấm nhận ở chỗ khác.
- API `PUT /api/games/{id}/camp-signature` (Team.Participate); server chỉ nhận chữ ký của đội nhận màu sau khi đội chọn phe
  đã xác nhận (`CAMP_SIDE_NOT_CHOSEN`) và trước khi ván bắt đầu.

## 2026-12-04 – Xác nhận & khóa lựa chọn ván 1 khi trận khác đang đấu (ADR-051)

- Trận **Đã chuẩn bị**: sau khi 2 đội ký ván 1 tại bàn, trọng tài bấm **Xác nhận & khóa lựa chọn**, bấm được cả khi trận khác
  đang đấu (trước đây chỉ có "Chuẩn bị bắt đầu", bị chặn bởi trận kia). Đây cũng là "Bước tiếp theo" ở khung Điều khiển.
- Đã khóa: ô ký ván 1 có nhãn "Đã khóa", ẩn nút Ký / Ký lại; server từ chối ký lại (`MATCH_SELECTION_CONFIRMED`). Hiện giờ
  xác nhận. **Mở khóa lựa chọn** (kèm lý do, ghi Audit Log) khi cần ký lại, chỉ lúc trận còn Đã chuẩn bị.
- "Chuẩn bị bắt đầu" giữ nguyên điều kiện (trận kia kết thúc, đủ chữ ký nếu bắt buộc) và tự khóa nếu chưa xác nhận.
- Migration `MatchSelectionConfirmed` (`Matches.SelectionConfirmedAt/By`); Đặt lại trận (kiểm thử) xóa cả hai.

## 2026-12-04 – Ghi màn hình máy phòng chiến thuật khi đội xác nhận (ADR-050)

- **AMOS Team Desktop** quay toàn bộ màn hình chính từ lúc đội phải xác nhận bên sân / đội hình hoặc trả lời đề xuất của
  trọng tài đến 8 giây sau khi xong (thông báo chỉ cần "Đã đọc" không quay). Đội thấy "● Đang ghi màn hình" trên dải nhắc.
- Ít tài nguyên: chỉ nhận khung khi màn hình đổi (DXGI; GDI khi Windows không cho), tối đa 15 khung/giây, 1 khung/giây khi
  đứng yên; app tự đổi màu sang NV12, nén H.264 bằng bộ nén phần cứng (NVENC / Quick Sync / AMF nếu có). Đo trên máy dev
  (1080p, GDI, NVENC): ~1,8% CPU khi màn hình đổi liên tục, ~4 MB/phút; màn hình đứng yên ~0,5 MB/phút.
- MP4 phân mảnh: tắt app giữa chừng vẫn xem được phần đã ghi (đã thử). Mỗi khung có con trỏ chuột và nhãn máy · trận · ván ·
  đội · giờ; file JSON kèm theo (trận, ván, đội, lý do, thời lượng, SHA-256).
- Lưu `%ProgramData%\AMOS\TeamDesktop\Recordings`, tự xoá sau 30 ngày / quá 20 GB. Không gửi lên server.
- Xem: khay hệ thống → **Xem bản ghi màn hình…** → đăng nhập tài khoản Trọng tài trở lên → danh sách (trận, ván, đội, nội
  dung, thời lượng); mở bằng trình phát của Windows, cảnh báo nếu file bị sửa sau khi ghi.
- Bật / tắt chung: Thiết bị → Nhắc và khóa máy phòng chiến thuật → "Ghi màn hình khi đội xác nhận" (mặc định bật; migration
  `DesktopRecordScreen`). Tự kiểm tra bộ ghi trên máy: `AmosTeamDesktop.exe --record-test 20 C:\temp\test.mp4`.

## 2026-12-04 – Chuẩn bị trận khi trận khác đang đấu; ký chọn sân trên biên bản

- **Luồng trận mới:** Chuẩn bị trận → **Đã chuẩn bị** (nhiều trận cùng lúc; 2 đội vào phòng ngay; ký ván 1 tại bàn
  trọng tài) → nút **Chuẩn bị bắt đầu** → **Chờ các đội** → Bắt đầu. Khoá "một trận hoạt động" chuyển sang bước Chuẩn bị
  bắt đầu: nút này khoá với lý do "Đang có trận khác hoạt động" cho tới khi trận kia kết thúc. Một đội không thể ở 2 trận
  mở cùng lúc.
- **OBS / đội:** OBS theo trận giữ khoá (Chờ các đội / Đang thi đấu); tab Lịch thi đấu sắp tới và danh sách của bàn trọng
  tài đưa trận "Đã chuẩn bị" lên đầu; khi trận được bấm Chuẩn bị bắt đầu, OBS chuyển sang trận đó. Thông báo cần xác nhận của trận
  khác vẫn hiện trong khung thông báo OBS. Đội vào thẳng trận của mình (trận đang đấu hoặc trận vừa được chuẩn bị).
- **Ký chọn sân:** khung ký (canvas, chuột / bút / tay) — ván 1 ở bàn trọng tài sau Prepare (thẻ "Ký chọn sân — Ván 1",
  ký / ký lại cho từng đội), ván 2+ trong hộp thoại Xác nhận của đội. Cài đặt trận "Bắt buộc ký chọn sân" (mặc định tắt):
  chặn Chuẩn bị bắt đầu khi thiếu chữ ký ván 1, chặn Xác nhận của đội khi chưa ký (ván 2+).
  Chữ ký in ở ô **Sign for Camp Selection** của Match Report (in và Tải PDF). Migration `CampSignatures`. ADR-049.
- Kiểm thử e2e: các script `smoke_*.py` gọi thêm `/ready` sau Prepare; `smoke_concurrency.py` kiểm tra chuẩn bị 2 trận được,
  chỉ 1 trận qua được Chuẩn bị bắt đầu.

## 2026-12-04 – Biên bản trận đấu (Match Report, Replacement Report): in hoặc tải PDF

- Bàn trọng tài: khi trận kết thúc có thẻ **Biên bản trận đấu** → mở trang biên bản (tab mới) gồm Match Report của 2 đội và
  Replacement Report của đội có thay người (đội không thay người thì không in). Nút **In** và **Tải PDF** (một file cho cả
  trận, tên `MÃ-TRẬN_ĐỘI-A_vs_ĐỘI-B_Match_Report.pdf`).
- Match Report theo mẫu "[AIC 2026] MATCH REPORT": Date & Time, Event, Stage, BO, Team; mỗi ván một cột (số cột = BO của
  trận); Red/Blue, ô ký chọn bên, Ban (số dòng theo số ban thực tế), Pick, Winner/Loser (ghi "(penalty)" khi kết quả do án
  phạt), Technical problems (sự cố của trận / của đội), Behavior (vi phạm, án phạt), Final result, Total Score, ô ký HLV /
  đội trưởng và trọng tài. Lấy lượt chính thức của mỗi ván (remake không tính).
- Replacement Report theo mẫu "REPLACEMENT REPORT": Time, Tournament, Match, Team, Game 2…N với Out / In (tên trong game +
  vị trí), ghi chú 3 phút, chữ ký HLV / quản lý.
- Cấu hình theo giải (Giải đấu → Tổng quan → **Biên bản trận đấu**): ảnh đầu biên bản (ảnh ngang; chưa tải thì dùng logo
  giải), tên giải trên biên bản, ghi chú Replacement Report. Migration `TournamentReportSettings` (3 cột rỗng được).
- Frontend thêm `jspdf` 4.2.1 và `html2canvas` 1.4.1 (MIT), chỉ tải khi bấm Tải PDF. ADR-048.

## 2026-12-04 – Form xác nhận và thông báo đối thủ: nổi bật bên sân và IN / OUT, câu chữ gọn; cảnh báo app song ngữ

- Form xác nhận (trang đội / app phòng chiến thuật): khung tóm tắt "Phe của đội" (nhãn Bên Xanh / Bên Đỏ đặc, to; thẻ
  "Đổi phe" khi đổi) và "Thay người" (vị trí · IN người vào · OUT người ra). Cùng tóm tắt ở thanh trạng thái, popup xác nhận
  cuối và khi đã xác nhận (so với đội hình ván trước). Bảng đội hình: dòng đổi người có viền, người ra gạch tên + OUT, người
  vào có IN và ô chọn viền xanh; cột "Ván N".
- Câu chữ ngắn hơn ở 6 ngôn ngữ ("Lưu nháp", "Hoàn tác", "Chọn đủ 5 vị trí"…); bỏ các câu trùng với khung tóm tắt.
- Popup "Thông tin từ đối thủ" (đội nhận thông tin): cùng kiểu — "X chọn bên sân · Ván N" với 2 nhãn màu to (bên của
  đối thủ / bên của đội bạn), thay người hiện vị trí · IN · OUT như form xác nhận (dùng chung `SwapChips`).
- Thuật ngữ: đội **chọn** bên sân, không còn "đổi bên / đổi phe / switch side" ở mọi màn hình và thông báo (6 ngôn ngữ);
  thay đổi của trọng tài gọi là "điều chỉnh". Form xác nhận gắn thẻ "Đội bạn chọn" khi đội có quyền chọn bên.
- Thông báo có tên đội (chọn bên, thay người, trọng tài điều chỉnh, bắt đầu / kết thúc trận) hiện logo đội cạnh tên: chuông
  thông báo, khung Thông báo (OBS / đội), popup "Thông tin từ đối thủ" và khung theo dõi xác nhận ở bàn trọng tài. Logo lấy
  từ trận của thông báo (`TeamTag`); tên không thuộc trận đó giữ dạng chữ.
- App: dải nhắc (vàng) và dải khóa (đỏ), màn hình phụ, bong bóng khay có 2 dòng Việt / Anh.
- Kiểm thử: type-check; xem form (đang mở / không đổi / đã xác nhận, vi + en) và popup thông báo đối thủ (vi + en) bằng snapshot thật của trận dev trong một
  trang xem thử tạm (đã xóa); app thật với trang giả lập chụp dải vàng và dải đỏ.

## 2026-12-03 – Máy phòng chiến thuật: nhắc trước, khóa sau (cấu hình được), mở khóa / ẩn từ bàn trọng tài

- App: khi đội có việc, cửa sổ tự hiện lên (kể cả đang ẩn ở khay / thu nhỏ) với dải vàng nhắc (việc, thời gian còn lại, lúc
  khóa); đội vẫn thu nhỏ được, nháy taskbar + bong bóng khay mỗi 30 giây. Với "Bắt buộc", sau N giây kể từ lúc việc bắt đầu
  (theo giờ server) máy mới khóa toàn màn hình; việc đã quá N giây thì khóa ngay. Xong việc → cửa sổ về chỗ cũ.
- Cấu hình chung mọi máy (`DesktopSettings.EnforceLock`, `LockAfterSeconds`, mặc định bật / 60 giây, migration
  `DesktopLockPolicy`): Thiết bị (Devices.Manage) và bàn trọng tài (Matches.Operate), gửi tới app qua lần poll kế tiếp.
- Bàn trọng tài: trạng thái cửa sổ từng máy (đang khóa / đang nhắc / mở / thu nhỏ / ẩn), nút **Mở khóa** (việc hiện tại
  không khóa nữa, vẫn nhắc) và **Ẩn cửa sổ**. Lệnh đi realtime (`desktop.command` tới session đội trên máy) và qua poll
  (≤ 3 giây); app chạy mỗi lệnh một lần; nhật ký `Device.Command`.
- Kiểm thử: app thật với trang giả lập (16/16 bước: nhắc → khóa đúng mốc, mở khóa / ẩn từ xa, tự mở lại khi đã ẩn, tắt
  bắt buộc chỉ nhắc); API dev (lưu / chặn giá trị sai / lệnh / trạng thái cửa sổ); giao diện bàn trọng tài và Thiết bị.
  Chưa thử với một trận thật trên UAT (cần deploy + exe mới).

## 2026-12-03 – App Windows cho máy phòng chiến thuật (AMOS Team Desktop)

| Hạng mục | Kết quả |
|---|---|
| App | `src/desktop/Amos.TeamDesktop` (WinForms + WebView2, không thuộc `Amos.sln`): chạy nền ở khay hệ thống, tự khởi động cùng Windows, chỉ mở giao diện đội tại `/desktop`; Cài đặt (tên máy, địa chỉ server, đăng ký máy bằng tài khoản Admin) (ADR-047) |
| Đăng nhập | Loại thiết bị mới `TeamDesktop`; trọng tài gán máy cho đội ở thẻ **Máy phòng chiến thuật** trên bàn trọng tài; máy tự đăng nhập tài khoản đội bằng mã bí mật của máy (`POST api/auth/device-login`), không cần mật khẩu; kết thúc hoặc reset trận thì tự bỏ gán và đăng xuất |
| Cưỡng chế | Khi đội phải xác nhận, chấp nhận/từ chối điều chỉnh hoặc xác nhận đã đọc thông báo: app bật toàn màn hình, nằm trên mọi cửa sổ, khóa Alt+Tab/phím Windows, che các màn hình phụ; xong thì trả lại máy như trước |
| PIN | Một PIN chung cho trọng tài (Thiết bị → **PIN app phòng chiến thuật**) để mở Cài đặt, thoát app, mở khóa khẩn cấp (Ctrl+Shift+F12, 2 phút); máy lưu bản băm để dùng khi mất kết nối |
| Dữ liệu | Migration `StrategyRoomDesktop` (cột gán máy trên `iam.Devices`, bảng `iam.DesktopSettings`) |
| Kiểm thử | Unit tests backend PASS (57/36/95/106); tsc PASS; build app PASS; API: gán/bỏ gán, đăng nhập máy, sai đội, sai mã bí mật, PIN; trình duyệt: thẻ gán máy, thẻ PIN, trang `/desktop` tự đăng nhập rồi về màn hình chờ khi bỏ gán. **Chưa chạy app thật trên Windows** (khóa màn hình/bàn phím) – cần thử theo UAT-20e |

---

## 2026-12-02 (khuya, 3) – Ô chọn dạng thẻ, ẩn/hiện Ban/Pick live, điều chỉnh áp dụng ngay

| Hạng mục | Kết quả |
|---|---|
| Realtime đội | Sửa: bật/tắt giao diện đội giờ cập nhật ngay trên màn hình đội (sự kiện được ghi vào outbox trước khi lưu) |
| Ô chọn | Bên sân, đội, kiểu đấu lại, đội thắng, chế độ nhập Cấm/Chọn dùng thẻ chung (`ChoiceGroup`, `SideChoice`, `TeamChoice`, `Segmented`); bỏ thẻ "Giữ bên …" |
| Giao diện đội | Trọng tài ẩn/hiện thêm "Ban/Pick live" (migration `TeamViewDraftAndDirectOverride`) |
| Điều chỉnh | Quyền `Matches.OverrideWithoutAcceptance`: popup điều chỉnh có ô áp dụng ngay, không cần đội đối phương chấp nhận (trạng thái `Applied`) (ADR-046) |
| Kiểm thử | Unit tests backend PASS (57/36/95/106); tsc PASS; trình duyệt: công tắc Ban/Pick live, popup điều chỉnh có ô áp dụng ngay; chưa gửi điều chỉnh áp dụng ngay thật trên trận đang dùng |

---

## 2026-12-02 (khuya, 2) – Phòng thi đấu của đội theo chuẩn OBS, form xác nhận dạng popup

| Hạng mục | Kết quả |
|---|---|
| Giao diện đội | Phần đầu trận, thẻ đội hình (IN/OUT), Global Ban/Pick theo ván dùng chung với OBS; khung Thông báo bên phải (ADR-045) |
| Popup | Form xác nhận (chọn bên, đội hình, xác nhận), đề xuất override, thông báo đổi/giữ bên – thay người của đối thủ là popup, tự mở một lần, một popup tại một thời điểm |
| Trọng tài | Thẻ "Giao diện đội tuyển": ẩn/hiện Global Ban/Pick và bảng Các ván trên màn hình đội (`PUT /api/matches/{id}/team-view`, migration `AddTeamViewToggles`) |
| Kiểm thử | Unit tests backend PASS; kiểm tra trình duyệt: công tắc trọng tài, phòng thi đấu (mô phỏng tài khoản đội), popup xác nhận / mật khẩu / thông báo đối thủ, màn OBS sau khi tách component |

---

## 2026-12-02 (khuya) – Màn hình OBS gọn hơn, xem lại cấm/chọn từng ván

| Hạng mục | Kết quả |
|---|---|
| Thông báo OBS | Chỉ còn bắt đầu/kết thúc trận, chọn bên sân, thay người – có chi tiết (Xanh/Đỏ là đội nào; vị trí, ai vào thay ai) (ADR-044) |
| Giao diện OBS | Bỏ khung "Thay đổi gần đây"; Cấm/Chọn trực tiếp thu gọn được (mặc định thu gọn); Global Ban/Pick to hơn, lọc theo chất tướng |
| Lịch sử trận | Bảng "Các ván" có "Cấm/Chọn · Ván N" cho từng ván, chọn được lần đấu lại |
| Kiểm thử | E2E mới `smoke_obs_notifications.py` PASS; `smoke_match_flow.py`, `smoke_team_confirmation_password.py`, `smoke_game_statistics.py` PASS; Matches 57/57; kiểm tra trình duyệt màn OBS |

---

## 2026-12-02 (tối) – Tắt mật khẩu khi đội xác nhận

| Hạng mục | Kết quả |
|---|---|
| Nguyên nhân | Cấu hình "Xác nhận điều chỉnh bằng mật khẩu" chỉ áp dụng cho việc đội chấp nhận điều chỉnh (override); xác nhận bên sân/đội hình giữa các ván luôn đòi mật khẩu (§25.1), không có cấu hình |
| Sửa | Cấu hình mới **Xác nhận của đội bằng mật khẩu** (mặc định bật), áp dụng cho trận chuẩn bị sau khi đổi (ADR-043) |
| Kiểm thử | Unit `MatchSettingsTests` (4 ca, gồm snapshot cũ vẫn bắt mật khẩu); E2E `smoke_team_confirmation_password.py` PASS; `smoke_match_flow.py` PASS (mặc định vẫn bắt mật khẩu) |

---

## 2026-12-02 (tối) – Bổ sung / sửa thống kê sau khi kết thúc ván

| Hạng mục | Kết quả |
|---|---|
| Bổ sung thống kê | Bàn trọng tài → bảng "Các ván đấu": nút **Bổ sung / sửa thống kê** cho từng ván đã chơi (kể cả khi trận đã kết thúc). Form điền sẵn số liệu đã có, đội thắng chỉ hiển thị, bắt buộc lý do; lưu ⇒ phòng trận/OBS cập nhật ngay, Audit `Game.StatisticsEdit` (ADR-042) |
| Kiểm thử | Unit `GameStatisticsRulesTests` (10 ca) + Matches 53/53 PASS; E2E `smoke_game_statistics.py` PASS; `smoke_match_flow.py` PASS (End Game không đổi hành vi) |

---

## 2026-12-02 (chiều) – Reset trận, đối thủ xác nhận đổi sân/người, sao lưu UAT

| Hạng mục | Kết quả |
|---|---|
| Reset trận | Trưởng trọng tài/Admin đưa trận về "Scheduled" (giữ mã, đội, lịch, BO, cấu hình): xem trước dữ liệu sẽ xóa, lý do + gõ mã trận, Audit; chặn khi có kỷ luật hoặc nhánh đấu đã đi tiếp (ADR-040). Bật bằng `Matches:ResetEnabled` (`MATCH_RESET_ENABLED` trong Docker; UAT bật, mặc định tắt). Migration `GrantMatchResetPermission` |
| Xác nhận của đối thủ | Đội đổi sân/thay người khi xác nhận giữa các ván → đội còn lại thấy khung cảnh báo nổi bật trong phòng thi đấu (bên sân mới, vị trí: người ra → người vào) và bấm "Đã nhận thông tin"; trọng tài xem trạng thái theo từng tài khoản (ADR-041). Migration `GrantTeamNotificationAcknowledge` |
| Sao lưu UAT | `deploy/uat/uat-snapshot.ps1 save|restore|list`: backup database (COPY_ONLY, CHECKSUM) + tệp tải lên, lưu ở `.local/uat-backups/` |
| Kiểm thử | E2E `smoke_match_reset.py` PASS; thể thức (chặn reset trận nhánh đã đi tiếp) PASS; luồng trận (đối thủ xác nhận đổi sân/thay người, trọng tài thấy trạng thái) PASS |

---

## 2026-12-02 (chiều) – Global Ban/Pick dễ kiểm tra

- Lỗi hiển thị: trận chưa "Chuẩn bị" hiện "Global Ban/Pick: Tắt" và không có tướng bị khóa (màn hình chỉ đọc cấu hình chốt lúc Prepare). Nay hiển thị cấu hình sẽ được chốt (Trận > Giai đoạn > Mùa > Mặc định, kèm tướng khóa theo giải), gắn nhãn "Dự kiến". Luật Draft trước đó vẫn đúng.
- Khung Global Ban/Pick (OBS, đội tuyển, trọng tài) dạng checklist: trạng thái ván hiện tại, quy tắc ván mở lại tướng theo BO, danh sách tướng từng đội không được chọn (ảnh + tên, sắp xếp), tướng khóa toàn giải, nút sao chép danh sách.
- E2E thể thức kiểm tra thêm: trận chưa chuẩn bị hiển thị Global Ban/Pick bật + tướng bị khóa.

---

## 2026-12-02 (chiều) – Theo dõi mùa giải, roster, logo

| Hạng mục | Kết quả |
|---|---|
| Tổng quan thi đấu | Tab đầu tiên của mùa giải + trang `/overview` (Trọng tài, OBS, Trưởng trọng tài, Admin): Swiss theo vòng và nhóm thành tích (2-0, 1-1…), bảng W-L đi tiếp/bị loại; vòng tròn/bảng; nhánh đấu có giờ thi đấu và BO từng trận; cập nhật realtime + 30 s |
| Roster | Đưa tuyển thủ chưa thuộc đội vào roster → tự ghi chuyển nhượng "Gia nhập" và đội hiện tại (ADR-039); HLV/Trợ lý HLV/Quản lý không được vào đội hình ra sân (đã sửa lỗi cũ: trước đây được tính đủ điều kiện) |
| Sửa lỗi | Trận chưa chuẩn bị bị xử Walkover/Forfeit dùng BO3 mặc định thay vì BO của giai đoạn (BO7 → 2–0): nay lấy BO theo Trận > Giai đoạn > Mùa (4–0) |
| Dữ liệu AIC (UAT) | Tên thi đấu bỏ tag đội, 101 tuyển thủ gắn đội, 24 thành viên ban huấn luyện, logo 16 đội từ Liquipedia |
| Kiểm thử | Unit 280/280; E2E 5 bộ cũ + thể thức (kèm kiểm tra tỉ số Walkover theo BO) + luồng trận (kiểm tra gắn đội, HLV bị từ chối khỏi đội hình) PASS |

---

## 2026-12-02 (trưa) – Thể thức AIC 2026 + cải tiến Competition Engine

| Hạng mục | Kết quả |
|---|---|
| Engine | Swiss "chạm N" (đội đủ 3 thắng/3 thua không bị ghép tiếp), BO5 tự gợi ý cho cặp quyết định, BO theo từng cặp; BO theo vòng nhánh đấu (`UB-R1`, `LB-R1`, `GF`…); `decidingGame.minimumBestOf` (chỉ ván 7 của BO7 mở lại Global Ban/Pick). Migration `AddCompetitionFormatRules` (4 cột thêm) – ADR-038 |
| Kiểm thử | Unit 280/280 (thêm 29 test thể thức); E2E `smoke_format_swiss_playoffs.py` PASS (16 đội, 5 vòng Swiss: 0/0/4/6/3 cặp BO5, 8 đội đi tiếp, nhánh thắng/thua UB-R1 & LB-R1 BO5, còn lại BO7 tới Chung kết tổng) |
| Giao diện | Cài đặt giai đoạn (Swiss/BO theo vòng), xem trước Swiss (W-L, trạng thái, BO từng cặp), tùy chọn "ván quyết định áp dụng từ BO…", 6 ngôn ngữ |
| UAT | Giải AIC 2026: 16 đội, 101 tuyển thủ, 16 tài khoản Team, Volkath bị cấm toàn giải, Swiss + Playoffs cấu hình sẵn, 8 trận Round 1 theo lịch 3–4/12. Script dùng chung `deploy/uat/import_tournament.py` |

Chưa kiểm bằng trận thật: luật ván 7 mở lại tướng (chỉ unit test – chơi đủ 7 ván qua API quá dài).

---

## 2026-12-02 (sáng, sau Cloud Sync) – Docker Local Server: đã build và chạy thật

| Hạng mục | Kết quả |
|---|---|
| `docker compose build` (backend .NET 10, web Nginx + SPA) | Thành công |
| Bảo mật image | Thêm `.dockerignore` (trước đó build context sẽ gửi cả `.local/` – khóa JWT dev, mật khẩu – và `bin/obj`, `node_modules`, `data/`); kiểm tra image không chứa `.local`/khóa; backend chạy user không phải root |
| Khởi động stack (SQL Server 2022, Redis, backend, Nginx) | Migration tự chạy, tạo Admin bootstrap, `/health` = Healthy qua Nginx |
| Hero Sync trong container | 130 tướng, 266 ảnh lưu trên volume, 0 lỗi; ảnh phục vụ qua Nginx |
| 5 bộ E2E qua Nginx (`http://localhost:8088`) | PASS cả 5 |
| SPA + SignalR qua Nginx | Đăng nhập được, trạng thái "Đã kết nối", WebSocket nâng cấp `101` qua Nginx |
| Thay đổi cấu hình | Giới hạn đăng nhập/phút cấu hình được trong compose (`RATE_LIMIT_LOGIN_PER_MINUTE`, mặc định 10 – nhiều thiết bị sau một IP NAT có thể cần tăng); Nginx `client_max_body_size` 110m (đồng bộ Cloud) |

Stack test vẫn đang chạy (project `amos`, cổng 8088, file `deploy/.env` không commit, mật khẩu Admin trong `.local/docker-credentials.md`).
Dừng: `docker compose -p amos -f deploy/docker-compose.local.yml --env-file deploy/.env down` (thêm `-v` để xóa dữ liệu).
Chưa kiểm: chạy vai trò Cloud/Local bằng Docker (đã kiểm bằng 2 tiến trình .NET), HTTPS (chưa có domain/chứng chỉ).

---

## 2026-12-02 (sáng) – Phase 06: Cloud Synchronization

Chủ dự án yêu cầu "Triển khai Cloud Sync". OQ-SYNC-01..03 được quyết định **tạm** theo khuyến nghị đã ghi (chờ review),
chi tiết ADR-030 … ADR-037. Thiết kế + vận hành: `docs/architecture/local-first-architecture.md`.

| Hạng mục | Kết quả |
|---|---|
| Module `Amos.Modules.Sync` | Change capture (Outbox có thứ tự = thứ tự commit), Inbox idempotent, phiên bản theo dòng, quyền ghi theo giải (check-out / check-in / thu hồi), xung đột + giải quyết, snapshot cấp dữ liệu cho Local Server, truyền tệp (SHA-256), Stale Data cho Remote OBS, đồng bộ thu hồi phiên và xác nhận thông báo |
| Migration `AddCloudSync` | Chỉ thêm: schema `sync` (8 bảng) + cột `SyncId` cho AuditLogs, DraftViolations, Substitutions. Đã áp dụng cho `AMOS_Dev`; database test mới `AMOS_Local` |
| Unit test | `Amos.Modules.Sync.Tests` 35/35; toàn bộ 250/250 (Heroes 95, Matches 43, Competition 77, Sync 35) |
| E2E 2 máy chủ thật `smoke_cloud_sync.py` | 43/43 kiểm tra PASS (chạy 3 lần) – mất Internet giữa trận, Stale Data, kết nối lại, trùng lặp/giả mạo, xung đột, thu hồi lease khi offline… |
| 5 bộ E2E cũ chạy trên Cloud (capture bật) | PASS; Local nhận đủ dữ liệu – 8 bảng đối chiếu khớp tuyệt đối, 0 xung đột |
| Giao diện | Trang Synchronization Management + banner Stale Data + 6 ngôn ngữ (xem mục dưới) |

Lỗi tìm thấy và đã sửa trong lúc kiểm thử: audit đăng nhập chặn snapshot đầu tiên; cache quyền 1 phút không thấy quyền
vừa đồng bộ (thêm `IReplicatedChangeObserver`); đăng nhập ở hai máy tạo xung đột `User.LastLoginAt` (mốc hoạt động
lấy giá trị mới nhất). Các xung đột thử nghiệm cũ do lỗi này đã được giải quyết qua API.

Giới hạn còn lại (ghi trong tài liệu): Local Server phải khởi tạo trên database trống; dòng bị xóa trên Cloud không bị
xóa khi tải lại snapshot; hai máy phải cùng phiên bản ứng dụng; Outbox của Cloud chưa dọn định kỳ; khóa node là quyền
nhân bản toàn phần (security-review #13, chờ quyết định có giới hạn node chỉ gửi dữ liệu giải đấu hay không);
nhà cung cấp Cloud / domain / HTTPS chưa chọn.

---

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
| 06 Hybrid Deployment | Docker Compose Local Server (SQL Server, Redis, backend, Nginx + SPA, WebSocket), tài liệu vận hành offline, Cloud Sync | **Hoàn thành, đã kiểm thử** (sáng 2026-12-02): Cloud Sync kiểm với 2 máy chủ thật; Docker đã build và chạy, E2E pass qua Nginx. Còn: chọn hạ tầng Cloud/HTTPS (OQ-SYNC-01) |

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

1. ~~Cloud Synchronization chưa triển khai~~ → đã triển khai sáng 2026-12-02 (xem mục đầu); OQ-SYNC-01..03 quyết định tạm, chờ review.
2. ~~Docker chưa build thử~~ → đã build, chạy và kiểm thử sáng 2026-12-02.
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
