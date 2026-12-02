# HERO SYNCHRONIZATION – REFERENCE ANALYSIS & SOLUTION DESIGN

**Module:** Draft & Hero Management (Master Requirements §5.7)
**Phase:** Phase 02 – Basic Tournament Management (Hero Management)
**Trạng thái:** Đề xuất thiết kế – chưa triển khai code
**Ngày lập:** 2026-12-02
**Nguồn tham chiếu nghiệp vụ:** `docs/requirements/master-requirements.md` §14, §10, §39.4, §39.5, §41.1, §42, §43, §46
**Source code tham khảo (chỉ đọc):** `D:\AOV\aov_banpickintellignet`

> Tài liệu phân biệt rõ: **[Hiện trạng tham khảo]** – những gì source cũ đang làm; **[Đề xuất]** – thiết kế cho AMOS; **[Open Question]** – cần chủ dự án quyết định (chi tiết tại `docs/requirements/open-questions.md`).

---

## 1. Tóm tắt

| Hạng mục | Kết luận |
|---|---|
| Repository AMOS | Hiện chỉ có `docs/requirements/master-requirements.md`. Chưa có solution .NET, frontend, database, git. Phase 01 (Core Platform) chưa bắt đầu. |
| Nguồn dữ liệu tướng trong source tham khảo | 1 API JSON + 2 file snapshot (HTML, JSON) được import bằng script chạy tay. |
| **Phát hiện chặn** | Domain API đồng bộ `herowinrate.moba.garena.vn` **không còn phân giải DNS** (NXDOMAIN, kiểm tra ngày 2026-12-02). Domain `lienquan.garena.vn` (nguồn ảnh) vẫn phân giải. → Không thể xác nhận API còn dùng được. Xem **OQ-HERO-01**. |
| **Nguồn được chủ dự án cung cấp (2026-12-02)** | Trang `https://lienquan.garena.vn/hoc-vien/tuong-skin/` (phương án B). Đã kiểm chứng khả thi: 130 tướng, đủ tên, class, avatar 200×200 và Splash Art 1920×1080. Chi tiết tại **§9**. |
| Đa ngôn ngữ | Source tham khảo **không có**. Chỉ đồng bộ một bộ tên từ endpoint `/vn/`. |
| Splash Art | Source tham khảo **không có**. Chỉ có một ảnh avatar/thumbnail. |
| Position | `flex` trong `heroes.json` được suy ra 1–1 từ class tướng, không phải dữ liệu vị trí thực tế. |
| Có thể tái sử dụng | Cấu trúc payload API, khóa định danh `heroID`, luồng upsert, gom lỗi theo từng tướng, tải ảnh về local và fallback khi tải lỗi. |
| Cần thay đổi | Định danh (bỏ so khớp theo tên/fuzzy), lưu lịch sử đồng bộ, lưu ảnh có version, đa ngôn ngữ, khóa chạy đồng thời, không hard delete, không hardcode URL. |

---

## 2. Phân tích source code tham khảo

Công nghệ source tham khảo: NestJS + Prisma + PostgreSQL (backend), Next.js (frontend).

### 2.1. Các file liên quan

| File | Vai trò |
|---|---|
| `backend/src/modules/hero/hero.service.ts` | CRUD tướng + `syncFromGameServer()` |
| `backend/src/modules/hero/admin-hero.controller.ts` | `POST /api/admin/heroes/sync` (AdminGuard) và CRUD admin |
| `backend/src/modules/hero/hero.controller.ts` | API public: danh sách, tìm kiếm, phục vụ file ảnh `GET /api/heroes/image/:filename` |
| `backend/src/modules/hero/dto/game-server-response.dto.ts` | Kiểu dữ liệu response của API game server |
| `backend/src/modules/api-server/*` | Bảng `ApiServer` lưu nhiều URL `/{region}/api/config` (dùng cho thống kê trending) |
| `backend/src/modules/server-hero-stats/server-hero-stats.service.ts` | Đồng bộ win/pick/ban rate từ `/trending`, map tướng theo `heroID` |
| `backend/scripts/import-hero-images-from-json.ts` | Đọc `heroes.json`, tải ảnh về `public/heroes/`, cập nhật `imageUrl` |
| `backend/scripts/import-hero-images-from-html.ts` | Parse `listherro.html` (trang danh sách tướng đã lưu), cập nhật `imageUrl` |
| `backend/heroes.json`, `backend/listherro.html` | Snapshot 125 tướng |
| `backend/src/main.ts` | `useStaticAssets` phục vụ `public/` và `public/heroes/` |
| `frontend/src/app/admin/heroes/page.tsx` | Nút "Sync from Game Server" + `confirm()` |

### 2.2. Nguồn dữ liệu tướng [Hiện trạng tham khảo]

| # | Nguồn | Cách lấy | Dữ liệu cung cấp |
|---|---|---|---|
| A | `https://herowinrate.moba.garena.vn/vn/api/config` | HTTP GET trong `syncFromGameServer()` – **URL hardcode** | `hero` (map `heroID → {name, image, hero_type}`), `hero_type[]`, `game_mode[]`, `rank[]`, `transify_id` |
| B | Trang danh sách tướng `lienquan.garena.vn/hoc-vien/tuong-skin/` (lưu thành `listherro.html`) | Script đọc file local, parse bằng regex | `data-keyword` (slug), `data-type` (class ID 28–33), `<img src>`, `<h2>` tên, link chi tiết |
| C | `heroes.json` | Script đọc file local | `id`/`slug`, `name`, `typeRaw`, `roles`, `image`, `detailUrl`, `flex` – **không có script sinh file này trong repo** |

Bảng `ApiServer` cho phép khai báo nhiều URL theo khu vực (ví dụ "Vietnam Server", "Thailand Server") nhưng chỉ được dùng cho thống kê `/trending`; đồng bộ tướng luôn gọi URL VN hardcode.

### 2.3. Cấu trúc dữ liệu [Hiện trạng tham khảo]

Response API (A):

```json
{
  "transify_id": 0,
  "hero": { "133": { "name": "...", "image": "https://...", "hero_type": "4" } },
  "hero_type": [{ "hero_type_id": "4", "name": "...", "image": "...", "image_active": "...", "hero_ids": ["133"] }],
  "game_mode": [{ "game_mode_id": "4", "name": "...", "has_rank": true }],
  "rank": [{ "rank_id": "1", "name": "...", "image": "..." }]
}
```

Bảng `Hero` (Prisma):

| Cột | Ghi chú |
|---|---|
| `id` (uuid) | Khóa nội bộ, các bảng Draft tham chiếu |
| `name` | **UNIQUE** – một ngôn ngữ duy nhất |
| `heroID` | ID từ API, **nullable, không unique** |
| `heroType`, `role` | Text tự do |
| `imageUrl` | URL ngoài hoặc đường dẫn `/heroes/{file}` |

Không có: Hero Code ổn định, Localized Names, Splash Art, Position, Status, Source Reference, lịch sử đồng bộ.

### 2.4. Đồng bộ tên và đa ngôn ngữ [Hiện trạng tham khảo]

- Chỉ gọi endpoint `/vn/` → một bộ tên duy nhất, ghi đè vào `name`.
- `transify_id` có trong response nhưng không được sử dụng.
- Không có bảng tên theo ngôn ngữ, không có cơ chế fallback.
- Kết luận: **không có logic đa ngôn ngữ để tái sử dụng**. Đây là phần phải thiết kế mới (§6.4) và cần chủ dự án xác nhận nguồn tên cho `en`, `th`, `id`, `zh-Hant`, `zh-Hans` (**OQ-HERO-03**).

### 2.5. Tải và lưu trữ hình ảnh [Hiện trạng tham khảo]

| Luồng | Hành vi |
|---|---|
| Sync API | Chỉ lưu URL ngoài: `imageUrl = heroInfo.image \|\| existing.imageUrl`. Không tải file. |
| Script JSON | Tải ảnh về `public/heroes/{normalized-name}.{ext}`; xử lý redirect 301/302; xóa file dở dang khi lỗi; **bỏ qua nếu file đã tồn tại** (không bao giờ cập nhật ảnh mới); lỗi tải → fallback dùng URL ngoài. |
| Script HTML | Chỉ lưu URL ngoài. |
| Phục vụ ảnh | Static `/heroes/*` và `GET /api/heroes/image/:filename` (ghép `filename` trực tiếp vào path, không kiểm tra path traversal). |

Hạn chế: không kiểm tra content-type/kích thước, không timeout, không hash nội dung, đặt tên theo tên tướng (đổi tên → file mới, file cũ mồ côi), URL ngoài làm mất khả năng hoạt động offline (vi phạm §14, §41.1 nếu áp dụng nguyên trạng). **Không có Splash Art** (**OQ-HERO-04**).

### 2.6. Định danh và kiểm tra trùng lặp [Hiện trạng tham khảo]

- Sync API: `findFirst({ OR: [{ heroID }, { name }] })`.
  - Rủi ro: nếu tướng A đổi tên trùng tên cũ của tướng B, có thể cập nhật nhầm bản ghi; khi có 2 bản ghi khớp (một theo ID, một theo tên) Prisma trả về bản ghi bất kỳ.
  - Ghi đè `heroID` lên bản ghi khớp theo tên → có thể đổi định danh của tướng đã tồn tại.
- Script import: so khớp theo tên chính xác → không phân biệt hoa thường → `contains(slug)` → so khớp chuỗi `includes` hai chiều. **Fuzzy match có thể gắn ảnh nhầm tướng** (tên ngắn nằm trong tên dài).
- Bắt lỗi unique `P2002` rồi update theo tên.
- `heroID` (API, ví dụ `"133"`) và `slug` (website, ví dụ `"aleister"`) là **hai hệ định danh khác nhau**, source tham khảo chỉ liên kết chúng qua tên (**OQ-HERO-02**).

### 2.7. Cập nhật khi có tướng mới / thay đổi [Hiện trạng tham khảo]

- Mỗi lần sync duyệt toàn bộ danh sách, tướng chưa có → tạo mới, đã có → update toàn bộ trường (không phát hiện thay đổi, luôn tính là "updated").
- Giá trị rỗng từ nguồn không xóa giá trị cũ (`||`).
- Tướng không còn trong nguồn: không xử lý.
- Admin có thể **hard delete** tướng qua API → mâu thuẫn §14 "Không làm mất liên kết Draft lịch sử" và §46.
- Đồng thời đồng bộ cả Hero Type, Game Mode, Rank (phục vụ tính năng AI/thống kê của dự án cũ).

### 2.8. Xử lý lỗi [Hiện trạng tham khảo]

- Lỗi gọi API → `BadRequestException` cho toàn bộ request.
- Lỗi từng tướng → `try/catch`, gom thông điệp vào `errors[]`, tiếp tục tướng khác (**nên giữ**).
- Không timeout, không retry, không giới hạn kích thước response.
- Không transaction, không khóa chống chạy đồng thời (2 Admin bấm sync cùng lúc → race tạo trùng).
- Chạy đồng bộ trong HTTP request; kết quả chỉ trả về response và `console.log`, **không lưu lịch sử, không lưu lỗi** (vi phạm §14 "Lưu lịch sử đồng bộ", "Ghi nhận lỗi đồng bộ").
- Không có Audit Log.

### 2.9. Kiểm tra dữ liệu mẫu

| Kiểm tra | Kết quả |
|---|---|
| `heroes.json` | 125 tướng, đủ trường; ảnh từ `lienquan.garena.vn` (113 jpg, 9 png, 2 jpeg, 1 gif) |
| `roles` / `typeRaw` | WARRIOR(28)=35, MAGE(29)=30, SUPPORT(30)=14, TANK(31)=13, ASSASSIN(32)=14, MARKSMAN(33)=20 |
| `flex` (vị trí) | DSL=35, MID=30, AD=20, JUNGLE=14, SUPPORT=26 → trùng khớp hoàn toàn với class: WARRIOR→DSL, MAGE→MID, MARKSMAN→AD, ASSASSIN→JUNGLE, TANK+SUPPORT→SUPPORT. **Đây là dữ liệu suy diễn, không phải vị trí thi đấu thực tế** (**OQ-HERO-05**). |
| `listherro.html` | 125 thẻ `data-keyword`; có tướng dùng link số (`/d/11596/`) thay cho slug. |
| DNS `herowinrate.moba.garena.vn` | **NXDOMAIN** (2026-12-02) |
| DNS `lienquan.garena.vn` | Phân giải bình thường |

---

## 3. Đánh giá tái sử dụng

| Logic tham khảo | Quyết định | Lý do |
|---|---|---|
| Payload `hero` map keyed by `heroID` | **Tái sử dụng** (nếu nguồn A còn dùng được) | ID ổn định từ nguồn, phù hợp làm External ID |
| Upsert tạo mới/cập nhật | **Tái sử dụng, điều chỉnh** | Thêm so sánh thay đổi (payload hash), chỉ khớp theo External ID |
| Gom lỗi từng tướng, không dừng cả lượt | **Tái sử dụng** | Đúng §14 "Ghi nhận lỗi đồng bộ"; lưu vào DB thay vì mảng trong response |
| Giữ giá trị cũ khi nguồn trả rỗng | **Tái sử dụng** | Tránh mất dữ liệu do nguồn thiếu trường |
| Tải ảnh về local, fallback khi lỗi | **Tái sử dụng, điều chỉnh** | Bắt buộc cho offline (§41.1); fallback = **giữ ảnh local cũ**, không dùng URL ngoài |
| Xử lý redirect, xóa file dở dang | **Tái sử dụng ý tưởng** | Dùng `HttpClient` (tự xử lý redirect) + ghi file tạm rồi move |
| Bảng `ApiServer` – URL cấu hình trong DB | **Tái sử dụng ý tưởng** | Không hardcode URL (§10, §44) |
| So khớp theo tên / fuzzy | **Loại bỏ** | Gây gắn nhầm, trùng lặp |
| `name` UNIQUE một ngôn ngữ | **Loại bỏ** | Thay bằng Hero Code + Localized Names |
| Hard delete tướng | **Loại bỏ** | §14, §46 |
| Lưu URL ảnh ngoài | **Loại bỏ** | Không khả dụng offline |
| Sync Hero Type / Game Mode / Rank / trending | **Ngoài phạm vi** | Không có trong Master Requirements; phục vụ tính năng AI của dự án cũ |
| Parse HTML bằng regex | **Chỉ dùng nếu chủ dự án chọn nguồn B** | Dễ vỡ khi website đổi giao diện |

---

## 4. Phạm vi tính năng trong AMOS

Trong phạm vi (§14, §39.5, §45.5):

1. Admin kích hoạt đồng bộ từ nguồn do chủ dự án cung cấp.
2. Thêm tướng mới, cập nhật thông tin, cập nhật hình ảnh (Avatar, Splash Art nếu nguồn có).
3. Không tạo trùng lặp, không làm mất liên kết Draft lịch sử.
4. Lưu lịch sử đồng bộ và lỗi đồng bộ.
5. Danh sách tướng + hình ảnh khả dụng tại Local Server khi mất Internet.

Liên quan nhưng **không thuộc** luồng đồng bộ (thiết kế riêng trong Configuration Management):

- Bật/tắt tướng theo giải đấu (Referee Lead, Admin – §14, §10 Available/Disabled Heroes). Đồng bộ **không bao giờ** thay đổi cấu hình này.

Ngoài phạm vi: Hero Type, Game Mode, Rank, thống kê win/pick/ban rate, AI.

---

## 5. Thiết kế dữ liệu đề xuất (SQL Server) [Đề xuất]

Tên bảng/cột là đề xuất, chốt khi thiết kế Database Foundation ở Phase 01.

```mermaid
erDiagram
    Hero ||--o{ HeroLocalizedName : has
    Hero ||--o{ HeroPosition : has
    Hero ||--o{ HeroAsset : has
    Hero ||--o{ HeroSourceReference : "linked by"
    HeroSyncSource ||--o{ HeroSourceReference : provides
    HeroSyncSource ||--o{ HeroSyncRun : executes
    HeroSyncRun ||--o{ HeroSyncRunItem : contains
    Hero ||--o{ HeroSyncRunItem : "affected (nullable)"
```

### 5.1. `Hero`

| Cột | Kiểu | Ràng buộc |
|---|---|---|
| `HeroId` | `uniqueidentifier` | PK. Mọi Draft Slot tham chiếu cột này. |
| `HeroCode` | `nvarchar(64)` | UNIQUE. Mã nội bộ ổn định, sinh một lần khi tạo, không đổi khi tướng đổi tên. |
| `DefaultName` | `nvarchar(100)` | Tên fallback cuối cùng. **Không unique** – nguồn có tướng trùng tên (OQ-HERO-08). |
| `Status` | `tinyint` | `Active`, `Inactive`. CHECK constraint. |
| `CreatedAt`, `UpdatedAt` | `datetime2` | UTC |
| `RowVersion` | `rowversion` | Optimistic concurrency |

FK từ Draft sang `Hero` dùng `ON DELETE NO ACTION`. Không cung cấp chức năng xóa tướng; ngừng sử dụng bằng `Status = Inactive`.

### 5.2. `HeroLocalizedName`

| Cột | Ràng buộc |
|---|---|
| `HeroId`, `LanguageCode` | PK ghép. `LanguageCode` ∈ `vi, en, th, id, zh-Hant, zh-Hans` (CHECK). |
| `Name` | `nvarchar(100)` |
| `ValueSource` | `Synced` / `Manual` |
| `UpdatedAt` | |

### 5.3. `HeroPosition`

| Cột | Ràng buộc |
|---|---|
| `HeroId`, `Position` | PK ghép. `Position` ∈ `DarkSlayerLane, Jungle, MidLane, DragonLane, Support`. Tên hiển thị lấy từ translation resources (§12, §43). |
| `IsPrimary` | |
| `ValueSource` | `Synced` / `Manual` |

### 5.4. `HeroAsset`

| Cột | Ràng buộc |
|---|---|
| `HeroAssetId` | PK |
| `HeroId`, `AssetType` | `AssetType` ∈ `Avatar`, `SplashArt` |
| `StoragePath` | Đường dẫn tương đối trong storage |
| `OriginalUrl` | URL nguồn (chỉ để truy vết) |
| `ContentHash` | SHA-256 hex. UNIQUE (`HeroId`, `AssetType`, `ContentHash`) |
| `ContentType`, `FileSizeBytes` | |
| `IsCurrent` | Filtered UNIQUE index (`HeroId`, `AssetType`) WHERE `IsCurrent = 1` |
| `ValueSource` | `Synced` / `Manual` |
| `CreatedAt` | |

Ảnh cũ không bị xóa khi có ảnh mới (giữ lịch sử, tránh link hỏng ở client đang mở).

### 5.5. `HeroSyncSource`

| Cột | Ghi chú |
|---|---|
| `HeroSyncSourceId` | PK |
| `Code` | UNIQUE, ví dụ `GARENA_VN_CONFIG` |
| `Name` | |
| `SourceType` | Loại adapter (xem §6.2) |
| `Settings` | `nvarchar(max)` JSON: URL, locale, timeout. **Không chứa secret**; nếu cần secret thì lưu trong secret store/biến môi trường. |
| `IsEnabled` | |

### 5.6. `HeroSourceReference`

| Cột | Ràng buộc |
|---|---|
| `HeroSyncSourceId`, `ExternalId` | PK ghép → **chống trùng lặp ở mức database** |
| `HeroId` | FK. UNIQUE (`HeroSyncSourceId`, `HeroId`) – một tướng chỉ có một External ID trên một nguồn |
| `ExternalSlug` | Optional |
| `LastPayloadHash` | Phát hiện thay đổi |
| `LastSeenAt`, `LastSeenRunId` | Phát hiện tướng không còn trong nguồn |

### 5.7. `HeroSyncRun`

| Cột | Ghi chú |
|---|---|
| `HeroSyncRunId` | PK |
| `HeroSyncSourceId` | FK |
| `Status` | `Running`, `Succeeded`, `PartiallySucceeded`, `Failed` |
| Filtered UNIQUE index | (`HeroSyncSourceId`) WHERE `Status = Running` → **chặn chạy đồng thời tại database** |
| `TriggeredByUserId`, `CorrelationId` | |
| `StartedAt`, `FinishedAt` | |
| `TotalReceived`, `Created`, `Updated`, `Unchanged`, `Failed`, `MissingFromSource`, `AssetsDownloaded`, `AssetsFailed` | |
| `FailureCode`, `FailureMessage` | Lỗi cấp toàn lượt (không chứa stack trace, không chứa secret) |

### 5.8. `HeroSyncRunItem`

| Cột | Ghi chú |
|---|---|
| `HeroSyncRunItemId` | PK |
| `HeroSyncRunId`, `ExternalId`, `HeroId` (nullable) | |
| `Result` | `Created`, `Updated`, `Unchanged`, `Failed`, `Warning`, `MissingFromSource` |
| `ChangedFields` | JSON: `{ field: { old, new } }` |
| `ErrorCode`, `ErrorMessage` | |

Lưu theo bản ghi có thay đổi/lỗi/cảnh báo; `Unchanged` chỉ đếm, không cần lưu từng dòng.

---

## 6. Thiết kế xử lý [Đề xuất]

### 6.1. Kiến trúc trong Modular Monolith

```
Modules/DraftAndHero/
  Domain/          Hero, HeroLocalizedName, HeroPosition, HeroAsset, sync entities, business rules
  Application/     StartHeroSyncCommand, GetHeroSyncRunsQuery, HeroSyncProcessor
  Infrastructure/  EF Core configuration, IHeroSourceAdapter implementations, IHeroAssetStorage (local file system)
  Api/             AdminHeroSyncController, HeroController
```

Phụ thuộc: Identity & Access (permission), Audit (ghi log), Notification (SignalR). Không phụ thuộc Match Operations.

### 6.2. Adapter nguồn dữ liệu

`IHeroSourceAdapter` trả về danh sách chuẩn hóa:

```text
SourceHeroRecord {
  ExternalId, ExternalSlug?,
  Names: { languageCode -> name },
  AvatarUrl?, SplashArtUrl?,
  Positions?: [Position],
  RawPayloadHash
}
```

Lý do có abstraction (không phải áp dụng pattern máy móc): nguồn chính thức hiện **chưa xác định** (OQ-HERO-01), mỗi nguồn ứng viên có định dạng khác nhau (JSON API, HTML, file JSON). Chỉ triển khai adapter cho nguồn được chủ dự án xác nhận.

### 6.3. Luồng đồng bộ

```mermaid
sequenceDiagram
    actor Admin
    participant API as AdminHeroSyncController
    participant DB as SQL Server
    participant Job as Background Job
    participant Src as Hero Source
    participant FS as Local Asset Storage
    participant Hub as SignalR

    Admin->>API: POST /api/admin/hero-sync/runs {sourceCode}
    API->>API: Kiểm tra permission HeroSync.Execute + Session
    API->>DB: INSERT HeroSyncRun(Status=Running)
    alt Đã có run Running (unique index)
        API-->>Admin: 409 HERO_SYNC_ALREADY_RUNNING
    end
    API->>DB: Audit Log (Data Synchronization – Started)
    API-->>Admin: 202 Accepted {runId}
    API->>Job: Enqueue(runId)
    Job->>Src: Fetch (timeout, giới hạn kích thước)
    alt Lỗi kết nối / payload không hợp lệ / danh sách rỗng
        Job->>DB: Run = Failed, FailureCode (không thay đổi dữ liệu tướng)
    else Thành công
        loop Mỗi SourceHeroRecord
            Job->>DB: Tìm HeroSourceReference(SourceId, ExternalId)
            Job->>DB: Transaction: tạo/cập nhật Hero + Names + Positions + Reference
            Job->>FS: Tải ảnh → kiểm tra → hash → lưu file bất biến
            Job->>DB: Transaction: HeroAsset (IsCurrent) + RunItem
        end
        Job->>DB: Đánh dấu MissingFromSource
        Job->>DB: Run = Succeeded / PartiallySucceeded + thống kê
    end
    Job->>DB: Audit Log (Data Synchronization – Completed/Failed)
    Job->>Hub: HeroSyncRunCompleted {runId, status} (sau commit)
```

Ghi chú:

- Chạy nền (Hangfire hoặc `BackgroundService` – chốt ở Phase 01) để không giữ HTTP request trong thời gian tải ảnh.
- Mỗi tướng xử lý trong transaction riêng → lỗi một tướng không rollback tướng khác (giữ hành vi tốt của source tham khảo).
- Sự kiện SignalR chỉ phát sau khi transaction commit (§40); dùng Message Key + Parameters (§43).
- Khi ứng dụng khởi động: các run ở trạng thái `Running` quá hạn được chuyển `Failed` với `FailureCode = HERO_SYNC_INTERRUPTED` (xử lý Server Restart – §47).

### 6.4. Quy tắc định danh, chống trùng lặp và cập nhật

| Rule ID | Nội dung |
|---|---|
| BR-HERO-001 | Tướng được định danh nội bộ bằng `HeroId`/`HeroCode`, không thay đổi khi đổi tên, đổi ảnh hoặc đổi nguồn. |
| BR-HERO-002 | Đồng bộ chỉ khớp tướng bằng (`SourceId`, `ExternalId`). Không khớp bằng tên hoặc so khớp gần đúng. |
| BR-HERO-003 | Lần đầu liên kết một nguồn với dữ liệu đã có: chỉ tự liên kết khi tên chuẩn hóa (trim, không phân biệt hoa thường, bỏ dấu) khớp **duy nhất một** tướng chưa có reference từ nguồn đó. Nhiều ứng viên → RunItem `Failed` mã `HERO_SYNC_AMBIGUOUS_MATCH`, không tạo mới, chờ Admin liên kết thủ công. |
| BR-HERO-004 | Uniqueness được đảm bảo bằng ràng buộc database (§5.6), không chỉ bằng kiểm tra trong code. |
| BR-HERO-005 | Trường có `ValueSource = Manual` không bị đồng bộ ghi đè (nguyên tắc §7.4). |
| BR-HERO-006 | Nguồn trả giá trị rỗng/thiếu → giữ giá trị hiện có. |
| BR-HERO-007 | Không xóa tướng. Tướng không còn xuất hiện trong nguồn chỉ được ghi nhận `MissingFromSource`; việc chuyển `Inactive` do Admin quyết định (OQ-HERO-06). |
| BR-HERO-008 | Draft lịch sử tham chiếu `HeroId`; đổi tên/ảnh không làm thay đổi dữ liệu Draft đã lưu. |
| BR-HERO-009 | Đồng bộ không thay đổi cấu hình bật/tắt tướng theo giải đấu. |
| BR-HERO-010 | Tại một thời điểm chỉ có một lượt đồng bộ `Running` cho mỗi nguồn (unique index). |
| BR-HERO-011 | Thay đổi được phát hiện bằng `LastPayloadHash`; bản ghi không đổi được tính `Unchanged`, không ghi DB. |

### 6.5. Hình ảnh

| Bước | Quy tắc |
|---|---|
| Tải | `IHttpClientFactory`, timeout (ví dụ 30s – Technical Proposal), giới hạn kích thước (ví dụ 10 MB – Technical Proposal), chỉ `http/https`. |
| Kiểm tra | Xác định định dạng bằng magic bytes (JPEG, PNG, WebP, GIF), không tin `Content-Type`/đuôi URL. |
| Lưu | `hero-assets/{HeroCode}/{assetType}/{sha256}.{ext}` – ghi file tạm rồi move; tên file theo hash → idempotent, không ghi đè, cache-busting tự nhiên. |
| Cập nhật DB | Chỉ sau khi file đã lưu thành công; hash trùng ảnh hiện tại → không đổi. |
| Lỗi tải | Giữ ảnh hiện tại, RunItem `Warning` mã `HERO_ASSET_DOWNLOAD_FAILED`. **Không** lưu URL ngoài làm ảnh hiển thị. |
| Phục vụ | Endpoint đọc file theo `HeroAssetId` (không nhận đường dẫn từ client → tránh path traversal), `Cache-Control: immutable`; có thể để Nginx phục vụ trực tiếp. |
| Offline | Storage nằm trên volume của Local Server (Docker volume) → khả dụng khi mất Internet (§14, §41.1). |

### 6.6. Đa ngôn ngữ

- Lưu tên theo từng `LanguageCode` trong `HeroLocalizedName`.
- Thứ tự fallback hiển thị: ngôn ngữ của tài khoản → `en` → `DefaultName` (Technical Proposal).
- API trả danh sách tên theo ngôn ngữ (hoặc tên đã resolve theo ngôn ngữ người dùng), Frontend không hardcode tên tướng.
- Ngôn ngữ nguồn không cung cấp: Admin nhập thủ công (`ValueSource = Manual`). Nguồn dữ liệu cho từng ngôn ngữ: OQ-HERO-03.

### 6.7. Xử lý lỗi

| Tình huống | Hành vi | Mã lỗi |
|---|---|---|
| Không phân giải DNS / timeout / HTTP 5xx | Run `Failed`, không thay đổi dữ liệu tướng | `HERO_SOURCE_UNREACHABLE` |
| HTTP 4xx | Run `Failed` | `HERO_SOURCE_REJECTED` |
| Payload sai định dạng | Run `Failed` | `HERO_SOURCE_INVALID_PAYLOAD` |
| Payload rỗng (0 tướng) | Run `Failed`, không đánh dấu MissingFromSource hàng loạt | `HERO_SOURCE_EMPTY` |
| Lỗi một tướng (thiếu ExternalId, tên rỗng, lỗi DB) | RunItem `Failed`, tiếp tục; run `PartiallySucceeded` | `HERO_SYNC_ITEM_INVALID`, `HERO_SYNC_ITEM_FAILED` |
| Nhiều tướng khớp khi liên kết lần đầu | RunItem `Failed` | `HERO_SYNC_AMBIGUOUS_MATCH` |
| Lỗi tải ảnh / ảnh không hợp lệ | RunItem `Warning`, giữ ảnh cũ | `HERO_ASSET_DOWNLOAD_FAILED`, `HERO_ASSET_INVALID` |
| Đang có run khác | HTTP 409 | `HERO_SYNC_ALREADY_RUNNING` |
| Server restart giữa chừng | Run `Failed` khi khởi động lại | `HERO_SYNC_INTERRUPTED` |

Retry: không tự động retry cả lượt (Admin chạy lại; nhờ idempotency nên chạy lại an toàn). Retry giới hạn (ví dụ 2 lần, backoff) cho từng request tải ảnh – Technical Proposal. Không dùng `catch` rỗng; ghi Serilog với `CorrelationId`.

### 6.8. Phân quyền

| Permission | Admin | Referee Lead | Khác |
|---|---|---|---|
| `HeroSync.Execute` | ✔ | ✘ | ✘ |
| `HeroSync.ViewHistory` | ✔ | ✘ | ✘ |
| `Heroes.View` | ✔ | ✔ | Theo Role/ngữ cảnh |
| `Heroes.ManageAvailability` (theo giải) | ✔ | ✔ | ✘ |

Căn cứ: §39.5 (Hero Synchronization – Admin), §39.4 (Hero Availability Management – Referee Lead). Chỉnh sửa thủ công tên/ảnh/vị trí: đề xuất cùng quyền với Hero Synchronization (Admin) – cần xác nhận khi lập Permission Matrix.

### 6.9. Audit Log

Ghi nhận theo nhóm "Data Synchronization" (§42): bắt đầu, kết thúc (trạng thái + thống kê), thất bại; chỉnh sửa thủ công tướng (Old/New Value). Không lưu payload thô, secret hoặc token.

### 6.10. API đề xuất

| Method | Route | Mô tả |
|---|---|---|
| `POST` | `/api/admin/hero-sync/runs` | Bắt đầu đồng bộ → `202 {runId}` |
| `GET` | `/api/admin/hero-sync/runs` | Lịch sử đồng bộ (phân trang) |
| `GET` | `/api/admin/hero-sync/runs/{runId}` | Chi tiết + thống kê |
| `GET` | `/api/admin/hero-sync/runs/{runId}/items` | Danh sách thay đổi/lỗi |
| `GET` | `/api/heroes` | Danh sách tướng (tên đa ngôn ngữ, vị trí, asset id, status) |
| `GET` | `/api/hero-assets/{heroAssetId}` | File ảnh |

SignalR: `HeroSyncRunCompleted` gửi tới group Admin (chi tiết đưa vào SignalR Event Specification).

### 6.11. Local-first

- Toàn bộ danh sách tướng và file ảnh lưu tại database + volume của Local Server → Draft Editor hoạt động khi mất Internet.
- Bản thân thao tác đồng bộ cần Internet; thất bại khi offline được ghi nhận như lỗi nguồn, không ảnh hưởng dữ liệu hiện có.
- Vị trí chạy đồng bộ (Cloud rồi phân phối xuống Local, hay chạy trực tiếp tại Local trước giải) và cách đồng bộ catalog tướng Local ↔ Cloud: OQ-HERO-07. Thiết kế đã có `RowVersion`, `UpdatedAt`, `ContentHash` để phục vụ đồng bộ idempotent ở Phase 06.

---

## 7. Test scenarios

| ID | Kịch bản | Kết quả mong đợi |
|---|---|---|
| TC-HERO-SYNC-01 | Đồng bộ lần đầu với nguồn có N tướng | N tướng `Created`, mỗi tướng có Reference, Avatar lưu local |
| TC-HERO-SYNC-02 | Chạy lại với dữ liệu không đổi | 0 Created, 0 Updated, N Unchanged; không file ảnh mới |
| TC-HERO-SYNC-03 | Nguồn đổi tên một tướng | `HeroId` giữ nguyên, tên cập nhật, Draft lịch sử vẫn liên kết |
| TC-HERO-SYNC-04 | Nguồn thêm tướng mới | Chỉ tướng mới `Created` |
| TC-HERO-SYNC-05 | Nguồn đổi ảnh | Asset mới `IsCurrent`, asset cũ vẫn tồn tại |
| TC-HERO-SYNC-06 | Hai request sync đồng thời | Một `202`, một `409 HERO_SYNC_ALREADY_RUNNING` |
| TC-HERO-SYNC-07 | Nguồn không truy cập được | Run `Failed`, dữ liệu tướng không đổi |
| TC-HERO-SYNC-08 | Nguồn trả danh sách rỗng | Run `Failed HERO_SOURCE_EMPTY`, không đánh dấu missing hàng loạt |
| TC-HERO-SYNC-09 | Một tướng trong payload thiếu ID | RunItem `Failed`, các tướng khác vẫn xử lý, run `PartiallySucceeded` |
| TC-HERO-SYNC-10 | Tải ảnh lỗi / file không phải ảnh | Giữ ảnh cũ, RunItem `Warning` |
| TC-HERO-SYNC-11 | Tướng bị xóa khỏi nguồn | `MissingFromSource`, tướng không bị xóa, Status không tự đổi |
| TC-HERO-SYNC-12 | Tên đã chỉnh thủ công | Sync không ghi đè |
| TC-HERO-SYNC-13 | Hai tướng cùng tên chuẩn hóa khi liên kết lần đầu | `HERO_SYNC_AMBIGUOUS_MATCH`, không tạo trùng |
| TC-HERO-SYNC-14 | Referee Lead / Referee gọi API sync | `403` |
| TC-HERO-SYNC-15 | Server restart khi đang sync | Run chuyển `Failed HERO_SYNC_INTERRUPTED`, chạy lại thành công |
| TC-HERO-SYNC-16 | Mất Internet, mở Draft Editor | Danh sách tướng + ảnh hiển thị đầy đủ từ Local Server |
| TC-HERO-SYNC-17 | Truy cập ảnh bằng đường dẫn `../` | Không thể (route chỉ nhận `HeroAssetId`) |
| TC-HERO-SYNC-18 | Tướng đang được tắt ở giải X | Sau sync vẫn bị tắt ở giải X, giải Y không ảnh hưởng |

---

## 8. Điều kiện để bắt đầu triển khai

1. ~~Chủ dự án trả lời **OQ-HERO-01**~~ – Đã có nguồn (§9).
2. Phase 01 hoàn thành phần nền tảng mà tính năng phụ thuộc: solution structure, Database Foundation, Authentication/Permission, Audit Foundation, Localization, cơ chế background job.
3. OQ-HERO-03, 05, 06, 07, 08 có thể trả lời song song; nếu chưa có câu trả lời, phần tương ứng chỉ hỗ trợ nhập thủ công và không đưa giả định vào production code (§54 Step 6).

---

## 9. Nguồn `lienquan.garena.vn` – đặc tả cào dữ liệu

Nguồn do chủ dự án cung cấp ngày 2026-12-02. Đã kiểm chứng bằng script thăm dò (không phải production code) cùng ngày: tải trang danh sách và toàn bộ 130 trang chi tiết, giãn cách 0,7 giây/request.

### 9.1. Kết quả kiểm chứng

| Kiểm tra | Kết quả |
|---|---|
| Trang danh sách | HTTP 200, HTML render sẵn phía server (không cần chạy JavaScript), **không cần cookie**. |
| `robots.txt` | `User-agent: * / Disallow:` – không chặn. |
| REST API WordPress (`/wp-json/wp/v2/types`) | HTTP 403 – không dùng được, phải parse HTML. |
| Số tướng | 130 phần tử; 0 lỗi khi đọc trang chi tiết. |
| Avatar | 130/130, JPEG 200×200, cùng domain. |
| Splash Art | 130/130, lấy từ skin mặc định trên trang chi tiết, JPEG 1920×1080. |
| Class tướng | 6 loại: 28 Đấu sĩ, 29 Pháp sư, 30 Trợ thủ, 31 Đỡ đòn, 32 Sát thủ, 33 Xạ thủ. 2 tướng có 2 class (Grakk, Gildur). |
| Vị trí (lane) | **Không có** trên cả trang danh sách và trang chi tiết. |
| Ngôn ngữ | Chỉ tiếng Việt. Đa số tên giống tên quốc tế; một số tên Việt hóa: Ngộ Không, Điêu Thuyền, Triệu Vân, Lữ Bố. |
| So với snapshot `heroes.json` cũ | Thêm 4 tướng mới (Dyadia, Evita, Flowborn, Tamyn); 6 tướng đổi ký tự nháy `'` → `’` trong tên. |
| **Bất thường** | `Flowborn` xuất hiện 2 lần (`/d/flowborn/` – Xạ thủ, `/d/flowborn-2/` – Pháp sư), khác avatar, chung Splash Art → **OQ-HERO-08: đã quyết định là hai tướng riêng** (hai `Hero`, hai lựa chọn Ban/Pick độc lập; tên trùng được phép). |

### 9.2. Cấu trúc HTML và ánh xạ dữ liệu

Trang danh sách – mỗi tướng là một thẻ:

```html
<a href="https://lienquan.garena.vn/hoc-vien/tuong-skin/d/{pathId}/"
   class="st-heroes__item" data-keyword="{keyword}" data-type="[29]" data-tag="">
  <div class="st-heroes__item--img"><img src="{avatarUrl}" alt="{name}"></div>
  <h2 class="st-heroes__item--name">{name}</h2>
</a>
```

Nhãn class: phần tử có `data-id="{typeId}"` trên cùng trang.

Trang chi tiết (`href` ở trên):

```html
<section class="hero__skins">
  <div class="hero__skins--detail active" id="heroSkin-1">
    <h3>{tên tướng}</h3>
    <picture><img src="{splashUrl}"></picture>
  </div>
  <div class="hero__skins--detail" id="heroSkin-2">...skin khác...</div>
</section>
```

| Trường AMOS | Lấy từ | Ghi chú |
|---|---|---|
| `ExternalId` | `{pathId}` – đoạn path sau `/tuong-skin/d/` | Duy nhất 130/130. `data-keyword` **không duy nhất** (Flowborn) nên không dùng làm khóa. |
| `ExternalSlug` | `data-keyword` | Lưu để truy vết; HTML entity phải decode (`&#8217;` → `’`). |
| Tên `vi` | `<h2 class="st-heroes__item--name">` | Decode HTML entity, gộp khoảng trắng, trim. Lưu nguyên ký tự gốc. |
| Class tướng | `data-type` (danh sách số) | Lưu dạng tham chiếu; ảnh hưởng Position xem OQ-HERO-05. |
| Avatar | `.st-heroes__item--img img[src]` | |
| Splash Art | `#heroSkin-1 picture img[src]` trên trang chi tiết | Skin mặc định. Không lấy các skin khác (ngoài phạm vi). |
| `data-tag` | – | Chỉ 3 tướng có giá trị (485, 495), không rõ ý nghĩa → bỏ qua. |

### 9.3. Quy tắc bổ sung cho nguồn HTML

| Rule ID | Nội dung |
|---|---|
| BR-HERO-012 | Parser dùng thư viện HTML DOM (ví dụ AngleSharp), không dùng regex như source tham khảo. |
| BR-HERO-013 | Một phần tử thiếu `pathId`, tên hoặc avatar → RunItem `Failed HERO_SYNC_ITEM_INVALID`, tiếp tục phần tử khác. |
| BR-HERO-014 | Chốt chặn thay đổi cấu trúc trang: nếu số tướng đọc được = 0, hoặc thấp hơn ngưỡng so với số tướng đang liên kết với nguồn (đề xuất 80% – Technical Proposal), run `Failed HERO_SOURCE_STRUCTURE_CHANGED` và **không ghi bất kỳ thay đổi nào**. |
| BR-HERO-015 | Trùng `ExternalId` trong cùng một payload → các phần tử trùng `Failed`, không tạo tướng. |
| BR-HERO-016 | Khi `pathId` cũ biến mất và xuất hiện `pathId` mới có tên chuẩn hóa (bỏ dấu, thống nhất `'`/`’`, không phân biệt hoa thường) khớp **duy nhất** tướng đó → cập nhật `ExternalId` cho tướng hiện có, RunItem `Warning HERO_SYNC_EXTERNAL_ID_CHANGED`. Không khớp duy nhất → xử lý như tướng mới + tướng cũ `MissingFromSource`. |
| BR-HERO-017 | Lỗi đọc trang chi tiết của một tướng → vẫn cập nhật thông tin từ trang danh sách, giữ Splash Art hiện có, RunItem `Warning HERO_SOURCE_DETAIL_FAILED`. |
| BR-HERO-018 | Request tới nguồn: tuần tự, giãn cách cấu hình được (mặc định đề xuất 500 ms), timeout, User-Agent định danh hệ thống; không gửi cookie trình duyệt. |
| BR-HERO-019 | Chỉ tải ảnh từ host thuộc cấu hình nguồn (`lienquan.garena.vn`); URL ảnh trỏ host khác → `Warning`, không tải. |

### 9.4. Lưu ý

- Nguồn là website hiển thị, không phải API công bố → có thể thay đổi giao diện bất kỳ lúc nào. BR-HERO-014 và lịch sử đồng bộ giúp phát hiện sớm; dữ liệu hiện có không bị ảnh hưởng khi parse lỗi.
- Một lượt đồng bộ đầy đủ gồm 1 + N request trang (N ≈ 130) và tối đa 2N request ảnh (bỏ qua tải lại khi hash không đổi chỉ áp dụng sau khi tải; có thể tối ưu bằng so sánh URL ảnh trước khi tải – Technical Proposal). Ước tính 2–4 phút, phù hợp chạy nền.
- Hình ảnh và tên tướng thuộc bản quyền Garena; việc sử dụng trong hệ thống vận hành giải đấu do chủ dự án xác nhận quyền sử dụng.

---

## 10. Implementation notes (2026-12-02)

Code: `src/backend/Amos.Modules.Heroes` (schema `hero`), tests: `tests/Amos.Modules.Heroes.Tests`. Decisions taken during implementation:

| Topic | Decision |
|---|---|
| Names | Sync writes only `Hero.DefaultName` (OQ-HERO-03). `HeroLocalizedName` rows are Admin-entered (`Manual`). `Hero.DefaultNameSource` (new column) lets Admin pin a default name (e.g. the two Flowborn heroes); `PUT /default-name` with `name: null` hands it back to sync. |
| Classes | `HeroClass` (`Code = {SourceCode}-{data-id}`, e.g. `LIENQUAN_VN-28`) + `HeroClassAssignment`. Class icons are `HeroAsset` rows with `AssetType = ClassIcon`, `HeroClassId` set (CHECK: exactly one owner), stored under `hero-assets/_classes/{ClassCode}/ClassIcon/`. Class changes are logged as run items with `ExternalId = "class:{id}"` and are not counted in hero counters. A `data-type` id not in the class list → Warning `HERO_SYNC_UNKNOWN_CLASS`. |
| Positions | Manual only (`ValueSource = Manual`), never derived from class (OQ-HERO-05). |
| Hero code | Generated once from the normalized name (`NGO-KHONG`, `ELANDORR`); duplicates get `-2`, `-3` (`FLOWBORN-2`). Which Flowborn gets the suffix depends on list order at first sync; codes are opaque identifiers. |
| §6.7 vs BR-HERO-014 | 0 items → `HERO_SOURCE_EMPTY` (TC-HERO-SYNC-08); list container missing, all items invalid, or valid items < `MinHeroRatio` × linked heroes → `HERO_SOURCE_STRUCTURE_CHANGED`. Checked before any write (classes included). |
| Change detection | `LastPayloadHash` skips unchanged heroes. The hash is stored as `NULL` when a detail page or image failed, so the next run retries. A hero whose hash changed but has no effective field/asset change is counted `Unchanged`. Images are not re-downloaded when the source URL equals the current asset's `OriginalUrl`. |
| Re-link (BR-HERO-016) | Compares against `HeroSourceReference.LastSourceName` (new column, last name read from the source) so a manual `DefaultName` does not block re-linking. Unique in both directions, otherwise new hero + old `MissingFromSource`. |
| Manual assets | An Admin upload (`ValueSource = Manual`) is never replaced by sync; `POST /api/heroes/{id}/assets/{type}/restore-synced` returns the asset to sync control. |
| Run status | Item `Failed` → run `PartiallySucceeded`; warnings alone keep `Succeeded` (counted in new column `HeroSyncRun.Warnings`). |
| Execution | `POST` inserts the run (filtered unique index `UX_HeroSyncRuns_Source_Running` → 409) + audit "Started" in one `SaveChanges`, then enqueues to an in-memory `Channel`; `HeroSyncWorker` (`BackgroundService`) processes runs sequentially in a system scope and, in `StartAsync`, marks leftover `Running` runs `HERO_SYNC_INTERRUPTED`. Progress counters are updated after each hero. Completion publishes `heroSync.completed {runId,status}` to `role:Admin` through the outbox and audits "Completed"/"Failed" as System. |
| Transactions | Each hero/class is applied in one transaction run through the EF execution strategy (retry-safe). The previous current asset is un-flagged with `ExecuteUpdate` before the new one is inserted, so the filtered unique index is never violated. |
| Additional error codes | `HERO_SYNC_DUPLICATE_EXTERNAL_ID` (BR-HERO-015), `HERO_SYNC_UNKNOWN_CLASS`, `HERO_SYNC_UNEXPECTED_ERROR`, `HERO_SYNC_SOURCE_NOT_FOUND`, `HERO_SYNC_SOURCE_DISABLED`, `HERO_SYNC_SOURCE_SETTINGS_INVALID`, `HERO_SYNC_RUN_NOT_FOUND`, `HERO_ASSET_TOO_LARGE`, `HERO_ASSET_HOST_NOT_ALLOWED` (BR-HERO-019), `HERO_ASSET_NOT_FOUND`, `HERO_ASSET_TYPE_INVALID`, `HERO_ASSET_FILE_REQUIRED`, `HERO_NOT_FOUND`, `HERO_LANGUAGE_INVALID`, `HERO_POSITION_INVALID`, `HERO_POSITION_DUPLICATE`, `HERO_PRIMARY_POSITION_MULTIPLE`, `HERO_STATUS_INVALID`. |
| Settings | `HeroSyncSources.Settings` JSON: `listUrl`, `allowedHosts`, `requestDelayMs` (500), `requestTimeoutSeconds` (30), `minHeroRatio` (0.8), `maxPageBytes` (5 MB), `maxImageBytes` (10 MB), `imageRetryCount` (2), `imageRetryDelayMs` (1000), `userAgent` (`AMOS-HeroSync/1.0`). Upload limit: configuration `Heroes:MaxUploadBytes` (10 MB). Storage root: `Storage:Root`. |
