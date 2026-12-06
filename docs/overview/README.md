# Tài liệu giới thiệu AMOS (cho Ban trọng tài / BTC)

Thư mục này chứa tài liệu viết bằng ngôn ngữ dễ hiểu, dành cho người không làm kỹ thuật.

| Tệp | Mã | Nội dung |
|---|---|---|
| `01-chuc-nang-va-luong.md` | AMOS-GT-01 | Các chức năng và luồng điều hành hiện có |
| `02-tinh-huong-dac-biet.md` | AMOS-GT-02 | Các tình huống đặc biệt và cách hệ thống / trọng tài xử lý |
| `pdf/` | | Bản PDF đã phát hành, mỗi phiên bản một tệp (không xóa bản cũ) |
| `versions.json` | | Sổ phiên bản: dấu vân tay nội dung của từng bản đã phát hành (do công cụ ghi, không sửa tay) |
| `CHANGELOG.md` | | Tóm tắt thay đổi giữa các phiên bản |

## Xuất PDF

Chỉ cần Python 3 và Chrome hoặc Edge (không cài thêm gì):

```
python tools/docs-pdf/md2pdf.py build                 # xuất mọi tài liệu
python tools/docs-pdf/md2pdf.py build docs/overview/02-tinh-huong-dac-biet.md
python tools/docs-pdf/md2pdf.py build --draft         # bản nháp để soát, có chữ "BẢN NHÁP", không ghi sổ
python tools/docs-pdf/md2pdf.py check                 # chỉ kiểm tra phiên bản
```

PDF ra ở `docs/overview/pdf/<mã>_<tên>_v<phiên bản>.pdf`. Mỗi trang có chân trang ghi mã tài liệu, phiên bản, ngày và số trang, nên khi in ra giấy vẫn biết đang cầm bản nào.

## Quy trình sửa tài liệu

1. Sửa nội dung tệp `.md`.
2. Xem thử: `build --draft`.
3. Khi chốt, tăng phiên bản (tự đổi ngày và thêm một dòng vào bảng lịch sử cuối tài liệu):
   ```
   python tools/docs-pdf/md2pdf.py bump docs/overview/02-tinh-huong-dac-biet.md --note "Thêm tình huống mất điện tại sân"
   ```
   Sửa nhỏ (bổ sung, chỉnh câu chữ): tăng số sau (1.0 → 1.1). Thay đổi lớn (viết lại, đổi cấu trúc, hệ thống đổi luồng): thêm `--major` (1.3 → 2.0).
4. Ghi một dòng vào `CHANGELOG.md`.
5. `build` để phát hành; commit cả `.md`, `versions.json` và PDF mới.

## Công cụ tự chặn những gì

- Sửa nội dung mà quên tăng phiên bản → từ chối xuất, nhắc lệnh `bump`. Tránh hai bản PDF khác nhau cùng mang một số phiên bản.
- Phiên bản mới nhỏ hơn hoặc bằng bản đã phát hành → từ chối.
- Bảng "Lịch sử phiên bản tài liệu" chưa có dòng cho phiên bản hiện tại → từ chối.

## Cách viết Markdown được hỗ trợ

Phần đầu tệp (bắt buộc):

```
---
title: Tiêu đề lớn trên trang bìa
subtitle: Dòng phụ (không bắt buộc)
doc_id: AMOS-GT-03
version: 1.0
date: 2026-12-05
audience: Người đọc (không bắt buộc)
author: Người soạn (không bắt buộc)
---
```

Nội dung: tiêu đề `#`, `##`, `###`; đoạn văn; danh sách `-` và `1.` (lồng được bằng thụt lề); bảng `| a | b |`; `**đậm**`, `*nghiêng*`, `` `mã` ``; liên kết `[chữ](địa chỉ)`; trích dẫn `>`; khối mã ```` ``` ````; đường kẻ `---`. Tiêu đề `#` và `##` tự vào mục lục. Tài liệu phải kết thúc bằng mục `# Lịch sử phiên bản tài liệu` có bảng 3 cột Phiên bản | Ngày | Nội dung.

### Sơ đồ luồng

Viết trong khối ```` ```flow ````, công cụ tự vẽ thành sơ đồ (đọc từ trên xuống, tô màu theo người làm):

````
```flow
# Sơ đồ 5 – Tiêu đề sơ đồ
(Điểm bắt đầu)
[Trọng tài] Một bước, trong ngoặc vuông là người làm
? Câu hỏi rẽ nhánh
  Có: [Đội] Bước -> [App] Bước tiếp      (nhánh nhập lại luồng chính)
  Không: [Hệ thống] Bước -> (Kết thúc)   (nhánh dừng ở ô bo tròn)
  Sai: ↺ Quay lại bước nhập              (nhánh quay vòng)
(Điểm kết thúc)
@ Trọng tài: Làm gì trong luồng này      (bảng "Thành phần tham gia" dưới sơ đồ)
@ Đội: Làm gì trong luồng này
```
````

Người làm có màu sẵn: Trọng tài, Trưởng trọng tài, Admin, Đội, Đội còn lại, OBS, Hệ thống, App, Máy chủ AMOS, Máy chủ Cloud. Tên khác vẫn dùng được (màu xám). Một ô quyết định nên có 2–4 nhánh.

Giao diện in nằm ở `tools/docs-pdf/style.css`.
