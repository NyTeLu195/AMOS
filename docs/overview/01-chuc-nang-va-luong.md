---
title: Hệ thống AMOS – Các chức năng và luồng điều hành hiện có
subtitle: Tài liệu giới thiệu cho Ban trọng tài
doc_id: AMOS-GT-01
version: 1.2
date: 2026-12-06
audience: Trưởng trọng tài, Ban tổ chức
---

# Giới thiệu chung

AMOS là phần mềm điều hành giải Liên Quân Mobile tại sân đấu. Mọi việc trước đây ghi trên giấy hoặc nhắn qua lại (ai cầm bên nào, ai vào sân, cấm chọn tướng gì, đội nào thay người, kết quả từng ván, biên bản, xử phạt) nay đều làm trên cùng một hệ thống. Trọng tài, các đội, bộ phận OBS (phát sóng) và Ban tổ chức nhìn thấy cùng một dữ liệu, theo thời gian thực.

Tài liệu này mô tả những gì hệ thống **đang làm được** tại thời điểm phát hành (bản đang chạy trên môi trường thử nghiệm UAT), theo thứ tự công việc của một giải: chuẩn bị giải, điều hành từng trận, xử lý sau trận. Những tình huống bất thường (mất mạng, hết giờ, hai người thao tác cùng lúc, đội bấm nhầm…) được gom riêng trong tài liệu thứ hai, *"Các tình huống đặc biệt và cách hệ thống xử lý"*.

Một vài nguyên tắc chung xuyên suốt hệ thống:

- Dữ liệu chính thức chỉ có một nơi giữ: máy chủ. Màn hình của trọng tài, đội và OBS chỉ hiển thị lại, nên tải lại trang hay mất mạng một lúc không làm sai lệch kết quả.
- Đồng hồ (giờ xác nhận, giờ cấm chọn ẩn…) do máy chủ đếm. Mọi máy thấy cùng một con số, máy chủ khởi động lại cũng không mất giờ.
- Việc gì làm thay người khác hoặc sửa dữ liệu đã chốt đều bắt buộc ghi lý do và được lưu vào **Nhật ký kiểm toán** (ai làm, lúc nào, giá trị trước và sau).
- Mỗi người chỉ thấy và làm được đúng phần việc của vai trò mình.

# Ai dùng hệ thống và mỗi người làm gì

| Vai trò | Công việc chính trên hệ thống |
|---|---|
| **Quản trị viên (Admin)** | Tạo tài khoản, phân quyền, đăng ký máy, cài đặt chung của hệ thống, theo dõi phiên đăng nhập. Có toàn bộ quyền của Trưởng trọng tài. |
| **Trưởng trọng tài** | Cấu hình giải và luật thi đấu, quản lý đội và tuyển thủ, xếp lịch, phân công trọng tài. Duyệt các yêu cầu sửa kết quả, ban hành và thu hồi xử phạt, điều chỉnh bảng xếp hạng. Được "áp dụng ngay" một điều chỉnh mà không cần đội đồng ý. |
| **Trọng tài** | Điều hành trận tại bàn trọng tài: chuẩn bị trận, bắt đầu, nhập cấm chọn, kết thúc ván, quản lý đồng hồ xác nhận, hỗ trợ đội, đề xuất điều chỉnh, ghi sự cố và vi phạm, gửi yêu cầu sửa dữ liệu sau trận, in biên bản. |
| **Đội tuyển** | Đăng nhập trên máy phòng chiến thuật đã đăng ký, tự vào phòng trận, xem cấm chọn trực tiếp, chọn bên sân và đội hình giữa các ván, ký chọn sân, trả lời đề xuất điều chỉnh của trọng tài, xác nhận đã nhận thông tin từ đối thủ. |
| **OBS (phát sóng)** | Xem màn hình trực tiếp của trận (đội, bên sân, đội hình, cấm chọn, tỉ số) và nhận 4 loại thông báo cần nắm để lên hình: bắt đầu trận, chọn bên sân, thay người, kết thúc trận. Bấm "Đã nhận thông tin" cho từng thông báo. |

Giao diện có 6 ngôn ngữ: tiếng Việt, tiếng Anh, tiếng Indonesia, tiếng Thái, tiếng Trung giản thể và phồn thể. Mỗi người tự chọn ngôn ngữ của mình. Trên thanh trên cùng có nút mở toàn màn hình, tiện cho màn hình lớn tại bàn trọng tài hoặc OBS.

# Các thành phần của hệ thống

Ngoài con người, một trận đấu có sự tham gia của các "thành phần" sau. Các sơ đồ trong tài liệu đọc từ trên xuống. Mỗi ô ghi rõ ai (hoặc thành phần nào) làm bước đó, tô màu theo người làm; ô vàng là chỗ rẽ nhánh; ô bo tròn là điểm bắt đầu hoặc kết thúc. Ngay dưới mỗi sơ đồ có bảng tóm tắt từng thành phần làm gì trong luồng đó.

| Thành phần | Đặt ở đâu | Làm gì |
|---|---|---|
| **Máy chủ AMOS** | Tại sân, nối mạng nội bộ | Giữ toàn bộ dữ liệu chính thức, đếm mọi đồng hồ, kiểm tra luật, gửi cập nhật tức thời tới mọi màn hình. Mất Internet vẫn chạy. Trong sơ đồ gọi là **Hệ thống**. |
| **Bàn trọng tài** | Trình duyệt trên máy của trọng tài | Màn hình điều hành trận: chuẩn bị, bắt đầu, cấm chọn, kết thúc ván, đồng hồ, hỗ trợ, điều chỉnh; thấy kết nối và trạng thái app của từng đội. |
| **Máy phòng chiến thuật** và **app AMOS Team Desktop** | Phòng chiến thuật của mỗi đội, máy đã đăng ký | Màn hình của đội: xem cấm chọn, chọn bên sân, đội hình, ký, xác nhận, trả lời đề xuất. App nhắc, khóa máy và ghi màn hình. Trong sơ đồ gọi là **App**. |
| **Màn hình OBS** | Khu phát sóng, tại sân hoặc từ xa | Hiện đội, bên sân, đội hình, cấm chọn, tỉ số; nhận 4 loại thông báo cần cho lên hình. |
| **Trang quản lý giải** | Trình duyệt, cho Trưởng trọng tài và Admin | Cấu hình giải, luật, đội, lịch; phê duyệt, xử phạt, bảng xếp hạng, nhật ký, tài khoản, thiết bị. |
| **Máy chủ Cloud** | Trên Internet | Nhận bản sao dữ liệu từ sân khi có mạng, cho OBS và người ở xa xem. Không sửa được giải đang do sân giữ. |
| **Bảng giám sát** | Grafana | Theo dõi tình trạng máy chủ, lỗi phát sinh, số trận đang đấu, số người trực tuyến. |

```flow
# Sơ đồ 1 – Một thao tác đi qua các thành phần thế nào
(Trọng tài bấm một nút trên Bàn trọng tài, ví dụ lưu một lượt cấm chọn)
[Máy chủ AMOS] Kiểm tra quyền và luật, ghi dữ liệu, ghi nhật ký
? Gửi cập nhật ngay, không cần tải lại trang
  Máy phòng chiến thuật: [Đội] Màn hình đội cập nhật; app nhắc nếu đội có việc phải làm
  Màn hình OBS: [OBS] Màn hình phát sóng cập nhật; hiện thông báo nếu cần xác nhận đã nhận
  Các bàn trọng tài: [Trọng tài] Mọi trọng tài đang mở trận thấy cùng dữ liệu
[Máy chủ Cloud] Khi có Internet, nhận bản sao để OBS và người ở xa xem
(Mọi nơi thấy cùng một dữ liệu)
@ Trọng tài: Thao tác trên Bàn trọng tài
@ Máy chủ AMOS: Kiểm tra, ghi dữ liệu và nhật ký, phát cập nhật tới mọi màn hình đang mở trận
@ Đội: Thấy thay đổi ngay trên máy phòng chiến thuật; app nhắc hoặc khóa máy nếu đội phải làm gì đó
@ OBS: Thấy thay đổi ngay để lên hình; bấm "Đã nhận thông tin" với thông báo quan trọng
@ Máy chủ Cloud: Giữ bản sao cho người xem từ xa; báo "dữ liệu có thể chưa mới nhất" nếu mất liên lạc với sân quá 20 giây
```

# Phần 1 – Chuẩn bị trước giải

```flow
# Sơ đồ 2 – Các bước chuẩn bị trước giải
(Bắt đầu chuẩn bị giải)
[Admin] Tạo tài khoản, phân vai trò; đăng ký máy phòng chiến thuật và cài app AMOS Team Desktop
[Trưởng trọng tài] Tạo giải, mùa giải, giai đoạn, bảng (hoặc nhập sẵn từ tệp cấu hình)
[Trưởng trọng tài] Đặt luật thi đấu: BO, thứ tự cấm chọn, Global Ban/Pick, thời gian xác nhận, thống kê…
[Trưởng trọng tài] Nhập đội, tuyển thủ, danh sách đăng ký; đồng bộ và rà danh sách tướng
[Trưởng trọng tài] Xếp lịch (thủ công, ghép cặp Swiss, tạo nhánh đấu) và phân công trọng tài cho giải
(Sẵn sàng điều hành trận)
@ Admin: Tạo tài khoản cho mọi người, đăng ký máy phòng chiến thuật, cài app cho đội
@ Trưởng trọng tài: Dựng giải, đặt luật, nhập đội và tuyển thủ, rà danh sách tướng, xếp lịch, phân công trọng tài
@ Hệ thống: Đồng bộ danh sách tướng từ trang chính thức, tính thành tích và gợi ý ghép cặp Swiss
```

## 1.1. Giải đấu, mùa giải, giai đoạn

Một **giải đấu** gồm nhiều **mùa giải**. Mỗi mùa chia thành các **giai đoạn** (ví dụ vòng Swiss, vòng loại trực tiếp), mỗi giai đoạn có thể chia **bảng**. Trưởng trọng tài tạo cấu trúc này một lần; có thể nhập sẵn cả giải từ tệp cấu hình (đã dùng cho thể thức AIC 2026).

Mỗi giải có trang **Tổng quan** cho thấy tiến độ của từng giai đoạn: bao nhiêu trận đã đấu, sơ đồ Swiss, nhánh đấu loại trực tiếp có đường nối giữa các trận.

## 1.2. Luật thi đấu (cấu hình)

Luật được đặt ở bốn tầng: mặc định của hệ thống, rồi mùa giải, giai đoạn và cuối cùng là từng trận. Tầng dưới ghi đè tầng trên, nên có thể đặt chung một lần rồi chỉ chỉnh riêng cho trận đặc biệt. Khi trận được **chuẩn bị**, hệ thống "chụp" luật lại cho trận đó; đổi cấu hình sau đó không làm thay đổi trận đang đấu.

Những gì cấu hình được:

- **Thể thức BO** (BO1, BO3, BO5, BO7); với Swiss có thể đặt BO riêng cho trận quyết định, với nhánh đấu đặt BO theo từng vòng.
- **Thứ tự cấm chọn**: mặc định 8 cấm + 10 chọn theo luật hiện hành, sửa được.
- **Global Ban/Pick**: tướng một đội đã dùng ở ván trước thì đội đó không được chọn lại trong cùng trận (đối thủ vẫn được chọn).
- **Luật ván quyết định** (ván cuối của trận, ví dụ ván 7 của BO7): bỏ qua Global Ban/Pick, cho phép hai đội chọn trùng tướng, bật cấm chọn ẩn (Ultimate Battle); có thể chỉ áp dụng từ BO5 trở lên.
- **Thời gian xác nhận** giữa các ván (mặc định 120 giây) và thời gian đội trả lời đề xuất điều chỉnh của trọng tài (mặc định 60 giây).
- **Giới hạn thay người** mỗi ván và cả trận (mặc định không giới hạn).
- **Xác nhận bằng mật khẩu**: đội có phải nhập lại mật khẩu khi xác nhận bên sân / đội hình hay không; tách riêng với mật khẩu khi trả lời đề xuất của trọng tài.
- **Bắt buộc ký chọn sân**: khi bật, đội phải ký tay (chuột, bút cảm ứng hoặc ngón tay) trước khi xác nhận.
- **Thống kê ván**: chỉ số nào bắt buộc nhập khi kết thúc ván, chỉ số nào tắt.
- **Chế độ kiểm tra cấm chọn**: *Chặt chẽ* (chặn thao tác sai luật) hoặc *Chỉ cảnh báo* (vẫn ghi nhận cấm chọn thực tế nhưng đánh dấu vi phạm để xử lý sau).
- **Cách tính điểm xếp hạng** và **thứ tự tiêu chí phụ** khi bằng điểm.

## 1.3. Đội tuyển, tuyển thủ, danh sách đăng ký

Mỗi đội có logo, tên, tên viết tắt và một **tài khoản đội** để đăng nhập ở phòng chiến thuật. Tuyển thủ được quản lý riêng; mỗi mùa giải, đội có một **danh sách đăng ký** (roster) gồm tuyển thủ, huấn luyện viên, quản lý.

- Đưa một tuyển thủ chưa thuộc đội nào vào danh sách đăng ký thì hệ thống tự ghi nhận việc "gia nhập".
- Chuyển đội là một thao tác chuyển nhượng riêng, có lịch sử.
- Huấn luyện viên, trợ lý, quản lý có trong danh sách nhưng không bao giờ được xếp vào đội hình thi đấu.
- Tuyển thủ đang bị đình chỉ không được xếp vào đội hình.

## 1.4. Tướng

Danh sách tướng được **đồng bộ tự động từ trang chính thức của Liên Quân** (tên, ảnh, lớp tướng). Trưởng trọng tài có thể tắt một tướng cho cả giải (tướng lỗi, tướng mới chưa cho phép); tướng bị tắt không chọn được trong cấm chọn. Hệ thống cũng lưu **mã tướng trong game** (nhập từ danh sách tướng mà game xuất ra) để đọc được tệp kết quả game ở bước kết thúc ván.

## 1.5. Xếp lịch và thể thức

- Trưởng trọng tài **xếp lịch thủ công** từng trận (đội, giờ, BO), có bộ chọn ngày giờ trực quan.
- **Swiss**: hệ thống tính thành tích thắng–thua, gợi ý ghép cặp vòng sau. Có thể ghép theo từng nhóm thành tích, nhóm nào đủ đội thì ghép trước. Số trận thắng để đi tiếp và số trận thua bị loại do cấu hình quyết định.
- **Nhánh đấu loại trực tiếp** (nhánh thắng, nhánh thua, chung kết): tạo nhánh với hạt giống lấy từ các đội đi tiếp ở giai đoạn trước, xếp theo thành tích Swiss. Đội thắng tự được đưa sang trận kế tiếp.
- **Bảng xếp hạng** tính tự động từ kết quả chính thức (xem mục 3.4).

## 1.6. Tài khoản, phân công và máy phòng chiến thuật

- Admin tạo tài khoản cho từng người và phân vai trò. Trưởng trọng tài **phân công trọng tài** cho giải; trọng tài chỉ điều hành được trận của giải mình được phân công.
- **Máy phòng chiến thuật** phải được đăng ký trước. Tài khoản đội chỉ đăng nhập được trên máy đã đăng ký, nên đội không thể đăng nhập từ điện thoại hay máy lạ.
- Trên máy phòng chiến thuật nên cài **app AMOS Team Desktop** (ứng dụng Windows). App hiển thị đúng màn hình của đội và có thêm các chức năng nhắc, khóa máy và ghi màn hình (mục 2.9).
- Trọng tài có một **mã PIN chung** để mở phần cài đặt của app, thoát app hoặc mở khóa khẩn cấp.
- Cài đặt chung cho mọi máy (Admin đặt, trọng tài chỉnh được tại bàn): có khóa máy khi đội chậm thao tác không, khóa sau bao nhiêu giây (mặc định 60 giây), có ghi màn hình không.

# Phần 2 – Điều hành một trận đấu

Phần này đi theo đúng thứ tự trọng tài làm tại bàn trọng tài. Mọi thao tác đều có ở màn hình **Bàn trọng tài**, các nút chỉ sáng khi được phép bấm ở bước hiện tại.

```flow
# Sơ đồ 3 – Toàn cảnh một trận đấu
(Trận đã có trong lịch)
[Trọng tài] Chuẩn bị trận: bên sân, đội hình ván 1 (mục 2.1)
[Đội] Vào phòng trận, ký chọn sân ván 1; trọng tài khóa lựa chọn
[Trọng tài] Chuẩn bị bắt đầu, rồi Bắt đầu trận (mục 2.2)
[Trọng tài] Nhập và lưu cấm chọn (mục 2.3)
[Đội] Thi đấu ván trong game
[Trọng tài] Kết thúc ván: đội thắng, thống kê, ảnh kết quả (mục 2.4)
? Đã có đội đủ số ván thắng?
  Chưa: [Đội] Xác nhận bên sân, đội hình cho ván sau (mục 2.5) -> ↺ Quay lại bước nhập cấm chọn
  Đủ: [Trọng tài] Kết thúc trận (mục 2.10)
[Hệ thống] Chốt tỉ số, cập nhật xếp hạng và nhánh đấu, đăng xuất hai đội, báo OBS
[Trọng tài] In biên bản trận đấu (mục 2.11)
(Hết trận)
@ Trọng tài: Điều hành cả trận tại bàn trọng tài: chuẩn bị, bắt đầu, nhập cấm chọn, kết thúc ván, kết thúc trận, in biên bản
@ Đội: Vào phòng trận, ký chọn sân, thi đấu, xác nhận bên sân và đội hình giữa các ván
@ Hệ thống: Mở cửa sổ xác nhận và đếm giờ, chốt tỉ số, cập nhật xếp hạng và nhánh đấu, đăng xuất hai đội khi hết trận
@ OBS: Xem trực tiếp trận; nhận thông báo bắt đầu trận, đổi bên, thay người, kết thúc trận để lên hình
@ App: Trên máy phòng chiến thuật: nhắc và khóa máy khi đội chậm thao tác, ghi màn hình lúc đội xác nhận
```

## 2.1. Chuẩn bị trận

Trọng tài chọn trận trong danh sách và bấm **Chuẩn bị**: chọn bên sân ván 1 (Xanh / Đỏ) và đội hình 5 người của mỗi đội. Có thể chuẩn bị trận tiếp theo **ngay cả khi trận khác còn đang đấu**. Nhờ vậy hai đội của trận sau vào phòng sớm, ký chọn sân và kiểm tra đội hình trong lúc chờ.

Sau khi chuẩn bị, trận ở trạng thái **Đã chuẩn bị**:

- Tài khoản hai đội đăng nhập là **tự vào phòng trận**, không phải tìm.
- Bàn trọng tài hiện trạng thái kết nối của từng đội (đang trực tuyến hay mất kết nối) và trạng thái app trên từng máy.
- Hai đội **ký chọn sân ván 1** ngay tại bàn trọng tài.
- Trọng tài bấm **Xác nhận & khóa lựa chọn** để chốt bên sân và đội hình ván 1. Sau khi khóa thì không ký lại được; nếu cần sửa, trọng tài bấm **Mở khóa lựa chọn** và ghi lý do.

## 2.2. Chuẩn bị bắt đầu và bắt đầu trận

Tại một thời điểm chỉ có **một trận được đấu**. Nút **Chuẩn bị bắt đầu** chỉ bấm được khi trận trước đã kết thúc. Nếu chưa khóa lựa chọn ván 1, bước này tự khóa luôn. Trận chuyển sang **Chờ các đội**.

Khi cả hai đội đã vào phòng, trọng tài bấm **Bắt đầu**. Nếu một đội chưa vào (máy hỏng, đội đến muộn mà BTC vẫn cho đấu), trọng tài dùng **Bắt đầu bắt buộc** và phải ghi lý do.

Lúc bắt đầu, OBS nhận thông báo "Trận … đã bắt đầu · Ván 1 – Xanh: …, Đỏ: …".

```flow
# Sơ đồ 4 – Chuẩn bị và bắt đầu trận
[Trọng tài] Bấm Chuẩn bị: chọn bên sân, đội hình ván 1 (làm được cả khi trận trước còn đấu)
[Đội] Đăng nhập trên máy đã đăng ký, tự vào phòng trận
[Đội] Ký chọn sân ván 1 tại bàn trọng tài
[Trọng tài] Xác nhận & khóa lựa chọn (cần sửa thì Mở khóa, ghi lý do)
[Trọng tài] Trận trước kết thúc thì bấm Chuẩn bị bắt đầu; trận chuyển sang "Chờ các đội"
? Cả hai đội đã vào phòng?
  Đã vào: [Trọng tài] Bắt đầu
  Chưa vào, BTC vẫn cho đấu: [Trọng tài] Bắt đầu bắt buộc, ghi lý do
[OBS] Nhận thông báo trận bắt đầu, bên sân ván 1
(Vào cấm chọn ván 1)
@ Trọng tài: Chuẩn bị trận, khóa lựa chọn ván 1, bấm Chuẩn bị bắt đầu và Bắt đầu (hoặc Bắt đầu bắt buộc)
@ Đội: Đăng nhập trên máy đã đăng ký, vào phòng trận, ký chọn sân ván 1
@ Hệ thống: Chỉ cho một trận đấu tại một thời điểm, tự đưa đội vào đúng phòng, báo kết nối của từng đội cho trọng tài
@ OBS: Nhận thông báo trận bắt đầu và bên sân ván 1
```

## 2.3. Cấm chọn (Ban/Pick)

Trọng tài nhập cấm chọn tại bàn: nhập lần lượt theo thứ tự luật, hoặc nhập thẳng vào ô bất kỳ. Với mỗi lượt chọn có thể gắn tuyển thủ dùng tướng đó.

- Hai đội và OBS thấy từng tướng **ngay khi trọng tài nhập**, không cần tải lại trang.
- Ở chế độ *Chặt chẽ*, hệ thống chặn và báo lý do khi chọn tướng đã bị cấm hoặc đã chọn trong ván, tướng bị tắt, hoặc tướng đội đó đã dùng ở ván trước (Global Ban/Pick).
- Khung Global Ban/Pick trên màn hình xếp các tướng đã dùng **theo đường** (Tà Thần, Rừng, Giữa, Rồng, Trợ thủ), mỗi ván một hàng, nên trọng tài và đội nhìn là biết tướng nào đã bị khóa.
- Lượt **cấm** được để trống (nghĩa là không cấm); lượt **chọn** phải đủ mới lưu được.
- Bấm **Lưu cấm chọn** để chốt. Sau khi lưu, muốn sửa phải qua yêu cầu thay đổi (mục 3.2), trừ khi đấu lại ván (mục 2.8).

```flow
# Sơ đồ 5 – Nhập cấm chọn một ván
[Trọng tài] Nhập từng lượt cấm / chọn tại bàn trọng tài
[Hệ thống] Kiểm tra luật: tướng đã cấm, đã chọn trong ván, bị tắt, Global Ban/Pick
? Lượt vừa nhập có đúng luật?
  Đúng luật: [Hệ thống] Hiện ngay cho hai đội và OBS
  Sai luật, chế độ Chặt chẽ: [Hệ thống] Chặn, báo lý do -> ↺ Trọng tài nhập lại lượt đó
  Sai luật, chế độ Chỉ cảnh báo: [Hệ thống] Vẫn ghi nhận, hiện cảnh báo, tự ghi một vi phạm để xem xét
[Trọng tài] Đủ 10 lượt chọn thì bấm Lưu cấm chọn
? Ván có cấm chọn ẩn (Ultimate Battle)?
  Không: [Hệ thống] Cấm chọn đã công khai ngay từ đầu
  Có: [Hệ thống] Chỉ công khai khi đồng hồ đã hết và trọng tài đã lưu
(Thi đấu ván)
@ Trọng tài: Nhập từng lượt cấm chọn, lưu khi đủ lượt chọn; điều khiển đồng hồ khi có cấm chọn ẩn
@ Hệ thống: Kiểm tra luật từng lượt, chặn hoặc cảnh báo, tự ghi vi phạm, giữ cấm chọn ẩn tới đúng lúc công khai
@ Đội: Xem cấm chọn trực tiếp trên màn hình phòng chiến thuật (trừ phần đang ẩn với đối thủ)
@ OBS: Xem cấm chọn trực tiếp để lên hình
```

**Cấm chọn ẩn (Ultimate Battle)**: khi luật bật cho ván quyết định, hai đội chọn tướng trong một khoảng thời gian (mặc định 60 giây) và trọng tài nhập lựa chọn như bình thường, nhưng OBS và đội đối thủ **không thấy**. Cấm chọn chỉ được công khai khi **đồng hồ đã hết và trọng tài đã lưu cấm chọn**; thiếu một trong hai điều kiện thì vẫn ẩn. Đã công khai thì không ẩn lại được. Trọng tài tạm dừng, tiếp tục, gia hạn được đồng hồ này.

Trọng tài có thể **ẩn hoặc hiện** từng khung trên màn hình của đội (Global Ban/Pick, bảng các ván, cấm chọn trực tiếp). Việc này chỉ đổi phần hiển thị, luật không đổi; OBS và trọng tài vẫn thấy đủ.

## 2.4. Kết thúc ván

Trọng tài bấm **Kết thúc ván**, chọn đội thắng, nhập thời lượng và các thống kê mà luật bắt buộc. Có ba cách nhập thống kê:

1. Gõ tay vào bảng (giết / chết / hỗ trợ từng tuyển thủ, MVP, số trụ, rồng, Tà Thần…).
2. **Dán từ bảng tính**: chép các dòng trong sheet thống kê rồi dán vào, hệ thống tự điền đúng ô, cả đội thắng.
3. **Nhập tệp kết quả của game**: chọn tệp kết quả mà game xuất ra. Hệ thống ghép đội và tuyển thủ trong tệp với trận (gợi ý theo tên, lần sau tự nhớ), điền toàn bộ chỉ số chi tiết (sát thương, vàng, hồi máu…) và **cảnh báo nếu tướng trong tệp khác với cấm chọn đã nhập**.

Mỗi ván đính kèm được tối đa **10 ảnh kết quả**: chọn tệp, kéo thả hoặc dán thẳng (Ctrl+V). Ảnh kết quả và bằng chứng chỉ trọng tài và nhân sự kỷ luật xem được.

Thống kê để trống khác với số 0: để trống nghĩa là "chưa nhập". Nếu kết thúc ván mà chưa kịp nhập, trọng tài **bổ sung hoặc sửa thống kê** sau, kể cả khi trận đã xong (phải ghi lý do). Việc này **không đổi được đội thắng**; muốn đổi kết quả phải gửi yêu cầu thay đổi.

## 2.5. Xác nhận bên sân và đội hình giữa các ván

Kết thúc một ván (chưa đủ số ván thắng), hệ thống tự mở **cửa sổ xác nhận** cho ván sau, có đồng hồ đếm ngược giống nhau trên mọi máy.

- **Đội thua** ván trước được chọn bên sân (đổi hoặc giữ nguyên).
- **Cả hai đội** chọn đội hình, có thể thay người. Người đang đá giữ nguyên vị trí (không tự đổi chỗ cho nhau); người đã bị thay ra có thể quay lại ở vị trí bất kỳ.
- Đội bấm **Lưu lựa chọn** bao nhiêu lần cũng được, rồi **Xác nhận** (nhập mật khẩu và ký nếu luật yêu cầu).
- **Đội kia không thấy lựa chọn của đối thủ khi đối thủ chưa xác nhận.** Xác nhận xong thì lựa chọn mới hiện cho đối thủ, trọng tài và OBS.
- Khi một đội đổi bên sân hoặc thay người, **đội còn lại và OBS** nhận thông báo (ví dụ: "PHX thay người · Ván 2 – SP · VÀO B · RA A") và phải bấm **Đã nhận thông tin**. Trọng tài theo dõi ai đã nhận, ai chưa ở khung "Xác nhận đã nhận thông tin". Việc nhận thông tin không chặn trận.
- Cả hai đội xác nhận xong thì cửa sổ đóng ngay và ván sau sẵn sàng với bên sân, đội hình mới.

Trong lúc chờ, trọng tài điều khiển đồng hồ: **tạm dừng, tiếp tục, đặt lại, gia hạn, kết thúc sớm**. Mỗi thao tác phải ghi lý do. Hết giờ mà đội chưa xác nhận thì xem mục "Hết giờ xác nhận" trong tài liệu tình huống đặc biệt.

## 2.6. Trọng tài hỗ trợ đội (trước khi đội xác nhận)

Đội gặp khó (máy lỗi, không thao tác được) mà cửa sổ xác nhận còn mở và đội **chưa xác nhận**: trọng tài **Hỗ trợ** bằng cách nhập bên sân / đội hình thay đội, kèm lý do. Lựa chọn có hiệu lực ngay như đội tự xác nhận, đối thủ vẫn nhận thông báo đổi bên / thay người như bình thường. Trên biên bản, lựa chọn đó được ghi chú "(Referee)".

```flow
# Sơ đồ 6 – Xác nhận bên sân và đội hình giữa các ván
(Ván trước kết thúc, chưa đội nào đủ số ván thắng)
[Hệ thống] Mở cửa sổ xác nhận, đếm ngược giống nhau trên mọi máy (mặc định 120 giây)
[Đội] Đội thua chọn bên sân; cả hai đội chọn đội hình, bấm Lưu lựa chọn
? Mỗi đội xác nhận thế nào?
  Đội tự xác nhận: [Đội] Nhập mật khẩu, ký nếu luật yêu cầu, bấm Xác nhận
  Đội gặp sự cố: [Trọng tài] Hỗ trợ: nhập thay đội, ghi lý do; biên bản ghi "(Referee)"
  Hết giờ: [Hệ thống] Giữ bên sân, đội hình của ván trước; biên bản ghi "(Time out)"
[Hệ thống] Lựa chọn mới hiện cho đối thủ, trọng tài và OBS
? Có đổi bên sân hoặc thay người?
  Có: [Đội còn lại] Đội còn lại và OBS nhận thông báo, bấm "Đã nhận thông tin" (không chặn trận)
  Không: [Hệ thống] Không phát thông báo
(Ván sau sẵn sàng, vào cấm chọn)
@ Đội: Đội thua chọn bên sân; cả hai đội chọn đội hình, lưu và xác nhận (mật khẩu, chữ ký nếu luật yêu cầu)
@ Đội còn lại: Nhận thông báo khi đối thủ đổi bên hoặc thay người, bấm "Đã nhận thông tin"
@ Trọng tài: Điều khiển đồng hồ (tạm dừng, gia hạn…), hỗ trợ đội gặp sự cố, theo dõi ai đã nhận thông tin
@ Hệ thống: Mở cửa sổ, đếm giờ, giấu lựa chọn tới khi đội xác nhận, kiểm tra luật thay người, xử lý hết giờ
@ OBS: Nhận thông báo đổi bên / thay người, bấm "Đã nhận thông tin"
@ App: Nhắc và khóa máy đội chậm xác nhận, ghi màn hình lúc đội xác nhận
```

## 2.7. Trọng tài điều chỉnh (sau khi đội đã xác nhận)

Đội đã xác nhận rồi mới phát hiện sai (ví dụ tuyển thủ bị chấn thương, BTC quyết định đổi bên): trọng tài tạo **Điều chỉnh** cho đúng đội đó, ghi rõ bên sân / đội hình mới và lý do.

- **Chính đội được điều chỉnh** nhận đề xuất (so sánh "hiện tại" với "đề xuất") và bấm **Chấp nhận** hoặc **Từ chối** trong thời hạn (mặc định 60 giây, có thể yêu cầu mật khẩu).
- **Đội còn lại** chỉ thấy trạng thái "đang chờ đội kia trả lời". Nếu đề xuất được chấp nhận, đội này nhận thông báo đổi bên / thay người và bấm "Đã nhận thông tin" như bình thường.
- Đội từ chối hoặc hết giờ thì **không có gì thay đổi**; dữ liệu đã xác nhận được giữ nguyên.
- **Trưởng trọng tài và Admin** có thêm lựa chọn **Áp dụng ngay**: thay đổi có hiệu lực lập tức, không chờ đội đồng ý. Hai đội và OBS vẫn được thông báo, đội còn lại vẫn phải xác nhận đã nhận.
- Trong lúc có một đề xuất đang chờ, trọng tài không mở được ván tiếp theo.

```flow
# Sơ đồ 7 – Trọng tài điều chỉnh sau khi đội đã xác nhận
[Trọng tài] Tạo Điều chỉnh cho đúng đội cần sửa: bên sân / đội hình mới và lý do
[Đội] Đội được điều chỉnh xem "hiện tại" và "đề xuất"; đội còn lại chỉ thấy "đang chờ đội kia trả lời"
? Đề xuất được xử lý thế nào?
  Đội chấp nhận: [Hệ thống] Áp dụng thay đổi
  Đội từ chối: (Không thay đổi gì)
  Hết thời hạn: (Tự hủy, không thay đổi gì)
  Áp dụng ngay: [Trưởng trọng tài] Áp dụng lập tức, không chờ đội trả lời
[Đội còn lại] Đội còn lại và OBS nhận thông báo đổi bên / thay người, bấm "Đã nhận thông tin"
(Mở được ván tiếp theo)
@ Trọng tài: Tạo đề xuất điều chỉnh cho đúng đội cần sửa, kèm lý do
@ Đội: Đội được điều chỉnh xem đề xuất, bấm Chấp nhận hoặc Từ chối trong thời hạn
@ Trưởng trọng tài: Khi cần, Áp dụng ngay mà không chờ đội trả lời (Admin cũng làm được)
@ Đội còn lại: Chỉ xem trạng thái; khi thay đổi có hiệu lực thì bấm "Đã nhận thông tin"
@ Hệ thống: Đếm thời hạn, tự hủy đề xuất hết hạn, không áp dụng nếu dữ liệu đã đổi, không cho mở ván sau khi còn đề xuất chờ
@ OBS: Nhận thông báo đổi bên / thay người khi thay đổi có hiệu lực
```

## 2.8. Đấu lại ván (Remake)

Có ba kiểu đấu lại:

| Kiểu | Giữ lại | Làm lại |
|---|---|---|
| Giữ nguyên cấm chọn | Bên sân, đội hình, cấm chọn | Chỉ đấu lại |
| Cấm chọn lại | Bên sân, đội hình | Cấm chọn |
| Làm lại toàn bộ | – | Bên sân, đội hình, cấm chọn (trọng tài nhập theo quyết định của BTC) |

Ván đang đấu thì trọng tài tự đấu lại, ghi lý do. Ván **đã kết thúc** thì phải qua yêu cầu thay đổi và được duyệt. Lượt đấu bị hủy không bị xóa mà được lưu lại toàn bộ (cấm chọn, đội hình, sự cố). Lượt đó không tính vào tỉ số, Global Ban/Pick, thống kê xếp hạng hay số lần thay người. Số thứ tự ván không tăng.

## 2.9. Máy phòng chiến thuật: nhắc, khóa máy, ghi màn hình

Khi đội có việc phải làm (xác nhận bên sân / đội hình, trả lời đề xuất của trọng tài, xác nhận đã đọc thông báo), app AMOS Team Desktop trên máy của đội:

1. **Bật cửa sổ lên** dù đang thu nhỏ hay ẩn, hiện dải vàng nhắc việc cần làm, thời gian còn lại và còn bao lâu nữa thì khóa máy. Đội vẫn thu nhỏ được; khi đó biểu tượng nhấp nháy và có nhắc lại mỗi 30 giây.
2. **Khóa máy** nếu sau thời gian cài đặt (mặc định 60 giây kể từ lúc phát sinh việc) đội vẫn chưa làm. Màn hình AMOS phủ kín, đè lên mọi cửa sổ khác (kể cả video toàn màn hình), các phím thoát (Windows, Alt+Tab, Alt+F4…) bị chặn.
3. Làm xong thì máy **tự mở khóa** và cửa sổ trở về như cũ.

Tại bàn trọng tài thấy trạng thái app trên từng máy (đang khóa, đang nhắc, đang hiện, thu nhỏ, ẩn). Trọng tài có thể **Mở khóa** (việc hiện tại không khóa máy nữa) hoặc **Ẩn cửa sổ**. Khi khẩn cấp, tại máy, trọng tài nhấn **Ctrl+Shift+F12** và nhập PIN để mở khóa.

```flow
# Sơ đồ 8 – Máy phòng chiến thuật nhắc và khóa máy
(Đội có việc phải làm: xác nhận, trả lời đề xuất, đọc thông báo)
[App] Bật cửa sổ lên, hiện dải vàng nhắc việc; bắt đầu ghi màn hình nếu là xác nhận hoặc trả lời đề xuất
? Đội làm xong trong thời gian cài đặt (mặc định 60 giây)?
  Kịp: [App] Tắt nhắc, cửa sổ về như cũ
  Không kịp: [App] Khóa máy: màn hình AMOS phủ kín, chặn phím thoát -> [Đội] Làm xong việc -> [App] Tự mở khóa
  Cần mở cho đội: [Trọng tài] Mở khóa từ bàn trọng tài, hoặc Ctrl+Shift+F12 và PIN tại máy
[App] Ghi màn hình thêm 8 giây rồi dừng; bản ghi lưu trên máy 30 ngày
(Xong)
@ App: Bật cửa sổ, nhắc, khóa máy, tự mở khóa, ghi màn hình làm bằng chứng
@ Đội: Làm việc được nhắc: xác nhận, trả lời đề xuất, đọc thông báo
@ Trọng tài: Theo dõi app từng máy tại bàn trọng tài; mở khóa từ xa hoặc bằng PIN tại máy; xem lại bản ghi khi có khiếu nại
@ Hệ thống: Cho app biết đội đang có việc gì, còn bao lâu; nhận lệnh mở khóa từ bàn trọng tài
```

**Ghi màn hình**: khi đội phải xác nhận bên sân / đội hình hoặc trả lời đề xuất của trọng tài, app ghi lại toàn bộ màn hình chính của máy cho tới 8 giây sau khi đội làm xong. Trên mỗi khung hình có tên máy, trận, ván, đội và giờ. Bản ghi lưu ngay trên máy (không gửi lên mạng), tự xóa sau 30 ngày. Trọng tài xem lại bằng cách đăng nhập tài khoản trọng tài trong menu của app; app báo nếu tệp bị sửa sau khi ghi. Đây là bằng chứng khi đội khiếu nại "không bấm" hay "bấm nhầm".

## 2.10. Kết thúc trận

Khi một đội đủ số ván thắng, trọng tài bấm **Kết thúc trận**:

- Tỉ số chính thức được chốt, bảng xếp hạng và nhánh đấu tự cập nhật (đội thắng được đưa sang trận kế tiếp).
- Tài khoản hai đội **tự đăng xuất trên mọi máy**, trận sau dùng lại máy được ngay.
- OBS nhận thông báo kết thúc trận kèm tên đội và tỉ số.

## 2.11. Biên bản trận đấu

Sau khi trận kết thúc, trọng tài mở **Biên bản trận đấu** để in hoặc tải PDF. Biên bản theo mẫu của BTC (tiếng Anh, khổ A4), gồm:

- **Match Report** của từng đội: ngày giờ, giải, giai đoạn, BO, bên sân, cấm chọn, thắng thua từng ván, sự cố kỹ thuật, vi phạm và xử phạt, tỉ số, chữ ký chọn sân đã ký;
- **Replacement Report** cho đội có thay người: ai ra, ai vào ở ván nào.

Số cột ván tự theo BO của trận. Ảnh đầu biên bản, tên giải và ghi chú được cài theo giải. Lựa chọn do trọng tài nhập thay ghi "(Referee)", lựa chọn do hết giờ ghi "(Time out)".

# Phần 3 – Sau trận và quản lý giải

## 3.1. Thông báo và xác nhận đã nhận

Hệ thống gửi thông báo theo thời gian thực cho đúng người cần biết. Những thông báo quan trọng (đổi bên sân, thay người, kết quả bị sửa…) yêu cầu người nhận bấm **Đã nhận thông tin**; trọng tài xem được từng tài khoản đã nhận hay chưa. OBS chỉ nhận 4 loại cần cho phát sóng để màn hình gọn; các thông báo khác vẫn đến đội và trọng tài.

## 3.2. Yêu cầu thay đổi và phê duyệt

Dữ liệu đã chốt (cấm chọn đã lưu, bên sân / đội hình của ván đã qua, kết quả ván, kết quả trận, đấu lại ván đã kết thúc, quyết định xử phạt) thì **trọng tài không tự sửa** được. Trọng tài gửi **yêu cầu thay đổi**: nêu dữ liệu cũ, dữ liệu đề xuất, lý do, kèm bằng chứng nếu có.

- **Một** người là Trưởng trọng tài hoặc Admin duyệt là đủ. Từ chối thì phải ghi lý do.
- Trước khi áp dụng, hệ thống kiểm tra dữ liệu còn đúng như lúc gửi yêu cầu hay không. Nếu có người đã sửa trong lúc chờ, yêu cầu không được áp dụng chồng lên.
- Nếu thay đổi ảnh hưởng tới tỉ số, bảng xếp hạng hay nhánh đấu, hệ thống cảnh báo trước những phần bị ảnh hưởng và không tự ghi đè các trận đã đấu sau đó.
- Trưởng trọng tài và Admin được sửa trực tiếp, nhưng vẫn phải ghi lý do và vẫn được ghi nhật ký.

Trang **Phê duyệt** liệt kê các yêu cầu, ai gửi, ai duyệt, trạng thái.

```flow
# Sơ đồ 9 – Sửa dữ liệu đã chốt qua yêu cầu thay đổi
[Trọng tài] Gửi yêu cầu thay đổi: dữ liệu cũ, dữ liệu đề xuất, lý do, bằng chứng
[Hệ thống] Cảnh báo trước phần bị ảnh hưởng: tỉ số, bảng xếp hạng, nhánh đấu
? Trưởng trọng tài hoặc Admin quyết định
  Từ chối: [Trưởng trọng tài] Ghi lý do từ chối -> (Dữ liệu giữ nguyên)
  Duyệt: [Hệ thống] Kiểm tra dữ liệu còn đúng như lúc gửi yêu cầu không
? Trong lúc chờ duyệt, có ai sửa dữ liệu đó không?
  Không: [Hệ thống] Áp dụng, tính lại xếp hạng, ghi nhật ký, báo OBS nếu cần
  Có: (Áp dụng không thành công; gửi lại yêu cầu theo dữ liệu mới)
(Xong)
@ Trọng tài: Gửi yêu cầu thay đổi kèm lý do và bằng chứng
@ Trưởng trọng tài: Duyệt hoặc từ chối (Admin cũng duyệt được); một người duyệt là đủ
@ Hệ thống: Cảnh báo phần bị ảnh hưởng, kiểm tra dữ liệu chưa bị sửa, áp dụng, tính lại xếp hạng, ghi nhật ký
@ OBS: Nhận thông báo khi kết quả đã lên sóng bị sửa
```

## 3.3. Sự cố, vi phạm và xử phạt

- **Sự cố** (lỗi kỹ thuật, mất mạng, thiết bị…) ghi theo trận / ván, kèm ảnh bằng chứng.
- **Vi phạm** ghi tên đội / tuyển thủ, mô tả, bằng chứng.
- **Xử phạt** có đủ các hình thức theo điều lệ: cảnh cáo, cảnh cáo chính thức, phạt tiền, tước lượt cấm, tước quyền chọn bên, hạn chế thay người, xử thua ván, xử thua trận, bỏ cuộc, không tham gia (walkover), đình chỉ tuyển thủ, đình chỉ đội, trừ điểm xếp hạng, khấu trừ tiền thưởng, truất quyền thi đấu.
- Trọng tài ghi vi phạm và cảnh cáo thông thường trực tiếp. Các hình thức khác trọng tài **đề xuất**, Trưởng trọng tài hoặc Admin ban hành, duyệt, sửa hay thu hồi (thu hồi phải có lý do).
- Hình thức nào có tác động thì hệ thống tự áp dụng: xử thua ván / trận đổi tỉ số chính thức, tước lượt cấm làm bớt ô cấm, hạn chế thay người chặn thay người vượt mức, đình chỉ chặn tuyển thủ vào đội hình. Phạt tiền và khấu trừ tiền thưởng chỉ ghi nhận quyết định.
- **Kết quả thực tế** và **kết quả chính thức** được lưu riêng. Ví dụ đội A đang dẫn 2–1 trong BO5 nhưng bị xử thua trận: kết quả thực tế vẫn là 2–1, kết quả chính thức là 0–3. Bảng xếp hạng dùng kết quả chính thức, lịch sử các ván vẫn còn nguyên.
- Thu hồi một quyết định xử thua thì kết quả được trả lại như trước.
- Với **truất quyền thi đấu**, Trưởng trọng tài chọn một trong bốn cách xử lý các trận liên quan và được **xem trước tác động** lên bảng xếp hạng, nhánh đấu trước khi áp dụng.

```flow
# Sơ đồ 10 – Ghi nhận vi phạm và xử phạt
[Trọng tài] Ghi sự cố / vi phạm theo trận, ván, kèm ảnh bằng chứng
? Mức xử lý
  Cảnh cáo thông thường: [Trọng tài] Ban hành trực tiếp
  Hình thức nặng hơn: [Trọng tài] Đề xuất xử phạt -> [Trưởng trọng tài] Xem xét, ban hành hoặc từ chối
[Hệ thống] Tự áp dụng tác động: đổi tỉ số chính thức, bớt ô cấm, chặn thay người, chặn tuyển thủ bị đình chỉ…
[Hệ thống] Tính lại bảng xếp hạng theo kết quả chính thức; kết quả thực tế và lịch sử các ván giữ nguyên
(Thu hồi quyết định thì kết quả trở lại như trước)
@ Trọng tài: Ghi sự cố, vi phạm, bằng chứng; ban hành cảnh cáo thông thường; đề xuất hình thức nặng hơn
@ Trưởng trọng tài: Xem xét, ban hành, sửa hoặc thu hồi quyết định xử phạt (Admin cũng làm được)
@ Hệ thống: Tự áp dụng tác động của án phạt, giữ riêng kết quả thực tế và kết quả chính thức, tính lại bảng xếp hạng
```

## 3.4. Bảng xếp hạng

Bảng xếp hạng tính tự động từ kết quả chính thức: số trận, thắng, thua, ván thắng, ván thua, hiệu số ván, điểm xếp hạng, số trụ phá / mất và hiệu số trụ. Khi bằng điểm, hệ thống xét các tiêu chí phụ theo thứ tự đã cấu hình (mặc định: số trận thắng, điểm, hiệu số ván, đối đầu, trận phụ). Khi nhiều đội cùng bằng, hệ thống chỉ xét các trận giữa nhóm đội đó.

Trưởng trọng tài có thể **xếp hạng thủ công** khi điều lệ yêu cầu (ví dụ bốc thăm), có lý do và lịch sử. Điểm trừ do xử phạt và điểm điều chỉnh tay được lưu riêng, không làm thay đổi kết quả trận.

## 3.5. Nhật ký kiểm toán

Mọi thao tác quan trọng đều được ghi lại: chuẩn bị, bắt đầu, bắt đầu bắt buộc, lưu cấm chọn, xác nhận của đội, hỗ trợ, điều chỉnh, thao tác đồng hồ, kết thúc ván / trận, sửa thống kê, đấu lại, xử phạt, phê duyệt, mở khóa máy, đặt lại trận… Mỗi dòng có người làm, thời điểm, lý do, giá trị trước và sau. Admin và Trưởng trọng tài lọc theo trận, theo người thao tác. Nhật ký chỉ thêm, không sửa, không xóa được.

## 3.6. Phiên đăng nhập và thiết bị

Admin xem ai đang đăng nhập ở đâu và có thể **buộc đăng xuất** bất kỳ phiên nào; phiên bị buộc đăng xuất mất quyền ngay lập tức. Thiết bị đăng ký được xem, khóa hoặc gỡ bất cứ lúc nào.

# Phần 4 – Vận hành hệ thống

- **Máy chủ tại sân**: hệ thống chạy trên một máy chủ đặt tại sân đấu, nối mạng nội bộ. Mất Internet thì trận vẫn chạy bình thường.
- **Đồng bộ lên Cloud** (khi có Internet): dữ liệu tại sân được đẩy lên máy chủ Cloud. Trước sự kiện, Admin "nhận" giải về máy tại sân. Trong lúc đó Cloud chỉ cho xem, không cho sửa giải này, nên không bao giờ có hai nơi cùng sửa một trận. Nếu có xung đột ở dữ liệu dùng chung (tài khoản, đội…), hệ thống **không tự ghi đè** mà để Admin chọn giữ bản nào.
- **OBS từ xa** xem qua Cloud. Nếu máy tại sân mất kết nối quá 20 giây, màn hình OBS báo "dữ liệu có thể chưa mới nhất".
- **Giám sát**: có bảng theo dõi (Grafana) cho máy chủ UAT: tình trạng các dịch vụ, tải máy, cơ sở dữ liệu, lỗi phát sinh, số trận đang đấu và số người đang trực tuyến.
- **Sao lưu**: trước mỗi đợt thử nghiệm có thể chụp một bản sao lưu cơ sở dữ liệu UAT để khôi phục khi cần.
- **Đặt lại trận** (chỉ bật trên môi trường thử nghiệm): đưa một trận về như mới tạo để tập dượt. Bắt buộc gõ lại mã trận và ghi lý do. Không làm được với trận đã có sự cố, vi phạm, xử phạt, hoặc trận nhánh đấu đã đưa đội sang trận sau.

# Phần 5 – Những điều hệ thống chưa làm hoặc không thể làm

- **Ctrl+Alt+Del** trên máy phòng chiến thuật không chặn được (Windows không cho phần mềm nào chặn). Khi máy đang khóa mà đội bấm tổ hợp này, trọng tài cần nhắc nhở trực tiếp; bản ghi màn hình vẫn lưu lại.
- Chưa có quy trình **kháng nghị** riêng cho đội trên hệ thống; khiếu nại xử lý theo kênh của BTC, trọng tài ghi nhận bằng sự cố / yêu cầu thay đổi.
- **Phạt tiền, khấu trừ tiền thưởng** chỉ ghi nhận quyết định, không kết nối thanh toán.
- **Bản ghi màn hình** nằm trên từng máy phòng chiến thuật, không tự gửi về máy chủ.
- Thông tin đội nhập trên app (mật khẩu, chữ ký) chỉ chống được thao tác nhầm hoặc "người khác bấm hộ" ở mức hợp lý; nếu ai đó biết mật khẩu đội và đứng tại máy đã đăng ký thì hệ thống coi là đội.

# Lịch sử phiên bản tài liệu

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.0 | 05/12/2026 | Bản đầu tiên, mô tả hệ thống trên UAT ngày 05/12/2026 (gồm luồng điều chỉnh mới: đội được điều chỉnh tự trả lời, đội còn lại xác nhận đã nhận). |
| 1.1 | 06/12/2026 | Thêm 9 sơ đồ luồng: chuẩn bị giải, toàn cảnh một trận, chuẩn bị và bắt đầu trận, cấm chọn, xác nhận giữa các ván, điều chỉnh, nhắc và khóa máy, yêu cầu thay đổi, xử phạt. |
| 1.2 | 06/12/2026 | Thêm mục Các thành phần của hệ thống và sơ đồ thông tin đi qua các thành phần; mỗi sơ đồ có bảng thành phần tham gia và việc từng thành phần làm. |
