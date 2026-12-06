---
title: Hệ thống AMOS – Các tình huống đặc biệt và cách xử lý
subtitle: Tài liệu tra cứu cho trọng tài tại sân
doc_id: AMOS-GT-02
version: 1.0
date: 2026-12-05
audience: Trưởng trọng tài, trọng tài
---

# Cách đọc tài liệu này

Tài liệu gom các tình huống "không như kế hoạch" có thể gặp khi điều hành giải: mạng chập chờn, đội bấm nhầm, hết giờ, hai người cùng thao tác, sai sót phát hiện muộn… Mỗi bảng ứng với một giai đoạn công việc. Mỗi dòng có ba cột:

- **Tình huống**: chuyện gì xảy ra.
- **Hệ thống xử lý**: phần mềm tự làm gì, hoặc chặn gì.
- **Trọng tài cần làm**: việc của người điều hành (nếu có).

Tài liệu đi kèm *"Các chức năng và luồng điều hành hiện có"* (AMOS-GT-01). Các tên nút và màn hình trong bảng được giải thích ở tài liệu đó.

Một nguyên tắc chung giúp trả lời phần lớn các câu hỏi: **dữ liệu nằm ở máy chủ, không nằm ở máy người dùng**. Máy nào mất mạng, tải lại trang hay khởi động lại thì khi vào lại sẽ thấy đúng trạng thái hiện tại; không có chuyện "máy này lưu khác máy kia".

# 1. Đăng nhập, tài khoản, thiết bị

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Đội đăng nhập từ điện thoại hoặc máy chưa đăng ký | Từ chối đăng nhập. Tài khoản đội chỉ dùng được trên máy phòng chiến thuật đã đăng ký. | Nếu máy phòng chiến thuật hỏng: đăng ký máy dự phòng (Admin hoặc người có quyền quản lý thiết bị). |
| Nhập sai mật khẩu nhiều lần liên tiếp | Sau khoảng 10 lần trong một phút, hệ thống tạm chặn đăng nhập từ máy / tài khoản đó trong ít phút để chống dò mật khẩu. | Chờ một phút rồi thử lại; kiểm tra lại mật khẩu. |
| Cần đá một người ra khỏi hệ thống ngay (lộ mật khẩu, nhầm tài khoản) | Admin **buộc đăng xuất** phiên đó. Phiên mất quyền ngay, mọi thao tác sau đó bị từ chối. | Báo Admin; đổi mật khẩu nếu nghi bị lộ. |
| Trận kết thúc mà đội vẫn ngồi ở máy | Tài khoản hai đội tự đăng xuất trên mọi máy khi trận kết thúc. | Không cần làm gì; đội của trận sau đăng nhập lại trên máy đó. |
| Đội mở trang trên hai máy cùng lúc | Hai máy thấy cùng dữ liệu. Lựa chọn đã lưu ở máy này hiện ở máy kia. | Không cần làm gì. |
| Trọng tài không thấy nút điều hành của một trận | Trọng tài chỉ điều hành được trận của giải mình được phân công. | Nhờ Trưởng trọng tài phân công giải. |

# 2. Chuẩn bị và bắt đầu trận

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Muốn chuẩn bị trận sau khi trận trước chưa xong | Cho phép. Hai đội trận sau vào phòng, ký chọn sân ván 1, trọng tài khóa lựa chọn trong lúc trận trước vẫn đấu. | Chuẩn bị sớm để tiết kiệm thời gian. |
| Bấm **Chuẩn bị bắt đầu** khi trận khác chưa kết thúc | Chặn, báo đang có trận khác diễn ra. Mỗi lúc chỉ một trận được đấu. | Kết thúc trận trước rồi bấm lại. |
| Một đội được xếp vào hai trận chưa đấu xong | Không cho chuẩn bị trận thứ hai của đội đó khi trận thứ nhất còn mở. | Kiểm tra lại lịch; kết thúc hoặc hủy trận còn mở. |
| Đã khóa lựa chọn ván 1 rồi mới phát hiện ghi sai đội hình | Không ký lại được khi đã khóa. | Bấm **Mở khóa lựa chọn**, ghi lý do, sửa và cho đội ký lại, rồi khóa lại. Chỉ làm được khi trận chưa chuyển sang Chuẩn bị bắt đầu. |
| Luật bắt buộc ký chọn sân nhưng đội chưa ký | Chặn **Chuẩn bị bắt đầu** (ván 1) hoặc chặn đội bấm **Xác nhận** (từ ván 2). | Cho đội ký. |
| Một đội chưa vào phòng nhưng đã tới giờ đấu | Nút **Bắt đầu** chỉ dùng được khi cả hai đội đã vào. | Nếu BTC đồng ý đấu: dùng **Bắt đầu bắt buộc**, ghi lý do (ví dụ: máy đội B lỗi, đội thi đấu bằng máy dự phòng). |
| Đổi cấu hình luật sau khi trận đã chuẩn bị | Trận đã chuẩn bị giữ nguyên luật đã chụp lúc chuẩn bị; cấu hình mới chỉ áp dụng cho trận chuẩn bị sau. | Nếu thực sự cần trận này theo luật mới: chỉnh cấu hình riêng của trận trước khi chuẩn bị. |

# 3. Cấm chọn (Ban/Pick)

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Đội chọn tướng mình đã dùng ở ván trước (Global Ban/Pick) | Chế độ *Chặt chẽ*: chặn, báo tướng đã dùng ở ván nào. Đối thủ vẫn chọn được tướng đó. | Yêu cầu đội chọn tướng khác. |
| Ván quyết định (ván cuối của trận) | Theo luật đã cấu hình: có thể bỏ qua Global Ban/Pick, cho chọn trùng tướng giữa hai đội, bật cấm chọn ẩn. | Không cần làm gì thêm. |
| Chọn tướng đã bị cấm trong ván, hoặc tướng bị tắt cho giải | Chặn và báo lý do. | Yêu cầu chọn lại. |
| Giải dùng chế độ *Chỉ cảnh báo* và đội chọn sai luật | Vẫn ghi nhận đúng tướng đã chọn trong game, hiện cảnh báo, tự ghi một vi phạm, không tự phạt. | Xem xét vi phạm và quyết định xử phạt nếu cần. |
| Đội không cấm ở một lượt | Được phép: để trống ô cấm nghĩa là không cấm. | Không cần làm gì. |
| Thiếu lượt chọn khi bấm Lưu | Không cho lưu khi chưa đủ 10 lượt chọn. | Nhập đủ rồi lưu. |
| Đội bị phạt tước lượt cấm | Số ô cấm của đội ở ván áp dụng giảm tương ứng. | Không cần làm gì. |
| Hai trọng tài cùng sửa một ô cấm chọn | Người lưu sau nhận báo "dữ liệu vừa được người khác cập nhật" và thấy dữ liệu mới nhất; không ai ghi đè người kia. | Thống nhất người nhập, kiểm tra lại ô đó. |
| Đã lưu cấm chọn rồi mới phát hiện nhập nhầm tướng | Sau khi lưu, trọng tài không tự sửa được. | Ván chưa đấu xong: gửi yêu cầu thay đổi hoặc đấu lại theo quyết định của BTC. Ván đã xong: gửi yêu cầu thay đổi để Trưởng trọng tài duyệt. |
| Cấm chọn ẩn: đồng hồ hết mà trọng tài chưa lưu | Vẫn ẩn với đối thủ và OBS. Chỉ công khai khi đồng hồ đã hết **và** đã lưu. | Lưu cấm chọn. |
| Cấm chọn ẩn cần thêm thời gian | Trọng tài tạm dừng, tiếp tục hoặc gia hạn đồng hồ. Đã công khai thì không ẩn lại được. | Ghi lý do khi thao tác đồng hồ. |

# 4. Kết thúc ván và thống kê

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Kết thúc ván nhưng chưa có số liệu thống kê | Nếu luật không bắt buộc chỉ số đó: cho kết thúc, ô để trống được hiểu là "chưa nhập" (khác 0). Nếu bắt buộc: chặn tới khi nhập. | Bổ sung sau bằng **Bổ sung / sửa thống kê**, ghi lý do. |
| Nhập nhầm đội thắng | Bổ sung thống kê không đổi được đội thắng. | Gửi yêu cầu thay đổi kết quả; Trưởng trọng tài duyệt. |
| Tệp kết quả của game dùng tên đội / tên tuyển thủ khác trong hệ thống | Hiện bảng ghép: gợi ý theo tên, tên viết tắt, bên sân. Trọng tài chọn lại nếu sai. Lần sau hệ thống nhớ cách ghép. | Kiểm tra bảng ghép trước khi nhập. |
| Tướng trong tệp kết quả khác với cấm chọn đã nhập | Cảnh báo rõ tướng nào lệch. Không tự sửa cấm chọn. | Kiểm tra lại; nếu cấm chọn nhập sai thì gửi yêu cầu thay đổi. |
| Dán số liệu từ bảng tính có hoặc không có dòng tiêu đề | Đọc được cả hai kiểu, tự điền vào đúng ô. | Xem lại trước khi lưu. |
| Có hơn 10 ảnh kết quả | Mỗi ván nhận tối đa 10 ảnh. | Chọn ảnh quan trọng nhất. |
| Sửa số trụ của trận đã kết thúc | Lưu kèm lý do; bảng xếp hạng (tiêu chí số trụ) tự tính lại. | Không cần làm gì thêm. |

# 5. Xác nhận bên sân và đội hình giữa các ván

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| **Hết giờ xác nhận** mà một đội chưa xác nhận | Đóng cửa sổ. Lựa chọn chưa xác nhận bị bỏ qua. Đội chưa xác nhận giữ đội hình của ván trước; nếu là đội thua chưa chọn bên thì giữ bên của ván trước. Lựa chọn đã xác nhận hợp lệ được giữ. Biên bản ghi "(Time out)". | Thấy cảnh báo trên bàn trọng tài. Nếu cần sửa: dùng **Điều chỉnh** (đội được điều chỉnh phải đồng ý). |
| Đội bấm Xác nhận sau khi đã hết giờ | Từ chối. | Như trên. |
| Đội cần thêm thời gian (lỗi máy, cần trao đổi) | Đồng hồ do trọng tài điều khiển: tạm dừng, tiếp tục, gia hạn, đặt lại, kết thúc sớm. | Thao tác và ghi lý do. |
| Đội không thao tác được (máy treo, quên mật khẩu) khi chưa xác nhận | – | **Hỗ trợ**: trọng tài nhập thay bên sân / đội hình, ghi lý do. Biên bản ghi "(Referee)". |
| Hai máy của cùng một đội bấm Xác nhận gần như cùng lúc | Lần xác nhận hợp lệ đầu tiên được nhận, lần sau bị từ chối và máy đó thấy ngay kết quả đã xác nhận. | Không cần làm gì. |
| Đội xem trước lựa chọn của đối thủ | Không được: đội kia chỉ thấy lựa chọn của đối thủ sau khi đối thủ xác nhận. | Không cần làm gì. |
| Đội tải lại trang giữa chừng | Lựa chọn đã bấm **Lưu lựa chọn** vẫn còn. Lựa chọn chưa lưu thì mất. | Nhắc đội bấm Lưu trước khi làm việc khác. |
| Đội đổi vị trí hai tuyển thủ đang đá (ví dụ Rừng ↔ Giữa) | Chặn. Người đang đá giữ vị trí cũ; muốn đổi thì phải thay người. Người đã bị thay ra được quay lại ở vị trí bất kỳ. | Giải thích luật cho đội. |
| Thay người vượt giới hạn của ván / của trận | Chặn và báo lý do. Nếu đội đang bị phạt hạn chế thay người thì áp dụng mức phạt. | Giải thích cho đội. |
| Xếp tuyển thủ bị đình chỉ, hoặc HLV / quản lý vào đội hình | Chặn. | Yêu cầu đội chọn người khác. |
| Đội nhập sai mật khẩu khi xác nhận | Từ chối, lựa chọn vẫn giữ để đội thử lại. | Nếu đội quên mật khẩu: dùng **Hỗ trợ**. |
| Đội đóng popup xác nhận | Trên trang còn thanh trạng thái để mở lại; app máy phòng chiến thuật vẫn nhắc và khóa máy theo cài đặt. | Không cần làm gì. |
| Đội còn lại chưa bấm "Đã nhận thông tin" về việc đối thủ đổi bên / thay người | Không chặn trận. Máy của đội đó được nhắc (và khóa máy theo cài đặt) tới khi bấm. Trọng tài thấy ai chưa nhận. | Nhắc đội nếu cần. |
| OBS chưa bấm "Đã nhận thông tin" | Không chặn trọng tài mở ván sau. | Nhắc OBS nếu cần. |

# 6. Trọng tài hỗ trợ và điều chỉnh

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Muốn **Hỗ trợ** một đội đã xác nhận rồi | Không cho: đội đã xác nhận thì phải dùng **Điều chỉnh**. | Dùng Điều chỉnh. |
| Muốn **Điều chỉnh** một đội chưa xác nhận | Không cho: đội chưa xác nhận thì dùng **Hỗ trợ** (nhanh hơn, không cần chờ trả lời). | Dùng Hỗ trợ. |
| Ai trả lời đề xuất điều chỉnh | Chỉ đội có bên sân / đội hình bị điều chỉnh mới bấm Chấp nhận / Từ chối. Đội còn lại chỉ xem trạng thái. | Không cần làm gì. |
| Đội được điều chỉnh từ chối | Không thay đổi gì, dữ liệu đã xác nhận giữ nguyên. Không ai phải xác nhận đã nhận. | Nếu BTC vẫn quyết định thay đổi: Trưởng trọng tài dùng **Áp dụng ngay**. |
| Đề xuất hết hạn mà đội không trả lời | Tự hủy, không bao giờ tự áp dụng. | Như trên. |
| Đội chấp nhận điều chỉnh | Áp dụng ngay. Đội còn lại và OBS nhận thông báo đổi bên / thay người và phải bấm "Đã nhận thông tin". | Không cần làm gì thêm. |
| Trưởng trọng tài **Áp dụng ngay** | Áp dụng lập tức, không chờ đội trả lời. Hai đội và OBS được báo; đội còn lại phải xác nhận đã nhận. Ghi nhật ký kèm lý do. | Thông báo trực tiếp cho đội bị điều chỉnh. |
| Trong lúc chờ đội trả lời, dữ liệu đã đổi (ví dụ đội kia vừa xác nhận đổi bên) | Đội chấp nhận sẽ bị báo "dữ liệu đã thay đổi", không áp dụng để tránh xóa mất xác nhận hợp lệ của đội kia. | Hủy đề xuất cũ, tạo đề xuất mới theo dữ liệu hiện tại. |
| Đang có đề xuất chờ mà muốn mở ván sau | Chặn tới khi đề xuất được trả lời, hết hạn hoặc bị hủy. | Chờ, hoặc hủy đề xuất (ghi lý do). |
| Muốn điều chỉnh khi ván đã bắt đầu đấu | Không dùng Điều chỉnh được nữa. | Gửi yêu cầu thay đổi, hoặc đấu lại ván theo quyết định của BTC. |
| Ván trước bị xử thua do án phạt: ai được chọn bên ván sau? | Không đội nào tự có quyền chọn. | Trọng tài **quyết định bên sân** cho ván sau (ghi lý do), trước khi đội nào xác nhận. |

# 7. Máy phòng chiến thuật (app AMOS Team Desktop)

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Đội đang xem video / chơi game toàn màn hình khi tới lượt xác nhận | App bật lên nhắc ngay. Quá thời gian cài đặt (mặc định 60 giây) thì khóa máy, màn hình AMOS phủ lên mọi thứ kể cả video toàn màn hình. | Không cần làm gì. |
| Đội thu nhỏ hoặc ẩn app | Vẫn thu nhỏ được trong thời gian nhắc; biểu tượng nhấp nháy, nhắc lại mỗi 30 giây. Tới giờ khóa thì app tự hiện lại và khóa. | Không cần làm gì. |
| Đội cố thoát khi máy đang khóa (phím Windows, Alt+Tab, Alt+F4, Ctrl+Esc) | Các phím này bị chặn. | Không cần làm gì. |
| Đội bấm **Ctrl+Alt+Del** | Không chặn được (Windows không cho). Màn hình khóa sẽ tự hiện lại; bản ghi màn hình vẫn lưu. | Nhắc nhở trực tiếp; ghi vi phạm nếu cố ý. |
| Đội muốn tắt hẳn app hoặc vào phần cài đặt | Phải nhập PIN của trọng tài. | Giữ kín PIN. |
| Cần mở khóa máy (ví dụ BTC cho đội thêm thời gian) | Từ bàn trọng tài bấm **Mở khóa**: việc hiện tại không khóa máy nữa. Hoặc **Ẩn cửa sổ**. Lệnh chỉ chạy một lần và được ghi nhật ký. | Thao tác tại bàn trọng tài. |
| Mất kết nối giữa máy và máy chủ khi đang khóa | Mở khóa khẩn cấp tại máy vẫn được: nhấn **Ctrl+Shift+F12** và nhập PIN (máy nhớ PIN để dùng khi mất mạng). | Ra máy và mở khóa bằng PIN. |
| Máy không hỗ trợ cách ghi màn hình nhanh (máy ảo, máy 2 card đồ họa) | App tự chuyển sang cách ghi dự phòng, vẫn ghi được. | Không cần làm gì. |
| Mất điện hoặc app bị tắt giữa lúc ghi | Phần đã ghi vẫn xem được. | Không cần làm gì. |
| Ghi màn hình kéo dài | Mỗi tệp tối đa 15 phút, sau đó tự sang tệp mới. Tệp cũ hơn 30 ngày (hoặc khi tổng dung lượng vượt 20 GB) tự xóa. | Chép bản ghi cần giữ ra nơi khác trước 30 ngày. |
| Đội khiếu nại "máy tự bấm", "không bấm xác nhận" | – | Mở menu app trên máy đó, đăng nhập tài khoản trọng tài, xem bản ghi màn hình của lượt đó. App báo nếu tệp bị sửa sau khi ghi. |
| Đội chỉ cần đọc thông báo (không phải xác nhận) | Không ghi màn hình. Vẫn nhắc và khóa máy theo cài đặt tới khi đội bấm "Đã nhận thông tin". | Không cần làm gì. |

# 8. Mất mạng, máy chủ, nhiều người thao tác

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Một máy đội mất mạng vài chục giây | Máy hiện "Mất kết nối / Đang kết nối lại", có mạng lại thì tự cập nhật đúng trạng thái. Bàn trọng tài thấy đội đó mất kết nối. | Tạm dừng đồng hồ xác nhận nếu cần. |
| Máy chủ khởi động lại giữa trận | Dữ liệu đã lưu không mất. Đồng hồ tiếp tục đúng thời gian còn lại; nếu đã hết giờ trong lúc máy chủ tắt thì xử lý hết giờ ngay khi chạy lại. | Kiểm tra lại bàn trọng tài sau khi máy chủ chạy lại. |
| Đồng hồ trên máy đội lệch giờ | Không ảnh hưởng: mọi đồng hồ tính theo giờ máy chủ. | Không cần làm gì. |
| Người dùng đóng trang khi hệ thống đang xử lý yêu cầu | Yêu cầu dừng lại an toàn, không ghi dở dữ liệu. | Không cần làm gì. |
| Mất Internet tại sân | Trận vẫn chạy bình thường trên máy chủ tại sân. Dữ liệu được đẩy lên Cloud khi có mạng lại. | Không cần làm gì. |
| OBS xem từ xa qua Cloud khi máy tại sân mất kết nối | Sau 20 giây không có tin từ sân, màn hình OBS báo "dữ liệu có thể chưa mới nhất". | Báo OBS. |
| Cùng một dữ liệu dùng chung (đội, tài khoản) bị sửa ở cả Cloud và tại sân | Không tự ghi đè. Lưu thành "xung đột" có cả hai bản. | Admin chọn giữ bản nào, ghi lý do. |
| Cố sửa giải trên Cloud khi giải đang do máy tại sân giữ | Cloud chỉ cho xem. | Sửa tại sân. |
| Máy chủ tại sân hỏng hẳn | Admin trên Cloud thu hồi quyền giữ giải để tiếp tục trên máy khác. Dữ liệu tại sân gửi lên sau đó được giữ lại dưới dạng xung đột để xem xét. | Báo Admin. |

# 9. Đấu lại ván

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Lỗi kỹ thuật giữa ván đang đấu | Trọng tài chọn một trong ba kiểu đấu lại (giữ cấm chọn / cấm chọn lại / làm lại toàn bộ). Lượt cũ được lưu nguyên, không tính tỉ số, Global Ban/Pick, thống kê hay lượt thay người. Số thứ tự ván không tăng. | Chọn kiểu, ghi lý do. |
| Cần đấu lại một ván đã kết thúc | Không tự làm được. Chỉ được khi trận chưa kết thúc và chưa có ván sau đã bắt đầu. | Gửi yêu cầu thay đổi; Trưởng trọng tài duyệt. |
| Làm lại toàn bộ | Không tự mở lại cửa sổ xác nhận. | Trọng tài nhập bên sân, đội hình theo quyết định của BTC; hai đội và OBS được thông báo dữ liệu mới. |

# 10. Sau trận: sửa dữ liệu, phê duyệt

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Phát hiện sai kết quả / đội hình / bên sân sau khi trận kết thúc | Trọng tài không tự sửa được dữ liệu đã chốt. | Gửi **yêu cầu thay đổi** kèm lý do, bằng chứng. |
| Ai duyệt yêu cầu thay đổi | Một người là Trưởng trọng tài hoặc Admin là đủ. | Trưởng trọng tài duyệt / từ chối (từ chối phải ghi lý do). |
| Trong lúc chờ duyệt, dữ liệu đã bị người khác sửa | Khi duyệt, hệ thống phát hiện dữ liệu đã khác lúc gửi, không áp dụng chồng lên, báo "áp dụng không thành công". | Gửi lại yêu cầu theo dữ liệu mới. |
| Sửa kết quả trận ảnh hưởng tới bảng xếp hạng / nhánh đấu đã đi tiếp | Cảnh báo trước các phần bị ảnh hưởng; không tự ghi đè các trận đã đấu sau đó. | Trưởng trọng tài quyết định xử lý các trận liên quan. |
| Kết quả bị sửa sau khi đã lên sóng | OBS nhận thông báo cần xác nhận đã nhận. | Nhắc OBS cập nhật trên sóng. |
| Trưởng trọng tài cần sửa gấp | Được sửa trực tiếp, vẫn bắt buộc lý do, vẫn ghi nhật ký. | – |

# 11. Kỷ luật và xử phạt

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Trọng tài muốn phạt nặng hơn cảnh cáo | Trọng tài chỉ được ghi vi phạm và cảnh cáo thông thường; các hình thức khác là **đề xuất**. | Gửi đề xuất xử phạt; Trưởng trọng tài ban hành. |
| Xử thua một ván chưa đấu | Cập nhật kết quả chính thức và tỉ số. Không tạo cấm chọn, đội hình hay thống kê giả. | Quyết định bên sân cho ván sau. |
| Xử thua một ván đã đấu | Cập nhật kết quả chính thức. | Quyết định ván đó còn tính Global Ban/Pick và thống kê hay không (ghi lý do). |
| Xử thua cả trận khi đang dẫn | Kết quả thực tế giữ nguyên (ví dụ 2–1), kết quả chính thức thành 0–2 / 0–3 / 0–4 theo BO. Bảng xếp hạng và nhánh đấu dùng kết quả chính thức. | – |
| Thu hồi quyết định xử phạt | Kết quả trở lại như trước khi phạt. Bắt buộc lý do. | – |
| Sửa một quyết định có ảnh hưởng tới kết quả (xử thua, walkover, truất quyền…) | Thực hiện bằng cách thu hồi quyết định cũ và ban hành quyết định mới, để lịch sử rõ ràng. | – |
| Truất quyền thi đấu một đội | Trưởng trọng tài chọn một trong bốn cách xử lý (giữ kết quả cũ và xử thua phần còn lại; hủy kết quả cũ và không tổ chức phần còn lại; xử thua tất cả; quyết định từng trận). **Xem trước tác động** trước khi áp dụng. Đội bị truất quyền xếp cuối bảng. | Đối chiếu điều lệ, chọn cách xử lý. |
| Bằng chứng (ảnh, video) của sự cố | Lưu riêng tư: chỉ trọng tài và nhân sự kỷ luật tải xuống được. | – |

# 12. Xếp lịch, Swiss, bảng xếp hạng

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Ghép một đội hai lần trong cùng vòng Swiss | Chặn. | Kiểm tra lại cặp đấu. |
| Số đội lẻ trong vòng Swiss | Một đội được miễn đấu vòng đó (không cộng điểm xếp hạng). | – |
| Đội đã đủ số trận thắng để đi tiếp / đủ số trận thua bị loại | Không được ghép thêm trận Swiss. | – |
| Bằng điểm giữa nhiều đội | Xét tiêu chí phụ theo thứ tự cấu hình. Đối đầu chỉ xét khi các đội trong nhóm đều đã gặp nhau; khi nhiều đội cùng bằng thì chỉ tính các trận giữa nhóm đó. | Nếu vẫn bằng: tổ chức trận phụ, hoặc xếp hạng thủ công theo điều lệ (ghi lý do). |
| Bị trừ điểm xếp hạng | Điểm trừ lưu riêng, hiện rõ trên bảng; không sửa kết quả trận. | – |
| Tạo nhánh loại trực tiếp sau Swiss | Lấy các đội đi tiếp làm hạt giống, xếp theo thành tích Swiss. | Kiểm tra lại hạt giống trước khi tạo. |

# 13. Tướng và đồng bộ tướng

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Trang Liên Quân ra tướng mới | Lần đồng bộ sau tự thêm tướng mới. | Chạy đồng bộ tướng trước giải; tắt tướng mới nếu điều lệ chưa cho phép. |
| Trang nguồn lỗi hoặc đổi giao diện khi đồng bộ | Danh sách tướng hiện có được giữ nguyên, lần đồng bộ bị đánh dấu cảnh báo. | Báo kỹ thuật; vẫn vận hành bằng danh sách hiện có. |
| Hai tướng bị gán trùng mã tướng trong game | Không cho trùng. | Kiểm tra lại khi nhập danh sách mã tướng. |

# 14. Môi trường thử nghiệm

| Tình huống | Hệ thống xử lý | Trọng tài cần làm |
|---|---|---|
| Muốn tập dượt lại một trận từ đầu | **Đặt lại trận** (chỉ có trên môi trường thử nghiệm): đưa trận về như mới tạo, giữ mã trận, đội, lịch, BO. Bắt buộc gõ lại mã trận và lý do; ghi nhật ký. | – |
| Đặt lại trận đã có sự cố, vi phạm, xử phạt, hoặc đã đưa đội sang trận sau | Chặn, để không làm hỏng dữ liệu kỷ luật và nhánh đấu. | Dùng trận khác để tập dượt. |

# Lịch sử phiên bản tài liệu

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.0 | 05/12/2026 | Bản đầu tiên, theo hệ thống trên UAT ngày 05/12/2026. |
