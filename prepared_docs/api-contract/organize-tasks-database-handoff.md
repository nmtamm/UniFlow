# Organize tasks — bàn giao cho nhóm database

Tài liệu này mô tả cách lưu bản nháp phân Sprint và Purpose cho **Organize tasks**. Các ví dụ dùng dữ liệu giả. Danh sách route HTTP nằm trong [Task Board API contract](task-board-api-contract.md#project-data-and-task-organization).

## 1. Task chính thức và bản nháp

Task chính thức nằm trong bảng `Task`. Cập nhật `Task.sprint_id` hoặc `Task.purpose_id` nghĩa là việc gán đã có hiệu lực trên Task Board.

Bản nháp là danh sách dự kiến gán task vào một đích. Mỗi cặp `(project_id, kind)` có tối đa một bản nháp đang mở. `kind` là `sprint` hoặc `purpose`. Hai loại có vòng đời độc lập, kể cả khi cùng chứa một task.

| Thao tác trên UI | Ảnh hưởng |
| --- | --- |
| Chọn đích trong **Needs a suggestion** | Lưu lựa chọn vào bản nháp bằng `PUT`. |
| Bấm **Get suggestions** | Gọi `POST` để backend nhờ AI đề xuất thêm. Backend gộp kết quả vào bản nháp rồi lưu. |
| Bấm **Apply** | Duyệt cả bản nháp đang xem. Lựa chọn thủ công trong tab AI và lựa chọn do AI sinh đi chung qua Apply. |
| Chọn đích ở tab **Choose manually** và bấm lưu | Gán ngay vào task chính thức. Backend chỉ ghi các task còn chưa có đích của loại đó; nếu một task trong đợt đã bị gán ở nơi khác, cả đợt trả `409` và không ghi gì. Nếu task có trong bản nháp cùng loại, gỡ lựa chọn đó khỏi bản nháp. |

## 2. Dữ liệu cần giữ

| Phần | Nội dung và ràng buộc |
| --- | --- |
| Bản nháp | `project_id`, `kind`, `proposal_id` và `revision`. `proposal_id` ổn định trong vòng đời bản đó. `revision` bắt đầu từ 1, tăng một lần mỗi lần bản nháp đổi. Một bản nháp rỗng vẫn có thể được dùng tiếp. |
| Đích gán | Khóa `sprint_key` hoặc `purpose_key` duy nhất trong bản nháp. Nếu đích đã tồn tại, trường `sprint_id` hoặc `purpose_id` là ID thật, thuộc cùng project. Nếu ID là `null`, đích chỉ được tạo chính thức khi Apply và có task sử dụng nó. |
| Lựa chọn cho task | `task_id` và khóa đích. Một task có tối đa một lựa chọn trong mỗi bản nháp. Khóa phải trỏ tới đích trong cùng bản. Khi manager chọn **No sprint** hoặc **No purpose**, frontend gửi bản đầy đủ đã bỏ lựa chọn đó. |

Đích Sprint mới cần `name`, `start_date` và `end_date`, với ngày kết thúc từ ngày bắt đầu trở đi. `description` là tùy chọn. Với Purpose, `description` là tên hiển thị và phải có nội dung. Các bảng có thể lưu bản nháp dưới dạng các bản ghi liên kết hoặc một cấu trúc tương đương, miễn giữ đúng các ràng buộc trên.

Trong [schema hiện tại](../../src/database/schema.sql#L309), `Temp_Sprint` và `Temp_Purpose` có các cột mô tả đích mới theo project. Chỉ hai bảng đó chưa đủ để biết đích thuộc bản nháp nào, phiên bản hiện tại là bao nhiêu hoặc task nào đang trỏ tới đích. Cần lưu thêm các quan hệ ở bảng trên dù dùng lại hai bảng này hay chọn cấu trúc khác.

## 3. Các hàm lưu trữ

Code hiện gọi qua [`PendingProposalRepository`](../../src/backend/app/services/organization/pending_repository.py). Backend dùng kho trong bộ nhớ và để comment tại các điểm nối SQL. Phần chọn ứng viên, gộp AI, xử lý xung đột và định dạng response nằm trong [dịch vụ bản nháp](../../src/backend/app/services/organization/pending.py).

Mỗi instance repository Python đã gắn với một `kind`, vì vậy chữ ký phương thức Python không lặp lại tham số này. Các chữ ký SQL bên dưới ghi rõ `kind` để xác định đúng phạm vi lưu trữ. Các hàm SQL đọc task chưa gán và đọc đích chính thức đã nằm trong [repository nghiệp vụ](../../src/backend/app/services/organization/repository.py).

Bản tham chiếu cho các lệnh SQL cũng đã nằm sẵn trong class `OrganizationRepository` của repository nghiệp vụ, nhóm database có thể dùng lại trực tiếp phần điều kiện WHERE:

- `assign_tasks_to_sprint` / `assign_tasks_to_purpose` chạy trong một transaction (`autocommit = False`), chỉ cập nhật task cùng project, `personal = 0` và trường gán đang `NULL`. Nếu một task trong đợt không còn thỏa điều kiện, toàn bộ đợt trả `409` và rollback. Comment nối dọn bản nháp (`remove_tasks_from_pending_proposal(cursor, project_id, kind, task_ids)`) đã đặt sẵn trong hai hàm này, ngay trước `commit`.
- `apply_sprint_proposal_to_db` / `apply_purpose_proposal_to_db` chỉ tạo đích mới khi có assignment sử dụng đích đó, cập nhật task với cùng điều kiện `NULL` như trên, và rollback cả transaction nếu một task không còn hợp lệ.

Toàn bộ route đều có test tích hợp chạy xanh tại [`tests/test_organize_api.py`](../../src/backend/tests/test_organize_api.py) (mock repository), adapter SQL có thể đối chiếu hành vi theo bộ test này.

### `load_pending_proposal(project_id, kind)`

- **Đầu vào:** ID project và loại đề xuất.
- **Đầu ra:** Bản nháp đầy đủ gồm ID, phiên bản, đích và các lựa chọn, hoặc `null`.
- **Tác động:** Chỉ đọc. Dịch vụ lấy thêm danh sách task đủ điều kiện từ bảng `Task` để tạo response GET. Một task đủ điều kiện phải thuộc project, là task chính thức (`personal = 0`) và có trường gán của loại đang xét là `NULL`. GET lọc các lựa chọn không còn đủ điều kiện ra khỏi response, giữ nguyên bản lưu và `revision`. `remaining_task_count` đếm các task đủ điều kiện chưa có lựa chọn trong bản nháp.

### `save_pending_proposal(project_id, kind, expected, targets, assignments)`

- **Đầu vào:** Cặp project và loại, phiên bản dự kiến, danh sách đích và danh sách lựa chọn đầy đủ sau khi backend kiểm tra. `expected` là `null` khi mong đợi chưa có bản nháp, hoặc là cặp `{ "proposal_id": "...", "revision": 2 }` khi sửa bản hiện có.
- **Đầu ra:** Bản đã lưu với ID và phiên bản mới. Trả xung đột `409` nếu trạng thái thực tế không khớp `expected`.
- **Tác động:** So phiên bản và ghi bản nháp trong cùng transaction. Khi tạo lần đầu, cấp ID và `revision: 1`. Khi sửa, giữ ID và tăng phiên bản. Thay toàn bộ đích và lựa chọn của bản nháp. Nếu xung đột, giữ nguyên bản hiện tại. Hàm này không gán task và không tạo Sprint/Purpose chính thức.

Hai route cùng dùng hàm lưu này. `PUT` lưu bản manager đã sửa. `POST` gọi AI bên ngoài transaction, gộp kết quả với bản chờ ở dịch vụ rồi lưu bằng cùng phiên bản dự kiến. Nếu bản nháp đổi trong lúc chờ AI, việc lưu trả `409`. Database nhận bản đầy đủ đã gộp, không phải tự gọi AI hoặc tự suy ra cách gộp.

### `remove_tasks_from_pending_proposal(cursor, project_id, kind, task_ids)`

- **Đầu vào:** Cursor của transaction đang gán tay, project, loại đề xuất và các ID task vừa cập nhật thành công trong transaction đó.
- **Đầu ra:** Không cần trả dữ liệu cho HTTP. Route trả `204` sau khi transaction bên ngoài commit.
- **Tác động:** Gỡ đúng các lựa chọn có task ID khớp. Giữ các lựa chọn khác và ID bản nháp. Tăng `revision` một lần nếu đã gỡ ít nhất một lựa chọn. Nếu project chưa có bản nháp cùng loại hoặc không có ID nào khớp, không đổi gì. Nếu cuối cùng không còn lựa chọn, giữ bản nháp rỗng để có thể dùng tiếp.

Đặt lời gọi vào [transaction gán tay](../../src/backend/app/services/organization/repository.py) **trước commit**, cùng cursor với lệnh cập nhật các task. Nếu có task đã được gán ở nơi khác hoặc cả đợt ghi thất bại, rollback cả việc gán và việc dọn bản nháp. Hiện tại bước dọn RAM chạy sau SQL commit. Khi nối hook SQL trong transaction, adapter SQL để transaction đó chịu trách nhiệm dọn bản nháp, tránh dọn lại sau commit.

### `apply_pending_proposal(project_id, kind, expected, targets, assignments)`

- **Đầu vào:** Project, loại, cặp ID và phiên bản dự kiến, các đích được tham chiếu và các lựa chọn đã được dịch vụ chuẩn bị từ bản nháp. HTTP Apply chỉ nhận `proposal_id` trên URL và `expected_revision` trong body. Backend lấy nội dung đã lưu để truyền cho database.
- **Đầu ra:** Thành công trả `200` với `{"status": "persisted"}` sau khi SQL commit. Hiện tại Apply kiểm tra bản nháp, giữ bản nháp trong RAM và trả `200` với `{"status": "not_persisted"}`. Sai ID hoặc phiên bản, hoặc task/đích vừa thay đổi, trả `409`. Bản nháp không có lựa chọn trả `422`.
- **Tác động:** Trong một transaction, so phiên bản hiện tại, kiểm tra toàn bộ task vẫn đủ điều kiện và các đích đã tồn tại vẫn thuộc project. Tạo các đích mới được dùng, ánh xạ khóa đích sang ID thật, cập nhật các task, rồi xóa bản nháp. Mỗi cập nhật task phải có điều kiện project, task chính thức và trường gán vẫn `NULL`. Nếu một cập nhật không thực hiện được, rollback cả đợt, kể cả đích mới vừa tạo. Không xóa bản chờ khi ghi thất bại.

Dịch vụ hiện đã kiểm tra trước khi gọi hàm Apply. Nếu phát hiện task hoặc đích không còn hợp lệ, nó lưu lại các lựa chọn còn hợp lệ ở phiên bản mới rồi trả `409` để manager duyệt lại. Nếu xung đột chỉ vì gửi phiên bản cũ, nó giữ nguyên bản mới nhất. SQL vẫn phải kiểm tra lại trong transaction, vì dữ liệu có thể đổi giữa lần kiểm tra của dịch vụ và lần ghi. Khóa RAM hiện tại chỉ điều phối trong một tiến trình, không thay thế kiểm tra phiên bản và transaction trong SQL.

Nếu task đổi đúng giữa bước kiểm tra và bước ghi SQL, transaction Apply rollback và trả `409`. Bản nháp vẫn còn để dịch vụ có thể đối chiếu lại ở lần gọi sau. Chỉ trả `persisted` sau khi toàn bộ transaction commit.

Hai hàm hiện có `apply_sprint_proposal_to_db` và `apply_purpose_proposal_to_db` chứa logic ghi đích và cập nhật task chính thức. Chúng tự mở kết nối và commit. Khi dùng lại, cần đưa phần ghi đó vào transaction chung của Apply để việc xóa bản nháp nằm trước cùng một commit.

## 4. Ví dụ xuyên suốt với Sprint

Project `7` có task `41`, `42`, `43` đều chưa có Sprint. Sprint `11` và `19` đã tồn tại trong project.

1. Mở **Suggest with AI**. `GET /api/projects/7/sprint-proposals` trả `{ "proposal": null, "remaining_task_count": 3 }`.
2. Manager chọn Sprint 11 cho task 42 trong **Needs a suggestion**. Frontend gửi `PUT /api/projects/7/sprint-proposals` với body dưới đây. Backend lưu bản `sp-example`, phiên bản 1, còn 2 task cần đề xuất. `Task.sprint_id` của 42 vẫn là `NULL`.

   ```json
   {
     "expected_proposal": null,
     "sprints": [
       {
         "sprint_key": "sprint-11",
         "sprint_id": 11,
         "name": "Sprint 2",
         "start_date": "2026-12-07",
         "end_date": "2026-12-13"
       }
     ],
     "assignments": [{ "task_id": 42, "sprint_key": "sprint-11" }]
   }
   ```

3. Manager bấm **Get suggestions**. `POST /api/projects/7/sprint-proposals` gửi `{ "expected_proposal": { "proposal_id": "sp-example", "revision": 1 } }`. Backend chỉ đưa 41 và 43 vào AI. Giả sử AI chọn Sprint 11 cho 41 và đưa 43 vào Sprint mới có khóa `new-1`, tên **Sprint 3**, từ ngày 14 đến ngày 20 tháng 12. Bản lưu sau khi gộp có phiên bản 2, chứa `41 → sprint-11`, `42 → sprint-11`, `43 → new-1`. Số task cần đề xuất là 0.
4. Manager chuyển sang **Choose manually**. `POST /api/projects/7/sprint-assignments` gửi `{ "sprint_id": 19, "task_ids": [41] }`. SQL gán 41 vào Sprint 19. Bản nháp vẫn là `sp-example`, tăng lên phiên bản 3 và chỉ còn lựa chọn của 42, 43.
5. Nếu modal cũ gửi Apply với `{ "expected_revision": 2 }`, backend trả `409` và giữ phiên bản 3. GET lại sẽ hiện 42 và 43. Manager duyệt phiên bản 3 bằng `POST /api/projects/7/sprint-proposals/sp-example/apply` với `{ "expected_revision": 3 }`.
6. **Khi nối SQL đầy đủ**, Apply tạo Sprint 3, ví dụ nhận ID 27. Trong cùng transaction, gán 42 vào Sprint 11, gán 43 vào Sprint 27, rồi xóa bản nháp. Task 41 vẫn ở Sprint 19. API trả `200` với `{"status": "persisted"}`. GET kế tiếp trả `proposal: null` và `remaining_task_count: 0`.

**Trường hợp task đổi ngoài luồng Organize tasks:** Nếu 43 được gán qua một luồng khác sau bước 4, GET có thể chỉ hiện 42 trong khi bản lưu vẫn chứa 43. Apply phiên bản 3 phải phát hiện thay đổi đó, giữ lựa chọn của 42 ở phiên bản 4 và trả `409` để manager duyệt lại. Không ghi một phần task ở request này.

**Trong backend hiện tại**, bước 6 chỉ kiểm tra bản nháp rồi trả `not_persisted`. Bản nháp giữ nguyên phiên bản để người dùng có thể xem lại hoặc chỉnh sửa. SQL vẫn lưu thay đổi gán tay của bước 4. Khi khởi động lại backend, bản nháp trong RAM mất đi.

## 5. Quy đổi cho Purpose

Ví dụ `{ "purpose_id": 21, "task_ids": [42] }` gửi tới `POST /api/projects/7/purpose-assignments` chỉ gán `Task.purpose_id` và dọn bản nháp loại `purpose`. Bản nháp Sprint của project 7 giữ nguyên. Trong bản nháp Purpose, một đích có thể là `{ "purpose_key": "new-1", "purpose_id": null, "description": "QA" }` và một lựa chọn là `{ "task_id": 43, "purpose_key": "new-1" }`. Các quy tắc về phiên bản, xung đột và transaction giống như Sprint.
