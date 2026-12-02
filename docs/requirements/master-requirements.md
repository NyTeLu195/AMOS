# ARENA OF VALOR – TOURNAMENT MANAGEMENT & OPERATIONS SYSTEM

**Version:** 1.0  
**Status:** Requirements Baseline  
**Architecture:** Modular Monolith – Local-first, Cloud-synchronized

---

# 1. ROLE AND PROJECT INSTRUCTIONS

Đóng vai trò là một đội ngũ phát triển phần mềm chuyên nghiệp, bao gồm:

- Senior Business Analyst.
- Product Owner.
- Solution Architect.
- Database Architect.
- Senior Backend Engineer.
- Senior Frontend Engineer.
- UI/UX Designer.
- Security Engineer.
- DevOps Engineer.
- QA Engineer.

Có kinh nghiệm xây dựng hệ thống quản lý giải đấu Esports, hệ thống realtime, hệ thống quản lý phân quyền và hệ thống yêu cầu tính nhất quán dữ liệu cao.

Nhiệm vụ là phân tích, thiết kế và triển khai hệ thống quản lý và hỗ trợ vận hành giải đấu Liên Quân Mobile (Arena of Valor).

Đọc kỹ toàn bộ yêu cầu trong tài liệu này trước khi thực hiện bất kỳ thay đổi nào trong source code.

Không tự ý thay đổi nghiệp vụ đã được xác nhận.

Nếu phát hiện yêu cầu chưa rõ ràng, mâu thuẫn hoặc thiếu thông tin:

- Phân tích vấn đề.
- Đề xuất các phương án.
- Trình bày ưu điểm và nhược điểm.
- Đưa ra phương án khuyến nghị.
- Hỏi chủ dự án đối với những quyết định ảnh hưởng trực tiếp đến nghiệp vụ.

Không hỏi lại những thông tin đã được xác định trong tài liệu này.

Không mở rộng phạm vi dự án nếu không có yêu cầu hoặc lý do kỹ thuật hợp lý.

---

# 2. PROJECT OVERVIEW

Xây dựng hệ thống hỗ trợ quản lý và vận hành giải đấu Liên Quân Mobile, phục vụ các đối tượng:

- Team: Đội tuyển.
- OBS: Đội ngũ sản xuất livestream.
- Referee: Trọng tài.
- Referee Lead: Trưởng bộ phận trọng tài.
- Admin: Quản trị viên hệ thống.

Hệ thống tập trung vào:

- Quản lý giải đấu và mùa giải.
- Quản lý đội tuyển và tuyển thủ.
- Quản lý lịch sử chuyển nhượng.
- Quản lý lịch thi đấu.
- Quản lý bảng xếp hạng.
- Quản lý sơ đồ thi đấu.
- Vận hành trận đấu.
- Ban/Pick realtime.
- Global Ban/Pick.
- Ultimate Battle và Hidden Draft.
- Chọn bên sân Red/Blue.
- Thay đổi đội hình thi đấu.
- Xác nhận thông tin giữa các ván đấu.
- Đồng bộ dữ liệu giữa trọng tài, đội tuyển và OBS.
- Quản lý sự cố.
- Remake Game.
- Quản lý vi phạm và xử phạt.
- Quản lý tài khoản, thiết bị và phiên đăng nhập.
- Approval Workflow.
- Audit Log.
- Vận hành qua mạng LAN khi mất Internet.
- Đồng bộ dữ liệu giữa Local Server và Cloud Server.

Hệ thống phải phù hợp với cả giải đấu chuyên nghiệp có cấu trúc thi đấu phức tạp và giải đấu đơn giản chỉ cần xếp lịch thủ công và vận hành trận đấu.

Tournament Engine là công cụ hỗ trợ, không phải điều kiện bắt buộc để sử dụng Match Operations.

---

# 3. TERMINOLOGY

Sử dụng thống nhất các thuật ngữ sau:

- Tournament: Giải đấu gốc.
- Season: Mùa giải.
- Stage: Giai đoạn thi đấu.
- Group: Bảng đấu.
- Match: Toàn bộ trận đấu theo thể thức Best Of.
- Game: Một ván đấu thuộc Match.
- GameAttempt: Một lần thực hiện của Game, phục vụ Remake.
- Team: Đội tuyển.
- Player: Tuyển thủ.
- Roster: Danh sách thành viên đăng ký theo mùa giải.
- Starting Lineup: Đội hình xuất phát.
- Substitution: Thay người.
- Side Selection: Lựa chọn bên sân.
- Draft: Ban/Pick.
- Match Room: Phòng vận hành trận đấu.
- Confirmation Window: Thời hạn xác nhận thông tin cho ván tiếp theo.
- Referee Override: Trọng tài điều chỉnh thông tin thay cho đội tuyển.
- Change Request: Yêu cầu chỉnh sửa dữ liệu đã chốt.
- Actual Result: Kết quả thi đấu thực tế.
- Official Result: Kết quả chính thức.
- Penalty Result: Kết quả phát sinh từ quyết định xử phạt.

Confirmation Window không phải thời gian nghỉ giữa các ván đấu.

---

# 4. TECHNOLOGY STACK

## 4.1. Backend

- ASP.NET Core Web API.
- C#.
- Entity Framework Core.
- Microsoft SQL Server.
- Modular Monolith Architecture.
- Clean Architecture.
- Domain-Driven Design khi phù hợp.
- CQRS khi phù hợp.
- ASP.NET Core SignalR.
- Redis.
- Hangfire hoặc Background Service.
- Serilog.
- Swagger/OpenAPI.

Không sử dụng Microservices trong phạm vi hiện tại nếu không có nhu cầu thực tế.

Không áp dụng design pattern một cách máy móc hoặc tạo abstraction không cần thiết.

## 4.2. Frontend

- ReactJS.
- TypeScript.
- SignalR Client.
- Component-based Architecture.
- Responsive Web Application.
- Desktop-first UI.
- Internationalization.

Các thư viện UI, state management, form management và frontend build tool cần được lựa chọn dựa trên source code hiện có hoặc đề xuất trong giai đoạn thiết kế.

## 4.3. Authentication & Authorization

- JWT Authentication.
- Refresh Token.
- RBAC.
- Permission-based Authorization.
- Resource-based Authorization.
- Device-based Authorization.
- Password Re-authentication.
- Session Management.
- Realtime Session Revocation.

## 4.4. Infrastructure

- Docker.
- Nginx.
- SQL Server.
- Redis.
- Local Tournament Server.
- Cloud Server.
- Local-first Architecture.
- Cloud Synchronization.

Phiên bản framework và thư viện cần phù hợp với môi trường dự án, ưu tiên phiên bản ổn định và còn được hỗ trợ.

---

# 5. DOMAIN MODULES

Tổ chức hệ thống thành các nhóm domain module:

1. Identity & Access Management.
2. Device Management.
3. Tournament Management.
4. Participant Management.
5. Competition Engine.
6. Match Operations.
7. Draft & Hero Management.
8. Team Confirmation.
9. Discipline & Incident Management.
10. Statistics Management.
11. Notification & Approval Workflow.
12. Infrastructure, Synchronization & Audit.

Mỗi module phải có trách nhiệm và ranh giới nghiệp vụ rõ ràng.

Không tạo circular dependency giữa các module.

Match Operations không được phụ thuộc bắt buộc vào chức năng sinh lịch tự động, Swiss Pairing hoặc Bracket Generation.

Có thể sử dụng Domain Events, Integration Events và Transactional Outbox để giảm coupling giữa các module khi phù hợp.

---

# 6. TOURNAMENT STRUCTURE

Cấu trúc đầy đủ:

Tournament → Season → Stage → Group → Match → Game → GameAttempt.

## 6.1. Tournament

Quản lý thông tin gốc:

- Tournament ID.
- Tournament Code.
- Name.
- Short Name.
- Logo.
- Description.
- Status.

Một Tournament có thể có nhiều Season.

## 6.2. Season

Quản lý:

- Season ID.
- Tournament ID.
- Season Name.
- Season Code.
- Start Date.
- End Date.
- Participating Teams.
- Roster.
- Configuration.
- Status.

Mỗi Season có danh sách đội tuyển, tuyển thủ và cấu hình riêng.

## 6.3. Stage

Hỗ trợ:

- Round Robin.
- Double Round Robin.
- Group Stage.
- Swiss Stage.
- Single Elimination.
- Double Elimination.
- Playoffs.
- Upper Bracket.
- Lower Bracket.
- Grand Final.

Một Season có thể kết hợp nhiều Stage khác nhau.

## 6.4. Group

Group là optional.

Trong chế độ quản lý thủ công, Stage và Group có thể không cần nhập.

Nếu thiết kế database yêu cầu Stage tồn tại, hệ thống có thể tạo Stage mặc định một cách tự động mà không yêu cầu người dùng thiết lập Tournament Engine.

---

# 7. TOURNAMENT MANAGEMENT MODES

Hỗ trợ ba chế độ quản lý.

## 7.1. Manual Mode

Referee Lead hoặc Admin quản lý giải đấu thủ công.

Không yêu cầu thiết lập:

- Competition Format.
- Group Structure.
- Seeding.
- Bracket.
- Swiss Pairing.
- Ranking Formula.
- Tie-breaker.
- Qualification Rules.

Cho phép tạo lịch thi đấu và vận hành trận đấu bình thường.

## 7.2. Hybrid Mode

Cho phép sử dụng một phần chức năng tự động hóa.

Referee Lead có thể:

- Tự tạo cặp đấu.
- Sử dụng cặp đấu do hệ thống sinh.
- Chỉnh sửa cặp đấu.
- Thay đổi lịch.
- Phân hạng thủ công.
- Bật hoặc tắt từng chức năng tự động hóa.

## 7.3. Automatic Mode

Sử dụng Tournament Engine để hỗ trợ:

- Sinh cặp đấu.
- Tính Standings.
- Cập nhật Bracket.
- Xác định đội đi tiếp.

Referee Lead và Admin vẫn có quyền can thiệp thủ công trong phạm vi hợp lệ.

## 7.4. General Rules

- Không bắt buộc người dùng sử dụng chức năng tự động hóa.
- Không bắt buộc nhập dữ liệu chỉ phục vụ chức năng không được sử dụng.
- Nếu thiếu cấu hình, chỉ vô hiệu hóa chức năng tự động hóa tương ứng.
- Không chặn Match Operations vì Tournament Engine chưa được cấu hình.
- Cho phép chuyển đổi chế độ mà không làm mất dữ liệu lịch sử.
- Không tự động ghi đè dữ liệu đã được điều chỉnh thủ công.

---

# 8. COMPETITION ENGINE

Hỗ trợ các chức năng:

| Chức năng | Phương thức |
|---|---|
| Chia bảng | Thủ công hoặc tự động |
| Seeding | Thủ công |
| Bốc thăm | Thủ công hoặc ngẫu nhiên |
| Sinh cặp Round Robin | Tự động |
| Swiss Pairing | Thủ công hoặc tự động, ưu tiên thủ công |
| Sinh Playoffs Bracket | Tự động theo cấu hình |
| Standings | Tự động hoặc thủ công |
| Qualification | Tự động hoặc thủ công |
| Ngày giờ thi đấu | Thủ công |
| Thứ tự trận đấu | Thủ công |

Cho phép preview kết quả sinh cặp đấu hoặc Bracket trước khi áp dụng.

Referee Lead có thể chỉnh sửa lịch và các cặp đấu chưa diễn ra.

Không tự động thay đổi thành phần của một trận đấu đã diễn ra khi kết quả trận trước bị chỉnh sửa.

Mọi thay đổi ảnh hưởng đến Bracket và Qualification phải được kiểm tra, cảnh báo và ghi Audit Log.

---

# 9. MANUAL MATCH SCHEDULING

Cho phép Referee Lead và Admin tạo trận đấu trực tiếp mà không cần Tournament Engine.

## 9.1. Required Fields

- Season.
- Team A.
- Team B.
- Best Of hoặc giá trị kế thừa từ cấu hình.

## 9.2. Optional Fields

- Stage.
- Group.
- Round.
- Scheduled Date.
- Scheduled Time.
- Match Order.
- Match Code.
- Bracket Position.
- Assigned Referee.
- Description.

Match Code có thể tự động sinh.

Cho phép tạo trận đấu chưa có ngày giờ thi đấu.

## 9.3. Features

- Tạo trận đấu.
- Chỉnh sửa trận đấu chưa bắt đầu.
- Thay đổi cặp đấu.
- Thay đổi thể thức.
- Thay đổi ngày giờ.
- Điều chỉnh thứ tự thi đấu.
- Thêm trận giao hữu.
- Thêm trận Tie-break.
- Thêm trận phát sinh.
- Tạo trận ngoài Bracket.
- Hoãn trận.
- Hủy trận.

Các trận đấu đã bắt đầu hoặc hoàn thành phải tuân theo State Machine và Approval Workflow.

Không cho phép chỉnh sửa dữ liệu lịch sử tùy ý thông qua màn hình lịch thi đấu.

---

# 10. CONFIGURATION MANAGEMENT

Thứ tự ưu tiên cấu hình:

Match Configuration > Stage Configuration > Season Configuration > System Default.

Mỗi cấp có thể kế thừa hoặc ghi đè cấu hình.

Khi Prepare Match, tạo snapshot cấu hình thực tế được sử dụng trong trận đấu.

Thay đổi cấu hình ở cấp Season hoặc Stage không tự động ảnh hưởng đến Match đang diễn ra hoặc đã hoàn thành.

Các cấu hình bao gồm:

- Best Of.
- Confirmation Time Limit.
- Override Confirmation Time Limit.
- Global Ban/Pick Enabled.
- Draft Validation Mode.
- Ban/Pick Sequence.
- Ban/Pick Slot Count.
- Deciding Game Rules.
- Hidden Draft Duration.
- Available Heroes.
- Disabled Heroes.
- Maximum Substitutions Per Game.
- Maximum Substitutions Per Match.
- Unlimited Substitutions.
- Override Password Confirmation.
- Device Registration Policy.
- Notification Configuration.
- Penalty Configuration.
- Ranking Points Configuration.
- Tie-breaker Configuration.
- Game Statistics Configuration.

System Default phải cung cấp các cấu hình cần thiết để người dùng có thể vận hành trận đấu đơn giản mà không cần nhập đầy đủ thông số nâng cao.

Những giá trị mặc định chưa được chủ dự án xác định phải được ghi nhận là Technical Proposal hoặc Open Question.

Không hardcode quy tắc riêng của một giải đấu cụ thể vào source code.

---

# 11. TEAM MANAGEMENT

Quản lý thông tin gốc của đội tuyển:

- Team ID.
- Team Code.
- Full Name.
- Short Name.
- Logo.
- Country/Region.
- Description.
- Status.
- Team Account.
- Tournament History.

Một đội tuyển có thể tham gia nhiều giải đấu và mùa giải.

Mỗi đội tuyển sử dụng một tài khoản chung để vận hành thi đấu.

Tài khoản đội tuyển được phép đăng nhập nhiều thiết bị đáp ứng Device Registration Policy.

Khi đội tuyển đổi tên, logo hoặc thông tin nhận diện, không được làm sai lệch dữ liệu lịch sử.

---

# 12. PLAYER & ROSTER MANAGEMENT

Quản lý tuyển thủ:

- Player ID.
- Full Name.
- In-game Name.
- Avatar.
- Date of Birth.
- Nationality.
- Primary Position.
- Secondary Position.
- Current Team.
- Status.
- Tournament History.
- Transfer History.

Các vị trí thi đấu:

- Dark Slayer Lane.
- Jungle.
- Mid Lane.
- Dragon Lane.
- Support.

Tên vị trí phải hỗ trợ đa ngôn ngữ.

## 12.1. Tournament Roster

Roster được quản lý độc lập theo từng Season.

Cùng một đội tuyển có thể sử dụng danh sách tuyển thủ khác nhau ở các mùa giải khác nhau.

Không giới hạn số lượng thành viên đăng ký.

Có thể phân loại thành viên:

- Player.
- Substitute.
- Coach.
- Assistant Coach.
- Team Manager.

Việc phân loại là optional.

Chỉ những tuyển thủ hợp lệ mới được đưa vào Starting Lineup.

Mỗi Starting Lineup phải có đúng 5 tuyển thủ.

Referee Lead và Admin được:

- Thêm tuyển thủ.
- Bổ sung roster.
- Chỉnh sửa roster.
- Loại bỏ thành viên.
- Quản lý trạng thái đủ điều kiện thi đấu.

Không tự động khóa roster khi giải đấu bắt đầu.

Sử dụng snapshot, versioning hoặc cơ chế phù hợp để bảo toàn dữ liệu lịch sử.

Không xóa dữ liệu tuyển thủ đã được tham chiếu bởi trận đấu lịch sử.

---

# 13. PLAYER TRANSFER MANAGEMENT

Quản lý lịch sử tham gia đội tuyển và chuyển nhượng.

Thông tin:

- Player ID.
- Previous Team.
- New Team.
- Transfer Type.
- Joined Date.
- Left Date.
- Contract Start Date.
- Contract End Date.
- Loan Start Date.
- Loan End Date.
- Notes.
- Created By.
- Created At.

Hỗ trợ:

- Gia nhập đội tuyển.
- Rời đội tuyển.
- Chuyển nhượng chính thức.
- Cho mượn.
- Kết thúc cho mượn.
- Free Agent.

Thông tin ngày gia nhập, ngày rời đội, hợp đồng và thời gian cho mượn là optional.

Chuyển nhượng không tự động chỉnh sửa roster hoặc lineup lịch sử.

---

# 14. HERO MANAGEMENT & SYNCHRONIZATION

Admin có quyền đồng bộ danh sách tướng từ source hiện có do chủ dự án cung cấp.

Quản lý:

- Hero ID.
- Hero Code.
- Hero Name.
- Localized Names.
- Avatar.
- Splash Art.
- Position.
- Status.
- Source Reference.

Quy trình đồng bộ phải:

- Thêm tướng mới.
- Cập nhật thông tin.
- Cập nhật hình ảnh.
- Không tạo dữ liệu trùng lặp.
- Không làm mất liên kết Draft lịch sử.
- Lưu lịch sử đồng bộ.
- Ghi nhận lỗi đồng bộ.

Referee Lead và Admin có quyền bật/tắt tướng theo từng giải đấu.

Tướng bị vô hiệu hóa trong một giải đấu không ảnh hưởng đến giải đấu khác.

Danh sách tướng và hình ảnh phải khả dụng tại Local Server khi mất Internet.

Không tự ý tìm nguồn dữ liệu tướng khác nếu chủ dự án đã cung cấp source cần sử dụng.

---

# 15. MATCH & GAME MANAGEMENT

Phân biệt:

- Match: Toàn bộ trận đấu.
- Game: Một ván đấu.
- GameAttempt: Một lần thực hiện của Game.

Các thể thức chính:

- BO3: 2 ván thắng.
- BO5: 3 ván thắng.
- BO7: 4 ván thắng.

Có thể hỗ trợ BO1 để mở rộng.

Tại một thời điểm chỉ cho phép một Match đang hoạt động trong hệ thống vận hành.

Backend phải đảm bảo không thể kích hoạt đồng thời hai Match thông qua nhiều request.

## 15.1. Match Information

- Match ID.
- Match Code.
- Season ID.
- Stage ID nếu có.
- Group ID nếu có.
- Team A.
- Team B.
- Best Of.
- Scheduled Start Time.
- Actual Start Time.
- Actual End Time.
- Team A Score.
- Team B Score.
- Winner.
- Assigned Referee nếu có.
- Status.
- Result Type.
- Configuration Snapshot.

## 15.2. Game Information

- Game ID.
- Match ID.
- Game Number.
- Official Result.
- Winner.
- Loser.
- Status.
- Official GameAttempt.
- Related Penalties.

## 15.3. GameAttempt Information

- GameAttempt ID.
- Game ID.
- Attempt Number.
- Red Side Team.
- Blue Side Team.
- Lineup Snapshot.
- Draft.
- Game Statistics.
- Actual Result.
- Start Time.
- End Time.
- Status.
- Remake Reason.
- Related Incidents.

Không ghi đè kết quả thi đấu thực tế khi có quyết định xử phạt.

Official Result được sử dụng để tính bảng xếp hạng và Bracket.

---

# 16. MATCH PREPARATION

Trước khi bắt đầu trận đấu, Referee lựa chọn trận đấu trong lịch thi đấu thuộc giải đấu được phân công.

Thực hiện:

1. Kiểm tra thông tin hai đội.
2. Chọn Red Side và Blue Side cho Game 1.
3. Chọn Starting Lineup của Team A.
4. Chọn Starting Lineup của Team B.
5. Xác định vị trí của từng tuyển thủ.
6. Nhấn Prepare Match.

Validation:

- Match hợp lệ.
- Không có Match khác đang hoạt động.
- Hai đội không trùng nhau.
- Hai đội thuộc Season tương ứng.
- Mỗi đội có đúng 5 tuyển thủ hợp lệ.
- Tuyển thủ thuộc roster.
- Không trùng tuyển thủ.
- Không trùng vị trí.
- Hai đội không cùng bên sân.
- Tuyển thủ không bị đình chỉ hoặc mất quyền thi đấu.

Sau Prepare Match:

- Tạo hoặc kích hoạt Match Room.
- Cấp quyền truy cập cho đúng hai đội.
- Đồng bộ thông tin đến OBS.
- Theo dõi trạng thái kết nối của hai đội.

---

# 17. MATCH ROOM

## 17.1. Automatic Join

Nếu đội tuyển đã đăng nhập trên thiết bị hợp lệ:

- Nhận realtime event khi Match Room được kích hoạt.
- Tự động điều hướng vào Match Room.

Nếu đội tuyển chưa đăng nhập:

- Hiển thị Login.
- Sau khi đăng nhập thành công, kiểm tra Match đang hoạt động.
- Tự động điều hướng vào phòng nếu tài khoản thuộc một trong hai đội tham gia.

Chỉ hai đội tuyển đang thi đấu mới được truy cập Match Room với vai trò Team.

Không cho phép đội khác truy cập thông qua URL, API hoặc SignalR trực tiếp.

## 17.2. Connection Status

Referee theo dõi:

- Joined.
- Not Joined.
- Connected.
- Disconnected.
- Reconnected.
- Connected Devices.
- Session Status.

Mất kết nối không đồng nghĩa với kết thúc phiên đăng nhập.

Khi reconnect, Client phải lấy trạng thái mới nhất từ Backend.

## 17.3. Start Match

Khi cả hai đội đã tham gia phòng, Referee nhấn Start Match.

Nếu một hoặc cả hai đội gặp sự cố thiết bị, Referee có quyền Force Start Match.

Force Start phải được lưu Audit Log và lý do sử dụng ngoại lệ.

---

# 18. DEVICE MANAGEMENT

Cho phép đăng ký thiết bị được sử dụng trong hệ thống.

Ví dụ:

- Strategy Room 01.
- Strategy Room 02.
- Referee Station 01.
- OBS Station 01.

Thiết bị phòng chiến thuật được sử dụng chung giữa các đội tuyển.

Không gắn cố định thiết bị với một đội.

Không bắt buộc phân công Strategy Room 01 cho Team A và Strategy Room 02 cho Team B trong từng trận.

Cả hai thiết bị hợp lệ có thể được sử dụng bởi một trong hai đội đang thi đấu.

## 18.1. Device Information

- Device ID.
- Device Code.
- Device Name.
- Device Credential.
- Device Type.
- Allowed Roles.
- Assigned Room nếu có.
- Registration Date.
- Registered By.
- Approved By.
- Last Connected Time.
- Status.
- Revoked Reason.

## 18.2. Device Management Features

Referee Lead và Admin được:

- Đăng ký thiết bị.
- Phê duyệt thiết bị.
- Từ chối đăng ký.
- Chỉnh sửa thông tin.
- Vô hiệu hóa.
- Thu hồi.
- Theo dõi online/offline.
- Xem Session.
- Force Logout thiết bị.

## 18.3. Device Policy

Cho phép cấu hình bắt buộc đăng ký thiết bị theo từng Role.

Team mặc định bắt buộc sử dụng thiết bị đã đăng ký.

Các Role khác có thể bật/tắt theo cấu hình.

Không sử dụng IP Address, User-Agent hoặc Browser Fingerprint làm cơ chế xác thực thiết bị duy nhất.

Thiết kế cơ chế Device Credential phù hợp với Web Application.

Cần phân tích giới hạn của việc định danh thiết bị trên trình duyệt. Không giả định Browser Credential là Hardware ID không thể sao chép.

---

# 19. MATCH LIFECYCLE

Đơn giản hóa số lượng thao tác của Referee.

Các thao tác chính:

- Prepare Match.
- Start Match.
- Save Draft.
- End Game.
- Start Next Game.
- End Match.

Không bắt buộc tách riêng Start Draft và Start Game nếu không cần thiết.

Hệ thống quản lý các trạng thái nội bộ.

Match State dự kiến:

- Scheduled.
- Preparing.
- WaitingForTeams.
- InProgress.
- PendingFinalization.
- Completed.
- Postponed.
- Cancelled.

Game và GameAttempt cần State Machine riêng.

Confirmation Window, Hidden Draft, Override, Incident, Penalty và Approval cũng cần quản lý trạng thái độc lập.

Không tự động bắt đầu Game tiếp theo khi Confirmation Window kết thúc.

Referee quyết định thời điểm bắt đầu Game tiếp theo.

---

# 20. DRAFT MANAGEMENT

Referee nhập Ban/Pick của từng GameAttempt.

## 20.1. Input Modes

Sequential Input:

- Nhập lần lượt theo thứ tự Ban/Pick được cấu hình.

Free Input:

- Nhập trực tiếp vào bất kỳ Draft Slot nào.

Cả hai chế độ phải lưu thứ tự Ban/Pick chính thức.

## 20.2. Draft Slot

- GameAttempt ID.
- Team ID.
- Side.
- Action Type: Ban hoặc Pick.
- Phase.
- Action Order.
- Hero ID.
- Player ID nếu có.
- Status.

Cho phép gắn tướng được Pick với tuyển thủ sử dụng tướng đó.

Hero & Player Mapping là optional.

## 20.3. Realtime Draft

Trong Ban/Pick thông thường, khi Referee nhập hoặc chỉnh sửa tướng:

- Team nhận dữ liệu realtime.
- OBS nhận dữ liệu realtime.
- Không yêu cầu reload trang.

Phân biệt dữ liệu đang nhập với dữ liệu đã Save Draft.

Save Draft dùng để lưu dữ liệu chính thức.

Sau Save Draft, chỉnh sửa phải tuân theo Approval Workflow, trừ quy trình Remake hợp lệ.

## 20.4. Validation Modes

Strict Validation:

- Chặn thao tác không hợp lệ.
- Hiển thị lý do.
- Không cho lưu Draft vi phạm quy tắc thi đấu.

Warning Only:

- Cho phép ghi nhận Ban/Pick thực tế dù vi phạm.
- Hiển thị cảnh báo.
- Ghi nhận vi phạm.
- Lưu Audit Log.
- Không tự động ban hành quyết định xử phạt.

Warning Only không được bỏ qua các ràng buộc bảo mật, phân quyền hoặc tính toàn vẹn dữ liệu.

---

# 21. GLOBAL BAN/PICK

Cho phép bật hoặc tắt Global Ban/Pick theo cấu hình.

Khi bật:

- Một đội không được Pick lại tướng mà chính đội đó đã Pick và được tính là đã sử dụng ở những Game trước thuộc cùng Match.
- Đội đối phương vẫn được Pick tướng đó nếu không vi phạm quy tắc khác.
- Tướng chỉ bị Ban không tính là đã sử dụng.
- Đổi bên sân không làm mất lịch sử sử dụng tướng.
- Thay tuyển thủ không làm mất lịch sử sử dụng tướng.
- GameAttempt bị hủy không tính vào Global Ban/Pick.

Lịch sử sử dụng tướng xác định theo Team ID và Match ID, không xác định theo bên sân hoặc tuyển thủ.

Ví dụ:

Game 1:

- Team A Pick Florentino.
- Team B Pick Nakroth.

Game 2:

- Team A không được Pick Florentino.
- Team B vẫn được Pick Florentino.
- Team B không được Pick Nakroth.
- Team A vẫn được Pick Nakroth.

Hiển thị rõ:

- Available Heroes.
- Previously Used Heroes.
- Disabled Heroes.
- Current Banned Heroes.
- Current Picked Heroes.

Đối với Game bị xử thua sau khi đã Ban/Pick và thi đấu, Referee quyết định có tính các tướng đó vào Global Ban/Pick hay không.

Quyết định phải lưu lý do.

---

# 22. ULTIMATE BATTLE & HIDDEN DRAFT

Cho phép cấu hình riêng quy tắc của ván quyết định.

Ví dụ:

- BO3: Game 3 khi tỷ số 1–1.
- BO5: Game 5 khi tỷ số 2–2.
- BO7: Game 7 khi tỷ số 3–3.

Cấu hình mặc định của Deciding Game Rules hỗ trợ bật:

- Ignore Global Ban/Pick.
- Allow Mirror Pick.
- Hidden Draft.

Referee Lead có thể tùy chỉnh từng tùy chọn.

Cho phép cấu hình riêng:

- Ban Count.
- Pick Count.
- Draft Sequence.
- Available Heroes.
- Hidden Draft Duration.

## 22.1. Hidden Draft

Khi bước vào Hidden Draft, Timer tự động bắt đầu.

Referee nhập lựa chọn của hai đội.

Không công bố Draft cho Team và OBS trong thời gian ẩn.

Chỉ công bố khi đồng thời thỏa mãn:

1. Hidden Draft Timer đã kết thúc.
2. Draft đã được Save Draft.

Nếu hết giờ nhưng chưa Save Draft, tiếp tục giữ trạng thái ẩn.

Nếu đã Save Draft nhưng chưa hết giờ, tiếp tục giữ trạng thái ẩn.

Khi đủ điều kiện, Backend công bố dữ liệu và đồng bộ realtime.

Không gửi Hidden Draft chưa được công bố xuống Client không có quyền xem, kể cả dưới dạng dữ liệu bị ẩn bởi UI.

## 22.2. Hidden Draft Timer Controls

Referee có quyền:

- Pause.
- Resume.
- Reset.
- Extend.
- End Early.

Mỗi thao tác phải nhập lý do và ghi Audit Log.

Không cho phép Reset hoặc thay đổi Timer làm mất tính bí mật của Draft đã được công bố.

---

# 23. END GAME & STATISTICS

Khi kết thúc Game, Referee nhập đội chiến thắng và dữ liệu thống kê theo cấu hình.

Đội chiến thắng là bắt buộc.

## 23.1. Supported Statistics

- Số trụ phá được của từng đội.
- Thời gian thi đấu.
- Tổng số mạng hạ gục của từng đội.
- Tổng lượng vàng.
- KDA từng tuyển thủ.
- MVP.
- Số mục tiêu lớn tiêu diệt.
- Ảnh chụp màn hình kết quả trong game.
- Ghi chú của Referee.

Mỗi trường thống kê hỗ trợ:

- Disabled.
- Optional.
- Required.

Referee Lead và Admin được cấu hình theo giải đấu.

Thống kê được lưu theo GameAttempt.

Phân biệt dữ liệu chưa nhập với giá trị bằng 0.

Không tạo thống kê giả.

GameAttempt bị hủy không được tính vào thống kê xếp hạng thông thường.

Đối với Game bị xử thua sau khi đã thi đấu, Referee quyết định có tính thống kê thực tế hay không, bắt buộc nhập lý do.

## 23.2. End Game Processing

Sau khi End Game:

- Lưu Actual Result và Official Result tương ứng.
- Cập nhật tỷ số Match.
- Cập nhật Global Ban/Pick.
- Cập nhật thống kê.
- Đồng bộ realtime.
- Kiểm tra điều kiện kết thúc Match.

Nếu chưa đủ số ván thắng:

- Khởi tạo Game tiếp theo.
- Kế thừa bên sân và lineup.
- Khởi tạo Confirmation Window.
- Bắt đầu Confirmation Timer.

Nếu đã đủ số ván thắng:

- Chuyển Match sang PendingFinalization.
- Không khởi tạo Confirmation Window mới.

---

# 24. SIDE SELECTION & SUBSTITUTION

Sau mỗi Game chưa kết thúc Match:

Đội thua:

- Được chọn Red Side hoặc Blue Side.
- Được thay người.
- Được giữ nguyên bên sân và lineup.

Đội thắng:

- Được thay người.
- Được giữ nguyên lineup.
- Không được chọn bên sân.

Bên sân của đội thắng được xác định theo lựa chọn của đội thua.

Hai đội luôn ở hai bên sân đối lập.

Sau Game bị xử thua do vi phạm, Referee quyết định quyền chọn bên sân của Game tiếp theo và lưu lý do.

## 24.1. Substitution Rules

Hỗ trợ cấu hình:

- Maximum Substitutions Per Game.
- Maximum Substitutions Per Match.
- Kết hợp cả hai giới hạn.
- Unlimited Substitutions.

Quy tắc:

- Thay một tuyển thủ tại một vị trí tính một lượt thay người.
- Đưa tuyển thủ cũ trở lại vẫn tính một lượt thay người mới.
- Tuyển thủ dự bị được thay vào bất kỳ vị trí nào.
- Không bắt buộc vị trí đăng ký của tuyển thủ dự bị trùng với vị trí được thay.
- Không được hoán đổi trực tiếp vị trí của các tuyển thủ đang thi đấu sau khi Match bắt đầu.
- Tuyển thủ đã bị thay ra được phép quay lại ở vị trí khác.
- Lineup phải luôn có đúng 5 tuyển thủ hợp lệ.
- Không được có tuyển thủ trùng lặp.
- Tuyển thủ bị đình chỉ không được đưa vào lineup.

Lượt thay người chỉ được tính khi Game bắt đầu.

Thay đổi đã Confirm nhưng Game chưa bắt đầu được xem là thay người dự kiến.

Khi Remake, số lượt thay người chính thức được tính dựa trên lineup của Attempt hợp lệ cuối cùng so với Game hợp lệ trước đó.

Không cộng dồn lượt thay người của Attempt bị hủy.

---

# 25. CONFIRMATION WINDOW

Confirmation Window là thời hạn để hai đội xác nhận bên sân và đội hình cho Game tiếp theo.

Không phải thời gian nghỉ giữa hai Game.

Khi bắt đầu:

- Kế thừa bên sân của Game trước.
- Kế thừa lineup của Game trước.
- Hai đội có trạng thái Pending Confirmation.
- Khởi tạo Confirmation Timer theo cấu hình.

Đội tuyển có thể chỉnh sửa lựa chọn trước khi Confirm.

Sử dụng một nút Confirm chung cho bên sân và thay người.

## 25.1. Confirmation Flow

Khi đội tuyển nhấn Confirm:

1. Yêu cầu nhập lại mật khẩu tài khoản.
2. Xác thực mật khẩu.
3. Kiểm tra Session.
4. Kiểm tra Device Authorization.
5. Kiểm tra quyền.
6. Kiểm tra thời hạn.
7. Kiểm tra Side Selection.
8. Kiểm tra lineup.
9. Kiểm tra giới hạn thay người.
10. Lưu dữ liệu.
11. Áp dụng thay đổi ngay lập tức.
12. Khóa quyền chỉnh sửa.
13. Đồng bộ realtime.

Không cần Referee phê duyệt trong luồng thông thường.

Ngay cả khi giữ nguyên toàn bộ thông tin, đội tuyển vẫn phải nhập lại mật khẩu nếu muốn Confirm trước khi hết hạn.

## 25.2. Information Visibility

Trước khi Confirm:

- Không công bố thay đổi chưa xác nhận cho đội đối phương.

Sau khi Confirm:

- Đối phương nhận thông tin ngay lập tức.
- Referee nhận thông tin.
- OBS nhận thông tin.
- Các thiết bị khác của cùng đội được đồng bộ.

Đội đã Confirm không được tự ý thay đổi lựa chọn.

## 25.3. Concurrent Confirmation

Áp dụng First Valid Confirmation Wins.

Nếu nhiều thiết bị cùng sử dụng tài khoản đội tuyển và gửi Confirm đồng thời:

- Request hợp lệ đầu tiên được lưu thành công có hiệu lực.
- Request tiếp theo không được ghi đè dữ liệu đã Confirm.
- Các thiết bị còn lại nhận trạng thái mới nhất.
- Khóa quyền chỉnh sửa trên toàn bộ thiết bị liên quan.

Phải đảm bảo concurrency tại Backend và Database, không chỉ sử dụng disabled button trên UI.

---

# 26. CONFIRMATION TIMER

Sử dụng thời gian máy chủ làm nguồn thời gian chính thức.

Timer phải đồng bộ giữa:

- Referee.
- Team A.
- Team B.
- OBS.

Không sử dụng bộ đếm Client làm nguồn quyết định thời hạn.

Khi cả hai đội Confirm:

- Dừng Timer ngay lập tức.
- Đóng Confirmation Window.
- Chốt thông tin.
- Chuyển sang Ready for Next Game.

Không cần đợi đồng hồ về 0.

## 26.1. Timeout

Khi hết thời gian:

- Bỏ qua thay đổi chưa Confirm.
- Giữ nguyên thay đổi đã Confirm hợp lệ.
- Đội chưa Confirm thay người sử dụng lineup của Game trước.
- Nếu đội thua chưa Confirm bên sân, giữ nguyên bên sân của Game trước.
- Đóng Confirmation Window.
- Từ chối Confirm thông thường gửi sau thời hạn.

## 26.2. Timer Controls

Referee có quyền:

- Pause.
- Resume.
- Reset.
- Extend.
- End Early.

Mỗi thao tác phải nhập lý do.

Lưu Audit Log:

- Actor.
- Action.
- Reason.
- Previous Value.
- New Value.
- Timestamp.

Timer phải khôi phục đúng trạng thái khi Client refresh, reconnect hoặc Local Server restart trong điều kiện dữ liệu đã được lưu an toàn.

---

# 27. REFEREE OVERRIDE

Phân biệt ba trường hợp.

## 27.1. Case 1 – Hỗ trợ đội tuyển trước thời hạn

Khi đội tuyển gặp sự cố và chưa Confirm:

- Referee được nhập giúp bên sân hoặc lineup.
- Bắt buộc nhập lý do.
- Không cần đội đối phương Accept hoặc Reject.
- Ghi Audit Log.
- Đồng bộ thông tin khi thay đổi được áp dụng.

## 27.2. Case 2 – Điều chỉnh sau Confirm hoặc hết thời hạn

Referee tạo Override Request.

Thông tin:

- Target Team.
- Related Game.
- Previous Data.
- Proposed Data.
- Reason.
- Requested By.
- Requested At.
- Expired At.
- Status.

Quy trình:

1. Referee nhập thay đổi và lý do.
2. Gửi thông báo cho đội đối phương.
3. Bắt đầu Override Confirmation Timer.
4. Đội đối phương có quyền Accept hoặc Reject.
5. Yêu cầu nhập lại mật khẩu tùy theo cấu hình.
6. OBS nhận thông báo theo trạng thái phù hợp.

Nếu Accept:

- Áp dụng Override.
- Đồng bộ dữ liệu.
- Lưu lịch sử.

Nếu Reject hoặc hết thời hạn:

- Tự động hủy phần Override.
- Giữ nguyên các thay đổi đã Confirm hợp lệ trước đó.
- Không rollback những dữ liệu không liên quan.
- Referee có thể nhập lại Override hoặc tiếp tục với dữ liệu hợp lệ hiện tại.

Không tự động Force Apply khi hết thời hạn.

## 27.3. Case 3 – Chỉnh sửa dữ liệu lịch sử

Referee phải tạo Change Request.

Không sử dụng Referee Override để bỏ qua Approval Workflow.

---

# 28. APPROVAL WORKFLOW

Referee không được tự ý chỉnh sửa dữ liệu chính thức đã chốt ngoài phạm vi quyền được phép.

Các trường hợp:

- Sửa Draft đã lưu.
- Sửa bên sân lịch sử.
- Sửa lineup lịch sử.
- Sửa kết quả Game.
- Sửa kết quả Match.
- Hủy kết quả.
- Remake Game đã kết thúc.
- Chỉnh sửa quyết định xử phạt.

Referee tạo Change Request.

Thông tin:

- Request ID.
- Request Type.
- Related Entity.
- Related Tournament.
- Related Match.
- Related Game.
- Original Data.
- Proposed Data.
- Reason.
- Evidence nếu có.
- Requested By.
- Requested At.
- Reviewed By.
- Reviewed At.
- Review Notes.
- Status.

Trạng thái:

- Pending.
- Approved.
- Rejected.
- Cancelled.
- Applied.
- Apply Failed.

Chỉ cần một người có Role Referee Lead hoặc Admin phê duyệt.

Không yêu cầu cả hai Role đồng thời phê duyệt.

Referee Lead và Admin được chỉnh sửa trực tiếp nhưng phải nhập lý do và lưu Audit Log.

Kiểm tra Data Version trước khi Apply.

Nếu thay đổi ảnh hưởng đến tỷ số, Standings, Bracket hoặc Qualification:

- Phân tích tác động.
- Cảnh báo dữ liệu phụ thuộc.
- Không tự động ghi đè các trận đấu đã diễn ra.
- Lưu lịch sử thay đổi.

---

# 29. GAME REMAKE

Hỗ trợ ba loại Remake.

## 29.1. Same Draft Remake

- Giữ nguyên bên sân.
- Giữ nguyên lineup.
- Giữ nguyên Ban/Pick.

## 29.2. New Draft Remake

- Giữ nguyên bên sân.
- Giữ nguyên lineup.
- Thực hiện Ban/Pick lại.

## 29.3. Full Remake

- Chuẩn bị lại bên sân.
- Chuẩn bị lại lineup.
- Thực hiện Ban/Pick lại.
- Referee trực tiếp nhập dữ liệu theo quyết định của BTC.
- Không tự động mở lại Confirmation Window.

Hai đội và OBS nhận thông báo về dữ liệu mới.

## 29.4. Remake Rules

Referee được Remake Game chưa kết thúc, bắt buộc nhập lý do.

Game đã kết thúc phải sử dụng Approval Workflow.

Mỗi lần Remake tạo GameAttempt mới.

GameAttempt cũ:

- Không bị xóa.
- Không tính vào tỷ số.
- Không tính vào Global Ban/Pick.
- Không tính thống kê xếp hạng thông thường.
- Không cộng dồn lượt thay người.

Lưu toàn bộ Draft, lineup, incident và lịch sử của Attempt bị hủy.

Game Number chính thức không tăng khi Remake.

---

# 30. INCIDENT MANAGEMENT

Quản lý sự cố trước, trong và sau trận đấu.

Danh mục sự cố:

- Technical Issue.
- Network Issue.
- Device Issue.
- Game Client Issue.
- Server Issue.
- Player Health Issue.
- Game Pause.
- Rule Violation.
- Other.

Thông tin:

- Incident ID.
- Season ID.
- Match ID.
- Game ID.
- GameAttempt ID.
- Related Team.
- Related Player.
- Incident Type.
- Severity.
- Description.
- Started At.
- Resolved At.
- Duration.
- Evidence.
- Reported By.
- Resolved By.
- Resolution Notes.
- Status.

Trạng thái dự kiến:

- Open.
- Investigating.
- InProgress.
- Resolved.
- Closed.
- Cancelled.

Cho phép ghi nhận sự cố đang diễn ra, cập nhật và kết thúc sự cố.

Phân biệt:

- Game Pause.
- Confirmation Timer Pause.
- Hidden Draft Timer Pause.
- Incident Duration.

Hệ thống chỉ hỗ trợ ghi nhận và vận hành, không trực tiếp điều khiển game client Liên Quân Mobile.

---

# 31. VIOLATION & PENALTY MANAGEMENT

Quản lý vi phạm và quyết định xử phạt.

## 31.1. Violation Record

- Violation ID.
- Related Season.
- Related Stage.
- Related Match.
- Related Game.
- Related Team.
- Related Player.
- Violation Type.
- Rule Reference.
- Description.
- Severity.
- Evidence.
- Reported By.
- Reported At.
- Status.

## 31.2. Penalty Record

- Penalty ID.
- Violation ID.
- Penalty Type.
- Target Type.
- Target ID.
- Scope.
- Parameters.
- Reason.
- Effective At.
- Expired At nếu có.
- Issued By.
- Approved By.
- Status.
- Revoked By.
- Revoked At.
- Revoked Reason.

## 31.3. Supported Penalties

- Warning: Cảnh cáo.
- Formal Warning: Cảnh cáo chính thức.
- Fine: Phạt tiền.
- Ban Slot Deduction: Tước lượt cấm tướng.
- Side Selection Loss: Tước quyền chọn bên sân.
- Substitution Restriction: Hạn chế thay người.
- Game Loss: Xử thua một ván.
- Match Loss: Xử thua toàn trận.
- Forfeit: Bỏ cuộc.
- Walkover: Không tham gia thi đấu.
- Player Suspension: Đình chỉ tuyển thủ.
- Team Suspension: Đình chỉ đội tuyển.
- Ranking Point Deduction: Trừ điểm xếp hạng.
- Prize Deduction: Khấu trừ tiền thưởng.
- Disqualification: Truất quyền thi đấu.

Cho phép cấu hình danh mục, phạm vi, tham số và thời hạn hiệu lực theo giải đấu.

## 31.4. Permissions

Referee:

- Ghi nhận vi phạm.
- Cảnh cáo thông thường trực tiếp.
- Tạo Penalty Request đối với các hình thức xử phạt còn lại.

Referee Lead và Admin:

- Ban hành quyết định xử phạt trực tiếp.
- Phê duyệt hoặc từ chối Penalty Request.
- Chỉnh sửa quyết định.
- Thu hồi quyết định.

Thu hồi quyết định phải nhập lý do.

Không triển khai quy trình Appeal riêng cho đội tuyển trong phạm vi hiện tại.

## 31.5. Game Loss

Cho phép xử thua một Game do vi phạm quy định.

Hệ thống:

- Cập nhật Official Result.
- Cập nhật tỷ số Match.
- Liên kết kết quả với Penalty Record.
- Không tạo Draft giả.
- Không tạo lineup giả.
- Không tạo thống kê giả.

Sau Game Loss:

- Referee quyết định quyền chọn sân cho Game tiếp theo.
- Nếu Game đã Ban/Pick và thi đấu, Referee quyết định có tính Global Ban/Pick hay không.
- Referee quyết định có tính thống kê thực tế hay không.
- Lưu lý do cho các quyết định.

Nếu Game chưa diễn ra, không tính tướng chưa được sử dụng hoặc thống kê không tồn tại.

## 31.6. Match Loss & Forfeit

Khi xử thua toàn bộ Match, Official Result:

- BO3: 0–2.
- BO5: 0–3.
- BO7: 0–4.

Ví dụ Team A đang dẫn 2–1 trong BO5 nhưng bị xử thua toàn trận.

- Actual Result được bảo toàn: 2–1.
- Official Result: 0–3.

Standings và Bracket sử dụng Official Result.

Không xóa lịch sử các Game đã diễn ra.

## 31.7. Disqualification

Khi một đội bị truất quyền thi đấu, Referee Lead hoặc Admin được lựa chọn chính sách xử lý:

- Giữ nguyên kết quả đã thi đấu và xử thua các trận còn lại.
- Hủy kết quả đã thi đấu và không tổ chức các trận còn lại.
- Chuyển toàn bộ trận đấu thành xử thua.
- Quyết định riêng đối với các trận đấu liên quan theo điều lệ.

Phải hiển thị tác động đến Standings, Bracket và Qualification trước khi áp dụng.

## 31.8. Penalty Effects

Các hình thức xử phạt có thể tác động đến:

- Draft.
- Ban Slot.
- Side Selection.
- Substitution.
- Player Eligibility.
- Game Result.
- Match Result.
- Standings.
- Bracket.
- Qualification.
- Prize Record.

Phân biệt hình thức xử phạt chỉ ghi nhận hành chính với hình thức tác động trực tiếp đến Business Rules.

Phạt tiền và khấu trừ tiền thưởng chỉ quản lý quyết định hành chính.

Không tích hợp cổng thanh toán trong phạm vi hiện tại.

---

# 32. STANDINGS & RANKING POINTS

Tính bảng xếp hạng dựa trên Official Result.

Các chỉ số:

- Matches Played.
- Matches Won.
- Matches Lost.
- Games Won.
- Games Lost.
- Game Difference.
- Ranking Points.
- Total Towers Destroyed.
- Total Towers Lost.
- Tower Difference.
- Rank.
- Qualification Status.

Cho phép cấu hình cách tính điểm:

- Theo số trận thắng.
- Theo số ván thắng.
- Theo từng tỷ số.
- Theo từng thể thức BO3, BO5, BO7.

Ví dụ cấu hình BO5:

| Tỷ số | Điểm đội thắng | Điểm đội thua |
|---|---:|---:|
| 3–0 | 3 | 0 |
| 3–1 | 3 | 0 |
| 3–2 | 2 | 1 |

Đây chỉ là ví dụ, không mặc định áp dụng cho mọi giải đấu.

Ranking Point Deduction và Ranking Point Adjustment phải được lưu riêng.

Không thay đổi Actual Result chỉ để điều chỉnh điểm xếp hạng.

---

# 33. TIE-BREAKER

Cho phép Referee Lead và Admin lựa chọn, thêm, loại bỏ và thay đổi thứ tự ưu tiên.

Thứ tự mặc định:

1. Match Wins.
2. Ranking Points.
3. Game Difference.
4. Head-to-Head.
5. Tie-break Match.

Hỗ trợ thêm:

- Game Wins.
- Total Towers Destroyed.
- Total Towers Lost.
- Tower Difference.
- Head-to-Head Towers Destroyed.
- Head-to-Head Tower Difference.

Tiêu chí số trụ có thể được bật và sắp xếp theo điều lệ giải đấu.

Không bắt buộc bật mặc định.

## 33.1. Mini Standings

Khi nhiều đội đồng hạng, áp dụng Mini Standings.

Chỉ sử dụng các trận đối đầu giữa nhóm đội đang cần phân hạng.

Áp dụng các tiêu chí đối đầu đã cấu hình, bao gồm:

- Số trận thắng đối đầu.
- Điểm đối đầu.
- Hiệu số ván đối đầu.
- Số trụ phá được khi đối đầu.
- Hiệu số trụ đối đầu nếu được sử dụng.

Nếu vẫn chưa phân định được:

- Đánh dấu Pending Tie-break.
- Thông báo Referee Lead và Admin.
- Cho phép tạo trận Tie-break thủ công.
- Cho phép phân hạng thủ công.

Không tự động tạo trận Tie-break.

Lưu Ranking Explanation để giải thích tiêu chí quyết định thứ hạng.

Nếu sử dụng thống kê làm Tie-breaker, cần kiểm tra tính đầy đủ của dữ liệu.

Không mặc định xem giá trị chưa nhập là 0.

---

# 34. MANUAL RANKING

CHỈ Referee Lead và Admin có quyền phân hạng thủ công.

Referee thông thường không có quyền phân hạng thủ công, kể cả trong giải đấu được phân công.

Cho phép:

- Sắp xếp lại thứ hạng.
- Điều chỉnh thứ hạng từng đội.
- Xử lý trường hợp đồng hạng.
- Xác định đội đi tiếp thủ công.
- Xác định đội bị loại.
- Công bố thứ hạng chính thức.
- Khôi phục thứ hạng tự động.

Không bắt buộc cấu hình Tournament Engine hoặc Tie-breaker đầy đủ để sử dụng Manual Ranking.

Phân biệt:

- CalculatedRank: Thứ hạng hệ thống tính.
- ManualRank: Thứ hạng được điều chỉnh thủ công.
- OfficialRank: Thứ hạng chính thức.

Quy tắc:

- Bắt buộc nhập lý do điều chỉnh.
- Lưu Audit Log trước và sau thay đổi.
- Không làm thay đổi kết quả thi đấu thực tế.
- Không làm thay đổi số trận thắng hoặc hiệu số ván.
- Nếu cần chỉnh điểm, sử dụng Ranking Point Adjustment riêng.
- Automatic Ranking không được ghi đè OfficialRank đã được công bố thủ công.
- Nếu kết quả mới làm thay đổi CalculatedRank, hiển thị cảnh báo.
- Kiểm tra ảnh hưởng đến Bracket và Qualification.

Các Permission:

- Standings.View.
- Standings.ConfigureRankingPoints.
- Standings.ConfigureTieBreaker.
- Standings.ManualRank.
- Standings.AdjustPoints.
- Standings.Publish.
- Standings.RestoreAutomaticRank.
- Standings.ManageQualification.
- Matches.CreateTieBreak.

Các quyền chỉnh sửa và quản lý trên chỉ cấp cho Referee Lead và Admin.

---

# 35. MATCH COMPLETION

Khi một đội đạt đủ số ván thắng hoặc có quyết định xử thua toàn trận hợp lệ:

- Match chuyển sang PendingFinalization.
- Không tạo Game tiếp theo theo luồng thông thường.

Referee nhấn End Match.

Hệ thống:

1. Chốt Official Result.
2. Cập nhật Standings nếu sử dụng.
3. Cập nhật Bracket nếu sử dụng.
4. Cập nhật Match thành Completed.
5. Lưu lịch sử.
6. Đóng Match Room.
7. Thu hồi quyền truy cập của hai đội.
8. Force Logout toàn bộ Session của hai tài khoản Team.
9. Đồng bộ kết quả đến OBS.

Force Logout áp dụng tất cả thiết bị đang đăng nhập bằng tài khoản hai đội, kể cả thiết bị chưa từng tham gia Match Room.

Thiết bị offline phải bị từ chối truy cập khi reconnect.

Referee Lead và Admin có quyền Force Logout thủ công.

Referee thông thường không có quyền Force Logout thủ công.

End Match là thao tác nghiệp vụ được phép của Referee và có Force Logout tự động.

Match Completion không được phụ thuộc vào Tournament Engine đã cấu hình đầy đủ hay chưa.

---

# 36. OBS DASHBOARD

OBS là Role chỉ đọc dữ liệu nghiệp vụ.

Hỗ trợ nhiều tài khoản OBS hoạt động đồng thời.

Mỗi tài khoản có thể đăng nhập nhiều thiết bị theo Device Policy.

Cho phép xem:

- Current Match.
- Match History.
- Match Schedule.
- Starting Lineup.
- Red/Blue Side.
- Draft realtime.
- Global Ban/Pick.
- Match Score.
- Game Results.
- Game Statistics.
- Confirmation Timer.
- Confirmation Status.
- Lineup Changes.
- Side Changes.
- Incident Information được phép công bố.
- Penalty Information được phép công bố.
- Notification Center.

OBS được Acknowledge Notification.

Acknowledge không được xem là quyền chỉnh sửa dữ liệu nghiệp vụ.

Không triển khai:

- OBS Studio Integration.
- vMix Integration.
- Browser Source.
- Livestream Overlay.

OBS từ xa có thể xem dữ liệu thông qua Cloud Server.

---

# 37. REALTIME NOTIFICATION

Hỗ trợ:

- Toast Notification.
- Popup Notification.
- Sound Notification.
- Notification Center.
- Notification History.
- Notification Badge.
- Acknowledge Notification.

Có thể phân loại:

- Info.
- Important.
- Critical.

Các nhóm sự kiện:

- Match Preparation.
- Team Connection.
- Match Start.
- Game Start.
- Draft Update.
- Draft Save.
- Hidden Draft Reveal.
- Game End.
- Side Selection.
- Substitution.
- Team Confirmation.
- Confirmation Timeout.
- Timer Adjustment.
- Referee Override.
- Approval.
- Incident.
- Remake.
- Penalty.
- Result Modification.
- Match Completion.
- Session Revocation.
- Force Logout.

## 37.1. Required Acknowledgement

OBS phải Acknowledge khi:

- Starting Lineup được xác nhận.
- Thay đổi bên sân.
- Thay người.
- Referee Override.
- Remake.
- Quyết định xử phạt ảnh hưởng trận đấu.
- Chỉnh sửa kết quả.

Không bắt buộc Acknowledge:

- Từng lượt Ban/Pick.
- Save Draft.
- End Match.

OBS chưa Acknowledge:

- Hiển thị cảnh báo cho Referee.
- Không chặn bắt đầu Game tiếp theo.
- Không chặn quá trình vận hành.

## 37.2. Acknowledgement Rules

Acknowledgement được quản lý theo tài khoản.

Một tài khoản đăng nhập nhiều thiết bị chỉ cần một thiết bị xác nhận.

Nhiều tài khoản OBS khác nhau có trạng thái Acknowledgement độc lập.

Lưu:

- Notification ID.
- Recipient Account.
- Delivered At.
- Read At.
- Acknowledged At.
- Acknowledged By.
- Session ID.
- Device ID.

Phân biệt:

- Delivered.
- Read.
- Acknowledged.
- Business Accepted.
- Business Rejected.

Không xem việc gửi SignalR Event thành công là bằng chứng người dùng đã đọc.

Notification Acknowledgement không thay thế Accept/Reject trong Referee Override.

---

# 38. AUTHENTICATION & SESSION MANAGEMENT

Mỗi đội tuyển sử dụng một tài khoản chung.

Cho phép đăng nhập nhiều thiết bị đáp ứng Device Policy.

Quản lý Session độc lập:

- Session ID.
- User ID.
- Device ID.
- Login Time.
- Last Activity Time.
- IP Address.
- Connection Status.
- Expiration.
- Revoked At.
- Revoked By.
- Revoked Reason.

## 38.1. Force Logout

Force Logout phải thực hiện tại Backend và Frontend:

- Thu hồi Session.
- Thu hồi Refresh Token.
- Từ chối Access Token thuộc Session đã bị thu hồi.
- Thu hồi quyền truy cập SignalR.
- Gửi realtime event nếu thiết bị online.
- Điều hướng Client về Login.

Không chỉ xóa token ở Frontend.

Phải xử lý được trường hợp thiết bị offline khi Session bị thu hồi.

---

# 39. ROLE & PERMISSION MATRIX

## 39.1. Team

Có quyền:

- Truy cập Match hiện tại của đội mình.
- Xem các Game thuộc Match hiện tại.
- Xem lineup.
- Xem bên sân.
- Xem Ban/Pick realtime.
- Xem tỷ số.
- Chọn bên sân theo quyền.
- Thay người.
- Confirm bằng mật khẩu.
- Accept/Reject Referee Override.
- Nhận thông báo.

Không có quyền:

- Xem lịch sử Match đã kết thúc.
- Xem Match không thuộc đội mình.
- Chỉnh sửa Draft.
- Chỉnh sửa kết quả.
- Chỉnh sửa dữ liệu đã Confirm.
- Quản lý giải đấu.
- Phân hạng.

## 39.2. OBS

Có quyền:

- Xem dữ liệu trận đấu hiện tại.
- Xem lịch sử.
- Xem lịch thi đấu.
- Xem Standings.
- Xem Draft realtime.
- Nhận thông báo.
- Acknowledge Notification.

Không có quyền chỉnh sửa dữ liệu nghiệp vụ.

## 39.3. Referee

Chỉ được vận hành giải đấu được phân công.

Có quyền:

- Xem lịch thi đấu thuộc giải đấu được phân công.
- Prepare Match.
- Start Match.
- Force Start Match.
- Nhập Starting Lineup.
- Nhập Ban/Pick.
- Save Draft.
- End Game.
- Start Next Game.
- End Match.
- Điều khiển Confirmation Timer.
- Điều khiển Hidden Draft Timer.
- Referee Override.
- Remake Game chưa kết thúc.
- Incident Management.
- Ghi nhận vi phạm.
- Cảnh cáo thông thường.
- Tạo Penalty Request.
- Tạo Change Request.
- Theo dõi kết nối.
- Theo dõi Notification Acknowledgement.
- Thực hiện các quyết định được giao sau Game Loss.

Không có quyền:

- Quản lý giải đấu.
- Chỉnh sửa lịch thi đấu.
- Quản lý roster.
- Phân hạng thủ công.
- Điều chỉnh Ranking Points.
- Phê duyệt Change Request.
- Ban hành hình thức xử phạt ngoài quyền được cấp.
- Force Logout thủ công.
- Trực tiếp sửa dữ liệu lịch sử ngoài quy trình cho phép.

## 39.4. Referee Lead

Không giới hạn theo giải đấu.

Kế thừa toàn bộ quyền Referee.

Có thêm quyền:

- Tournament Management.
- Season Management.
- Stage & Group Management.
- Tournament Configuration.
- Manual Scheduling.
- Competition Engine.
- Team Management.
- Player Management.
- Roster Management.
- Transfer Management.
- Standings Management.
- Manual Ranking.
- Ranking Point Adjustment.
- Tie-breaker Configuration.
- Qualification Management.
- Bracket Management.
- Hero Availability Management.
- Referee Assignment.
- Device Registration.
- Device Approval.
- Device Revocation.
- Penalty Management.
- Change Request Approval.
- Chỉnh sửa trực tiếp dữ liệu nghiệp vụ.
- Force Logout.
- Audit Log.

## 39.5. Admin

Kế thừa toàn bộ quyền Referee Lead.

Có thêm quyền:

- User Management.
- Role Management.
- Permission Management.
- Password Reset.
- Session Management.
- Hero Synchronization.
- System Configuration.
- Data Synchronization.

Không bổ sung Role mới nếu không có yêu cầu.

Tất cả quyền phải được kiểm tra tại Backend.

---

# 40. REALTIME ARCHITECTURE

Sử dụng ASP.NET Core SignalR.

Phân chia phạm vi kết nối theo:

- Tournament.
- Season.
- Match.
- Team.
- Role.
- User.
- Device.
- Session.

Backend chịu trách nhiệm xác thực và phân quyền khi thiết lập connection và tham gia Group.

Không cho phép Client tự tham gia Group tùy ý.

Các thay đổi nghiệp vụ phải kiểm tra:

- Authentication.
- Authorization.
- Resource Ownership.
- Device Authorization.
- Session Status.
- Current State.
- Data Version.
- Business Rules.
- Deadline.
- Concurrency.

Xử lý:

- Lost Connection.
- Reconnection.
- Duplicate Request.
- Duplicate Event.
- Out-of-order Event.
- Concurrent Confirmation.
- Stale Data.
- Session Revocation.
- Server Restart.

Database là nguồn trạng thái chính thức.

SignalR chỉ là cơ chế truyền tải sự kiện.

Redis hỗ trợ cache và các cơ chế phân phối, điều phối phù hợp.

Đề xuất áp dụng khi phù hợp:

- Transactional Outbox.
- Inbox Pattern.
- Idempotency Key.
- SQL Server RowVersion.
- Optimistic Concurrency.
- Entity Versioning.
- Event Versioning.

Không phát sự kiện nghiệp vụ chính thức trước khi database transaction tương ứng được commit thành công.

Khi reconnect, Client phải lấy snapshot mới nhất từ Backend.

Không phụ thuộc vào việc nhận đầy đủ mọi SignalR Event để khôi phục trạng thái.

---

# 41. LOCAL-FIRST & CLOUD SYNCHRONIZATION

Hệ thống triển khai kết hợp Local Server và Cloud Server.

Trong thời gian thi đấu, Local Server là Source of Truth đối với dữ liệu vận hành trận đấu.

Tất cả thiết bị tại địa điểm thi đấu kết nối Local Server thông qua LAN.

## 41.1. Local Operation

Khi mất Internet nhưng LAN và Local Server vẫn hoạt động, hệ thống phải tiếp tục hỗ trợ:

- Login.
- Authentication.
- Authorization.
- Device Validation.
- Match Preparation.
- Match Room.
- Match Operations.
- Ban/Pick.
- Global Ban/Pick.
- Hidden Draft.
- Side Selection.
- Substitution.
- Confirmation Timer.
- Notifications.
- Referee Override.
- Approval.
- Remake.
- Incident Management.
- Penalty Management.
- End Game.
- End Match.
- Force Logout.
- Audit Log.

Không phụ thuộc bắt buộc vào Cloud Authentication hoặc Cloud API trong quá trình thi đấu.

Các dữ liệu cần thiết, tài khoản được phép, thông tin xác thực, cấu hình, hình ảnh và translation resources phải được chuẩn bị tại Local Server.

## 41.2. Cloud Synchronization

Khi Internet được khôi phục:

- Đồng bộ dữ liệu chưa được gửi.
- Retry khi đồng bộ thất bại.
- Không tạo dữ liệu trùng lặp.
- Không ghi đè dữ liệu mới bằng dữ liệu cũ.
- Bảo toàn thứ tự thay đổi cần thiết.
- Phát hiện xung đột.
- Hiển thị Synchronization Status.

Cloud không được đồng thời chỉnh sửa trực tiếp dữ liệu Match thuộc quyền vận hành của Local Server.

Thiết kế cơ chế chuyển giao quyền ghi trước và sau thời gian vận hành.

Đề xuất sử dụng Outbox, Inbox, Idempotent Synchronization và Versioning.

## 41.3. Remote OBS

OBS bên ngoài địa điểm thi đấu được xem dữ liệu thông qua Cloud.

Khi kết nối Internet bình thường:

- Đồng bộ dữ liệu realtime hoặc gần realtime.

Khi mất Internet:

- OBS tại LAN tiếp tục hoạt động.
- Remote OBS chỉ xem dữ liệu đã đồng bộ gần nhất.
- Hiển thị cảnh báo Stale Data.
- Không giả định dữ liệu Cloud vẫn là realtime.

Cần xử lý đồng bộ Notification Acknowledgement và Session Revocation giữa Local và Cloud phù hợp với quyền ghi và khả năng kết nối.

## 41.4. Infrastructure Scope

Chưa triển khai:

- Secondary Local Server.
- Automatic Failover.
- High Availability Cluster.
- Backup Server hoặc hệ thống Disaster Recovery chuyên biệt.

Không cam kết hệ thống tiếp tục hoạt động nếu Local Server bị mất điện hoặc ngừng hoạt động.

Các cơ chế lưu trữ dữ liệu an toàn và khôi phục ứng dụng cơ bản vẫn phải được xem xét trong thiết kế.

---

# 42. AUDIT LOG

Ghi nhận tối thiểu:

- Authentication.
- Session Revocation.
- Device Registration.
- Device Revocation.
- Tournament Configuration.
- Roster Modification.
- Player Transfer.
- Match Scheduling.
- Manual Scheduling.
- Match Preparation.
- Match Start.
- Force Start.
- Draft Modification.
- Draft Confirmation.
- Hidden Draft Reveal.
- Side Selection.
- Substitution.
- Team Confirmation.
- Timer Adjustment.
- Referee Override.
- Approval.
- Game Result.
- Result Modification.
- Remake.
- Incident.
- Violation.
- Penalty.
- Penalty Revocation.
- Match Completion.
- Ranking Configuration.
- Manual Ranking.
- Ranking Point Adjustment.
- Qualification Override.
- Data Synchronization.

Thông tin:

- Audit ID.
- Actor User ID.
- Actor Role.
- Action.
- Entity Type.
- Entity ID.
- Related Tournament.
- Related Match.
- Related Game.
- Old Value.
- New Value.
- Reason.
- Timestamp.
- Session ID.
- Device ID.
- IP Address.
- Correlation ID.

Audit Log không được chỉnh sửa hoặc xóa thông qua chức năng nghiệp vụ thông thường.

Không lưu:

- Password.
- Access Token.
- Refresh Token.
- Device Secret.
- Thông tin xác thực nhạy cảm.

---

# 43. LOCALIZATION

Hỗ trợ:

- Vietnamese: vi.
- English: en.
- Thai: th.
- Indonesian: id.
- Traditional Chinese: zh-Hant.
- Simplified Chinese: zh-Hans.

Cho phép mỗi tài khoản lựa chọn ngôn ngữ riêng.

Localization áp dụng cho:

- User Interface.
- Validation Messages.
- Notifications.
- Match Status.
- Game Status.
- Player Positions.
- Hero Names.
- Incident Types.
- Penalty Types.
- System Messages.

Không hardcode nội dung hiển thị trong Business Logic.

Realtime Notification nên truyền Message Key và Parameters để hiển thị theo ngôn ngữ người nhận.

Translation resources phải khả dụng khi Local Server mất Internet.

---

# 44. SECURITY REQUIREMENTS

Hỗ trợ:

- Secure Password Hashing.
- Login Rate Limiting.
- Password Re-authentication Rate Limiting.
- Secure Token Storage.
- Session Revocation.
- Device Authorization.
- Resource-based Authorization.
- Permission-based Authorization.
- Replay Protection.
- Duplicate Submission Protection.
- HTTPS.
- Backend State Validation.
- Concurrency Control.
- Least Privilege.
- Audit Logging.
- Secure File Upload.
- Input Validation.

Không tin tưởng dữ liệu phân quyền từ Client.

Không cho phép truy cập trái phép thông qua URL, API hoặc SignalR.

Không để lộ lựa chọn chưa Confirm của đội tuyển.

Không để lộ Hidden Draft trước thời điểm công bố.

Kiểm tra Session Revocation đối với API và SignalR.

Evidence, ảnh kết quả và dữ liệu xử phạt phải được kiểm soát quyền truy cập.

Không lưu secret trực tiếp trong source code.

---

# 45. UI/UX REQUIREMENTS

Thiết kế Desktop-first, đồng thời hỗ trợ Responsive.

Ưu tiên:

- Dễ thao tác.
- Ít bước.
- Giảm sai sót.
- Hiển thị rõ trạng thái.
- Tốc độ xử lý.
- Khả năng theo dõi realtime.
- Không yêu cầu nhập dữ liệu không cần thiết.
- Tách cấu hình nâng cao khỏi luồng cơ bản.

Không tạo giao diện quản trị quá phức tạp hoặc yêu cầu người dùng thiết lập toàn bộ hệ thống trước khi sử dụng.

## 45.1. Referee Workspace

Tập trung thao tác vận hành trong một workspace:

- Current Match.
- Match Schedule.
- Team Connection Status.
- Device Connection Status.
- Starting Lineup.
- Red/Blue Side.
- Draft Editor.
- Global Ban/Pick.
- Scoreboard.
- Confirmation Timer.
- Hidden Draft Timer.
- Team Confirmation Status.
- Referee Override.
- Incident Management.
- Remake.
- Penalty Request.
- Change Request.
- Notification Acknowledgement.

Draft Editor cần hỗ trợ tìm kiếm tướng, chọn nhanh, hiển thị trạng thái tướng và phân biệt Red/Blue Side.

## 45.2. Team Workspace

- Current Match.
- Current Game.
- Match Score.
- Current Side.
- Starting Lineup.
- Ban/Pick.
- Global Ban/Pick.
- Confirmation Timer.
- Side Selection.
- Substitution.
- Password Confirmation.
- Override Acceptance.
- Notification Center.

Chỉ hiển thị hoặc cho phép thao tác phù hợp với trạng thái và quyền hiện tại.

## 45.3. OBS Workspace

- Live Match Information.
- Match History.
- Starting Lineup.
- Side.
- Draft.
- Score.
- Game Statistics.
- Confirmation Status.
- Notifications.
- Acknowledge.

Giao diện ưu tiên khả năng quan sát nhanh và dễ đọc trong môi trường production.

## 45.4. Referee Lead Workspace

- Tournament.
- Season.
- Stage.
- Group.
- Manual Schedule.
- Competition Engine.
- Standings.
- Manual Ranking.
- Tie-breaker.
- Bracket.
- Team.
- Player.
- Roster.
- Transfer.
- Referee Assignment.
- Device Management.
- Tournament Configuration.
- Incident.
- Violation.
- Penalty.
- Approval.
- Audit Log.

## 45.5. Admin Workspace

Bao gồm chức năng của Referee Lead và:

- User Management.
- Role & Permission.
- Password Reset.
- Session Management.
- Hero Synchronization.
- System Configuration.
- Synchronization Management.

## 45.6. UI States

Thiết kế đầy đủ:

- Loading.
- Empty.
- Connected.
- Disconnected.
- Reconnecting.
- Pending Confirmation.
- Confirmed.
- Expired.
- Rejected.
- Read-only.
- Validation Error.
- Conflict.
- Synchronization Pending.
- Stale Data.

Các thao tác có ảnh hưởng lớn phải có bước xác nhận hoặc cảnh báo phù hợp.

Không yêu cầu nhập mật khẩu hoặc xác nhận nhiều lần đối với thao tác thông thường nếu nghiệp vụ không yêu cầu.

---

# 46. DATA INTEGRITY REQUIREMENTS

Thiết kế dữ liệu đảm bảo:

- Không làm mất lịch sử giải đấu.
- Không ghi đè lineup lịch sử.
- Không ghi đè Draft lịch sử.
- Không ghi đè Actual Result khi xử phạt.
- Không xóa GameAttempt bị Remake.
- Không xóa dữ liệu master đã được tham chiếu bởi dữ liệu lịch sử.
- Không để thay đổi roster ảnh hưởng ngược đến trận đấu đã diễn ra.
- Không để thay đổi cấu hình ảnh hưởng ngược đến Match đã được Prepare.
- Không để Automatic Ranking ghi đè Manual Ranking đã công bố.

Cần sử dụng:

- Foreign Keys.
- Unique Constraints.
- Check Constraints khi phù hợp.
- Database Transactions.
- Concurrency Control.
- Appropriate Indexes.
- Snapshot hoặc Versioning.
- Idempotency.

Không mặc định áp dụng Soft Delete cho mọi entity nếu không có lý do nghiệp vụ.

Phân tích rõ vòng đời và chính sách lưu trữ của từng entity.

---

# 47. NON-FUNCTIONAL REQUIREMENTS

Tập trung vào:

- Reliability.
- Availability within the defined Local Server scope.
- Realtime Responsiveness.
- Data Consistency.
- Security.
- Maintainability.
- Extensibility.
- Usability.
- Observability.
- Localization.
- Offline LAN Operation.

Các thao tác quan trọng phải có tính nhất quán.

Phải xử lý:

- Duplicate Request.
- Concurrent Update.
- Network Interruption.
- Browser Refresh.
- Client Reconnection.
- Server Restart.
- Delayed Event.
- Session Revocation.
- Synchronization Failure.

Cần đề xuất chỉ tiêu hiệu năng định lượng cho:

- API Response Time.
- Realtime Event Latency.
- Concurrent Connections.
- Notification Delivery.
- Database Query Performance.
- Synchronization Latency.

Không tự cam kết SLA khi chưa xác định môi trường triển khai và chưa kiểm thử.

---

# 48. BUSINESS RULE CATALOG

Tất cả quy tắc nghiệp vụ phải được quản lý bằng mã định danh.

Ví dụ:

- BR-TOURNAMENT-001.
- BR-SCHEDULE-001.
- BR-TEAM-001.
- BR-ROSTER-001.
- BR-MATCH-001.
- BR-GAME-001.
- BR-DRAFT-001.
- BR-GLOBAL-DRAFT-001.
- BR-HIDDEN-DRAFT-001.
- BR-SIDE-001.
- BR-SUB-001.
- BR-CONFIRM-001.
- BR-TIMER-001.
- BR-OVERRIDE-001.
- BR-APPROVAL-001.
- BR-REMAKE-001.
- BR-INCIDENT-001.
- BR-PENALTY-001.
- BR-RANK-001.
- BR-DEVICE-001.
- BR-SESSION-001.
- BR-NOTIFICATION-001.
- BR-SYNC-001.

Mỗi Business Rule cần có:

- Rule ID.
- Title.
- Description.
- Related Module.
- Applicable Roles.
- Preconditions.
- Validation.
- Expected Behavior.
- Exception Behavior.
- Related Requirements.
- Related Test Cases.

Không sử dụng Business Rules mâu thuẫn giữa các module.

---

# 49. REQUIRED DOCUMENTATION

Trước khi triển khai các module tương ứng, cần xây dựng:

1. Business Requirements Document.
2. Software Requirements Specification.
3. Functional Requirements.
4. Non-functional Requirements.
5. Business Rules Catalog.
6. User Stories.
7. Acceptance Criteria.
8. Requirement Traceability Matrix.
9. Role & Permission Matrix.
10. Domain Model.
11. State Machine Diagrams.
12. Entity Relationship Diagram.
13. SQL Server Database Schema.
14. API Specification.
15. SignalR Event Specification.
16. Sequence Diagrams.
17. UI Sitemap.
18. Screen Specifications.
19. UI Mockups.
20. Security Design.
21. Local-first Architecture.
22. Data Synchronization Strategy.
23. Exception Handling.
24. Test Scenarios.
25. Implementation Roadmap.

Mỗi Functional Requirement phải có:

- Requirement ID.
- Module.
- Feature.
- Actor.
- Description.
- Preconditions.
- Trigger.
- Main Flow.
- Alternative Flow.
- Exception Flow.
- Business Rules.
- Validation Rules.
- Postconditions.
- Permissions.
- Realtime Events.
- Audit Requirements.
- Acceptance Criteria.
- Test Cases.

Acceptance Criteria ưu tiên định dạng Given – When – Then.

---

# 50. DOCUMENTATION STRUCTURE

Đề xuất lưu tài liệu trong repository:

    docs/
      requirements/
        master-requirements.md
        BRD.md
        SRS.md
        functional-requirements.md
        non-functional-requirements.md
        business-rules.md
        permission-matrix.md
        traceability-matrix.md
        open-questions.md
        changelog.md

      architecture/
        system-architecture.md
        domain-modules.md
        architecture-decisions.md
        local-first-architecture.md
        synchronization-strategy.md
        security-design.md

      database/
        ERD.md
        database-design.md
        data-dictionary.md

      workflows/
        match-lifecycle.md
        game-lifecycle.md
        confirmation-flow.md
        draft-flow.md
        override-flow.md
        approval-flow.md
        remake-flow.md
        penalty-flow.md
        device-registration-flow.md

      api/
        api-specification.md
        signalr-events.md
        error-codes.md

      ui-ux/
        sitemap.md
        screen-specifications.md
        design-system.md
        mockups/

      testing/
        test-strategy.md
        test-scenarios.md
        acceptance-criteria.md

      planning/
        roadmap.md
        epics.md
        implementation-plan.md
        progress.md

Nếu repository đã có quy ước tổ chức tài liệu, ưu tiên tận dụng cấu trúc hiện có thay vì tạo tài liệu trùng lặp.

Sử dụng Mermaid cho ERD, State Machine, Sequence Diagram và Flowchart khi phù hợp.

---

# 51. IMPLEMENTATION ROADMAP

Chia dự án thành các Phase độc lập.

## Phase 01 – Core Platform

- Solution Architecture.
- Project Structure.
- Database Foundation.
- Authentication.
- Authorization.
- RBAC.
- User Management.
- Session Management.
- Device Management.
- Localization.
- Audit Foundation.
- Realtime Foundation.
- Outbox Foundation.

## Phase 02 – Basic Tournament Management

- Tournament.
- Season.
- Team.
- Player.
- Roster.
- Transfer.
- Hero Management.
- Configuration Management.
- Manual Match Scheduling.

Không yêu cầu hoàn thành Tournament Engine.

## Phase 03 – Live Match Operations

- Match Preparation.
- Match Room.
- Team Connection.
- Starting Lineup.
- Draft Editor.
- Global Ban/Pick.
- Ultimate Battle.
- Hidden Draft.
- End Game.
- Match Score.
- Side Selection.
- Substitution.
- Confirmation Window.
- Confirmation Timer.
- Team Workspace.
- OBS Workspace.
- Realtime Notification.
- End Match.
- Automatic Force Logout.

Sau Phase này, mục tiêu là có thể vận hành giải đấu cơ bản thông qua lịch thi đấu thủ công trên Local Server.

## Phase 04 – Exception & Discipline

- Referee Override.
- Approval Workflow.
- Game Remake.
- Incident Management.
- Violation Management.
- Penalty Management.
- Game Statistics.
- Result Correction.
- Advanced Audit.

## Phase 05 – Competition Engine

- Stage.
- Group.
- Round Robin.
- Swiss.
- Playoffs.
- Bracket.
- Seeding.
- Automatic Pairing.
- Standings.
- Ranking Points.
- Tie-breaker.
- Mini Standings.
- Manual Ranking.
- Qualification.

## Phase 06 – Hybrid Deployment

- Local Server Deployment.
- Cloud Deployment.
- Synchronization.
- Remote OBS.
- Offline LAN Operation.
- Monitoring.
- Security Testing.
- Integration Testing.
- Deployment Documentation.
- Operational Documentation.

Local-first Architecture, dữ liệu đồng bộ, Audit và Outbox phải được tính đến ngay từ Phase 01.

Không đợi đến Phase 06 mới thiết kế các cơ chế này.

Mỗi Phase phải có:

- Scope.
- Dependencies.
- Deliverables.
- Epic.
- Feature.
- User Story.
- Tasks.
- Acceptance Criteria.
- Test Cases.
- Definition of Done.

---

# 52. TESTING REQUIREMENTS

Cần có Unit Test, Integration Test và End-to-End Test phù hợp.

Ưu tiên kiểm thử các nghiệp vụ:

- Hai Referee kích hoạt Match đồng thời.
- Đội không thuộc Match truy cập Match Room.
- Thiết bị chưa đăng ký đăng nhập.
- Hai thiết bị cùng Confirm cho một đội.
- Confirm đúng thời điểm Timer hết hạn.
- Hai đội Confirm trước thời hạn.
- Timeout khi chỉ một đội Confirm.
- Đổi bên sân.
- Vượt giới hạn thay người.
- Tuyển thủ cũ quay lại ở vị trí khác.
- Referee Override bị Reject.
- Override hết thời hạn.
- Global Ban/Pick sau khi đổi bên sân.
- Global Ban/Pick sau Remake.
- Hidden Draft chưa Save khi hết giờ.
- Hidden Draft đã Save nhưng chưa hết giờ.
- Tấn công truy cập Hidden Draft qua API hoặc SignalR.
- Remake nhiều lần.
- Xử thua Game chưa thi đấu.
- Xử thua Match khi đội đang dẫn trước.
- Thu hồi Penalty.
- Manual Ranking không bị Automatic Ranking ghi đè.
- Mini Standings có nhiều đội đồng hạng.
- Tạo trận đấu thủ công không có Stage hoặc Group.
- Vận hành Match khi Tournament Engine chưa cấu hình.
- OBS chưa Acknowledge nhưng Referee vẫn bắt đầu Game.
- Nhiều tài khoản OBS cùng Acknowledge.
- Force Logout toàn bộ thiết bị.
- Force Logout thiết bị offline.
- Mất Internet trong khi thi đấu.
- Reconnect sau mất mạng.
- Local Server restart.
- Duplicate Synchronization.
- Out-of-order Event.
- Cloud và Local tranh chấp quyền ghi.

Không chỉ kiểm thử Happy Path.

---

# 53. DEVELOPMENT STANDARDS

Trong quá trình triển khai:

- Tuân thủ coding convention của repository.
- Sử dụng tên class, method, variable và entity rõ nghĩa.
- Sử dụng tiếng Anh cho source code.
- Tách Business Logic khỏi Controller và UI Component.
- Không duplicate Business Logic giữa các module.
- Không hardcode Business Rules có thể cấu hình.
- Không hardcode secret.
- Không tạo mock data trong production code.
- Không bỏ qua exception bằng catch rỗng.
- Không sửa test chỉ để làm test pass nếu làm sai nghiệp vụ.
- Không bỏ qua validation hoặc authorization để hoàn thành feature nhanh.
- Không sử dụng frontend validation thay thế backend validation.
- Không tự ý xóa dữ liệu hoặc file hiện có.
- Không tự ý reset database.
- Không tự ý thay đổi môi trường production.
- Không tự ý thực hiện Git push, merge hoặc deployment khi chưa được cho phép.

Phân tích các thay đổi có ảnh hưởng đến API Contract, Database Schema và dữ liệu hiện có.

Database Migration phải được review và kiểm thử trước khi áp dụng vào môi trường có dữ liệu thật.

Sau khi hoàn thành feature:

- Build.
- Run relevant tests.
- Review source code.
- Kiểm tra security.
- Kiểm tra regression.
- Cập nhật tài liệu.
- Cập nhật progress.
- Liệt kê các vấn đề còn tồn tại.

Không báo cáo hoàn thành nếu chưa có bằng chứng build/test hoặc chưa thực hiện đủ Acceptance Criteria.

---

# 54. AI CODING AGENT WORKFLOW

Khi bắt đầu làm việc:

## Step 1 – Inspect Repository

Kiểm tra:

- Existing source code.
- Project structure.
- Existing architecture.
- Framework versions.
- Database schema.
- Authentication.
- Existing dependencies.
- Documentation.
- Coding conventions.
- Git status.
- Repository instructions như AGENTS.md hoặc tài liệu tương đương.
- Source dữ liệu tướng nếu đã có.

Không ghi đè hoặc thay đổi code trước khi hiểu cấu trúc hiện tại.

Nếu là dự án mới, đề xuất solution structure phù hợp.

## Step 2 – Requirements Analysis

Đọc toàn bộ tài liệu này.

Phân loại:

- Confirmed Requirements.
- Proposed Requirements.
- Technical Recommendations.
- Assumptions.
- Open Questions.

Xây dựng:

- Requirements Baseline.
- Business Rules Catalog.
- Permission Matrix.
- Requirement Traceability Matrix.
- Open Questions.

Không hỏi lại những nghiệp vụ đã được xác nhận.

## Step 3 – Solution Design

Xây dựng:

- Architecture.
- Domain Boundaries.
- Dependency Structure.
- Database Design.
- ERD.
- State Machines.
- Security Design.
- Realtime Design.
- Local-first Design.
- Synchronization Design.

Đánh giá những dependency quan trọng giữa các module.

## Step 4 – UI/UX Design

Xây dựng:

- Sitemap.
- Navigation Structure.
- Screen Inventory.
- User Flows.
- Screen Specifications.
- Mockups.
- Component Guidelines.

Ưu tiên Referee Workspace, Team Workspace và OBS Workspace.

Không bắt đầu triển khai giao diện phức tạp khi workflow tương ứng chưa được xác định.

## Step 5 – Implementation Planning

Chia công việc thành:

Phase → Epic → Feature → User Story → Task.

Mỗi Task cần:

- Task ID.
- Description.
- Dependencies.
- Related Requirements.
- Related Business Rules.
- Acceptance Criteria.
- Test Cases.
- Expected Deliverables.

Không triển khai toàn bộ hệ thống trong một lần.

## Step 6 – Implementation

Triển khai theo Phase đã thống nhất.

Đối với từng feature:

1. Phân tích requirement.
2. Kiểm tra dependency.
3. Thiết kế.
4. Triển khai.
5. Viết test.
6. Build.
7. Run tests.
8. Review.
9. Cập nhật tài liệu.

Có thể triển khai module độc lập đã đủ điều kiện nếu module khác vẫn còn Open Questions.

Không tự ý giải quyết các Open Questions bằng cách đưa giả định vào production code.

## Step 7 – Review & Reporting

Sau mỗi nhóm công việc, báo cáo:

- Completed Requirements.
- Completed Tasks.
- Files Changed.
- Database Changes.
- API Changes.
- Realtime Events Added.
- Tests Added.
- Build Result.
- Test Result.
- Known Issues.
- Technical Decisions.
- Remaining Tasks.
- Open Questions.

Phân biệt rõ phần đã triển khai, phần đã kiểm thử và phần mới chỉ được đề xuất.

---

# 55. INITIAL TASK

Bắt đầu bằng việc phân tích toàn bộ yêu cầu trong tài liệu này và kiểm tra repository hiện tại.

Chưa thực hiện coding ngay.

Trong lần làm việc đầu tiên, hãy cung cấp:

1. Project Understanding.
2. Existing Repository Assessment.
3. System Scope.
4. Confirmed Requirements Summary.
5. Domain Module Breakdown.
6. Proposed Solution Architecture.
7. Preliminary Domain Model.
8. Proposed Database Entity List.
9. Preliminary Role & Permission Matrix.
10. Match Lifecycle.
11. Game Lifecycle.
12. Confirmation Lifecycle.
13. Local-first & Synchronization Strategy.
14. Key Technical Risks.
15. Remaining Open Questions.
16. Proposed Documentation Structure.
17. Detailed Implementation Roadmap.

Ưu tiên phát hiện các vấn đề thực sự ảnh hưởng đến nghiệp vụ, dữ liệu lịch sử, phân quyền, realtime và tính nhất quán giữa Local Server và Cloud Server.

Không hỏi lại  những quy tắc đã được xác nhận trong tài liệu.

Các thông số mặc định chưa xác định, chẳng hạn thời lượng Timer mặc định, số lượt Ban/Pick mặc định, quy tắc Swiss Pairing chi tiết, phương thức đăng ký Device Credential và chỉ tiêu hiệu năng, cần được ghi nhận để tiếp tục phân tích.

Không biến những thông số chưa xác định này thành lý do chặn toàn bộ dự án.

Sau khi hoàn thành phân tích ban đầu, trình bày kế hoạch và những quyết định cần xác nhận trước khi bắt đầu Phase 01.

END OF MASTER REQUIREMENTS.