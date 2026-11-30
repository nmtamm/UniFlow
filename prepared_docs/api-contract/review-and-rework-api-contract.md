# Review & Rework REST API Contract

## Phạm vi & Bối cảnh

Tài liệu này mô tả hợp đồng API và các lưu ý tích hợp dành cho phía **Backend & Database** đối với luồng **Manager Evaluation (Accept / Request Rework)** mới được thiết kế trên UI Prototype:

1. **Cột `pending-accept` (góc nhìn Assignee)**: Assignee thấy nút **`Accept task`** trên thẻ Board và có thể kéo thẻ từ `Pending → To Do`; cả hai thao tác đều mở modal xác nhận trước khi gọi `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept`. Manager không phải assignee chỉ thấy `Waiting for acceptance`.
2. **Ở cột `in-review`**:
   - **Task dự án (góc nhìn Manager)**: ngoài thẻ Board chỉ hiển thị nút **`Review task`** để mở `TaskDetailModal`. Khi kéo thẻ từ `In Review → Done`, Board luôn mở `TaskDetailModal` (bắt buộc nhập `Your review` hoặc chọn `Rework`).
   - **Task cá nhân (`personal = true`, góc nhìn chủ sở hữu — Member hoặc Manager)**: chủ sở hữu thấy nút **`Review task`** trên thẻ và khi kéo thẻ từ `In Review → Done` cũng mở `TaskDetailModal` để tự đánh giá (`Self-review` tùy chọn) trước khi hoàn thành.
3. **Card `Evaluation` trong `TaskDetailModal`**:
   - **Task dự án (Manager)**:
     - **Quyết định `Accept`**: Manager bắt buộc nhập `Your review` (không được để trống) rồi bấm **`Submit review`** để duyệt task từ `in-review → done` kèm nội dung review.
     - **Quyết định `Rework`**: Manager chọn `Rework` → bấm **`Submit request`** để mở modal **`Create a rework task`** (tái sử dụng form `NewTaskModal` có sẵn thông tin task cha).
   - **Task cá nhân (chủ sở hữu — Member hoặc Manager)**:
     - Không hiển thị lựa chọn `Your decision` / `Rework`. Chủ sở hữu có thể nhập `Your review (optional)` rồi bấm **`Submit review`** (khi đã nhập nội dung) hoặc **`Complete task`** (khi để trống) để chuyển `in-review → done`. Khi task đã `done` và có `review`, mục này hiển thị dưới nhãn **`Self-review`**.
4. **Modal `Create a rework task`**:
   - Hiển thị thông tin task cha (kèm link/tài nguyên đính kèm nếu có).
   - Điền sẵn `title` (`Rework task from task <tên task cha>`, cho sửa), `description` (**bắt buộc**, để trống ban đầu), kế thừa `project`, `assignee`, `purpose`, `deadline`, `sprint` (cho sửa), khóa `parent_task_id` vào task cha, khóa `personal = false`.
   - Sau khi tạo thành công, **rework task đi thẳng vào cột `to-do`** (không qua `pending-accept` như task official thông thường), và chạy theo luồng chuẩn 5 cột: `to-do → on-going → in-review → done` (không có cột `Rework` riêng trên Board).

Tài liệu tham chiếu liên quan: [Task Board API Contract](task-board-api-contract.md) · [Manual Task Assignment API Contract](manual-task-api-contract.md) · [Database Schema](../../src/database/schema.sql)

---

## 1. Thay đổi Database (`src/database/schema.sql`)

Bảng `[Task]` hiện tại ([`schema.sql` dòng 95–115](../../src/database/schema.sql#L95-L115)) chưa có cột lưu nội dung đánh giá của Manager.

- **Bổ sung cột mới vào `[Task]`**:
  ```sql
  ALTER TABLE [Task]
  ADD [review] NVARCHAR(MAX) NULL;
  ```
- **Quy ước dữ liệu**:
  - `NULL` khi task chưa hoàn tất (`pending-accept`, `to-do`, `on-going`, `in-review`), task dự án được hoàn tất trước khi có tính năng này, task cha được tự động cascade sang `done`, hoặc task cá nhân được hoàn tất không kèm self-review.
  - Chuỗi non-empty (đã `trim()`) lưu đánh giá của Manager cho official task (`personal = 0`) hoặc self-review tùy chọn của chủ sở hữu cho personal task (`personal = 1`) khi chuyển `in-review → done`.

---

## 2. Endpoints & Hợp đồng API

Tất cả endpoint dưới đây đều nằm dưới prefix `/api`.

| Thao tác                             | Method & Path                                                                                                  | Tái sử dụng / Mở rộng                                                            | Mã thành công |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------- |
| Đọc danh sách / chi tiết task        | `GET /api/{user_id}/projects/{project_id}/tasks` và `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}` | Tái sử dụng, bổ sung field `review` trong `TaskResponse`                         | `200 OK`      |
| Duyệt task (`Accept` + lưu `review`) | `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`                                            | Tái sử dụng & mở rộng `TaskStatusUpdateRequest` thêm `review`                    | `200 OK`      |
| Tạo rework task (`to-do`)            | `POST /api/projects/{project_id}/tasks`                                                                        | Tái sử dụng endpoint tạo task thủ công, bổ sung xử lý rework (`is_rework: true`) | `201 Created` |

---

### 2.1. Schema `TaskResponse` (khi đọc & trả về)

Bổ sung field `review` vào `TaskResponse` ([`schemas/task.py`](../../src/backend/app/schemas/task.py#L36-L65)) và `ManualTaskResponse` ([`schemas/manual_tasks.py`](../../src/backend/app/schemas/manual_tasks.py#L99-L126)):

```json
{
  "id": 904,
  "project_id": 1,
  "title": "Implement Manager Review & Rework action flow",
  "description": "Submitted for manager review...",
  "user_id": 2,
  "status": "done",
  "due_date": "2026-11-25T23:59:00+07:00",
  "personal": false,
  "assigned_time": "2026-11-20T09:00:00+07:00",
  "purpose_id": 1,
  "sprint_id": 1,
  "parent_task_id": null,
  "attachments": [],
  "review": "Code rõ ràng, đã kiểm tra đầy đủ test cho luồng chuyển trạng thái."
}
```

> **Lưu ý Pydantic (`extra="forbid"`)**: `ManualTaskResponse` đang bật `ConfigDict(extra="forbid")`. Cần khai báo tường minh `review: Optional[StrictStr] = None` trước khi trả field này về từ repository.

---

### 2.2. Duyệt task (`Accept`) kèm nội dung Review

`PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`

#### Request Body
```json
{
  "expected_status": "in-review",
  "status": "done",
  "review": "Hoàn thành tốt, đáp ứng đầy đủ acceptance criteria."
}
```

#### Quy tắc xử lý ở Backend
Hiện tại [`task_router.py`](../../src/backend/app/routers/task_router.py#L287-L315), [`task_services.py`](../../src/backend/app/services/task_services.py#L145-L168) và [`database_services.py`](../../src/backend/app/services/database_services.py#L408-L438) đã có sẵn `update_task_status_service` và `update_task_status_atomic`. Cần cập nhật thêm:

0. **Xác thực người gọi**: backend lấy user ID từ Bearer token đã xác minh; `user_id` trong URL phải trùng với user ID này. Không dùng riêng giá trị do client gửi trong path hoặc query để quyết định quyền Manager/chủ sở hữu.
1. **Schema `TaskStatusUpdateRequest`** ([`schemas/task.py`](../../src/backend/app/schemas/task.py#L117-L123)):
   - Thêm `review: str | None = None`.
   - **Task dự án (`personal = false`)**: chỉ Manager mới được duyệt `in-review → done` (trả `403` cho non-manager); bắt buộc có `review` không rỗng sau `trim()` (trừ trường hợp task cha được tự động cascade sang `done` khi toàn bộ task con hoàn tất — cho phép `review` là `NULL`/trống).
   - **Task cá nhân (`personal = true`)**: chỉ chủ sở hữu (`task.user_id == user_id`, bao gồm cả Member lẫn Manager sở hữu task đó) mới được chuyển `in-review → done` (trả `403` nếu người gọi không phải chủ sở hữu, kể cả Manager khác). Trường `review` là **tùy chọn** (`null`/bỏ qua hoặc chuỗi non-empty sau `trim()`); nếu có, backend lưu vào `[Task].[review]`.
2. **Kiểm tra task con mở (Rework child lock)**:
   - Nếu task đang có ít nhất một task con (`[parent_task_id] = task_id`) với `[status] <> 'done'`, **chặn** chuyển `in-review → done` và trả **`409 Conflict`**.
3. **Ghi nguyên tử (`update_task_status_atomic`)**:
   - Trong cùng câu lệnh `UPDATE [Task]` kiểm tra `WHERE [id] = ? AND [status] = ?`, cập nhật đồng thời `[status]`, `[complete_time]` và `[review]` (khi `status = 'done'`, với cả official task lẫn personal task khi có `review`).
   - Trả về `200 OK` kèm đầy đủ `TaskResponse` (bao gồm `review` vừa lưu).
   - Lưu ý tương thích ngược: nếu còn dùng route fallback `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}`, backend cũng cần lưu `task.review` khi chủ sở hữu gửi lên cho personal task.
   - Route fallback phải xác minh `user_id` khớp Bearer identity và áp dụng cùng rule quyền, review, trạng thái, và task con mở; không được cho phép bỏ qua endpoint status mới.
4. **Tự động hoàn tất task cha khi tất cả task con đã `done` (cho phép `review` trống)**:
   - Khi duyệt (`in-review → done`) task con cuối cùng của một task cha (`parent_task_id IS NOT NULL`, không còn task con nào khác có `status <> 'done'`), hệ thống **tự động** chuyển task cha sang `done` (khớp với trigger `trg_Task_ChainCascadeDone` trong [`trigger.sql`](../../src/database/trigger.sql#L65-L110)) mà **không** bắt buộc nhập `review` riêng cho task cha (`[review]` của task cha có thể giữ `NULL`).
   - Phía Frontend cũng có fallback: sau khi duyệt task con cuối cùng và reload, nếu task cha vẫn đang ở `in-review` thì Frontend tự động gọi chuyển task cha sang `done` với `review` rỗng.

---

### 2.3. Tạo Rework Task (`Create a rework task`)

Tái sử dụng endpoint tạo task thủ công hiện có:

`POST /api/projects/{project_id}/tasks` (hỗ trợ cả `application/json` lẫn `multipart/form-data` khi có file đính kèm).

#### A. Request Body (`application/json`)
```json
{
  "title": "Rework task from task Finalize API contract & Backblaze upload spec",
  "description": "Cần bổ sung ví dụ payload lỗi 409 và kiểm tra lại rule upload file > 10MB.",
  "due_date": "2026-11-26T23:59:00+07:00",
  "user_id": 3,
  "personal": false,
  "parent_task_id": 906,
  "sprint_id": 1,
  "purpose_id": 3,
  "resources": ["https://github.com/uniflow-project/docs/blob/main/api-contract.md"],
  "is_rework": true
}
```

#### B. Multipart Form-Data (`multipart/form-data` khi có `files`)
Giữ nguyên các field trong [Manual Task Assignment API Contract](manual-task-api-contract.md#2-multipart-form-data-request-with-binary-files-attached) và bổ sung:
- **`is_rework`** (boolean/text, optional, default `false`): đặt `"true"` khi tạo từ luồng `Create a rework task`.

#### C. Những điểm Backend cần sửa trong code hiện tại
1. **Schema `ManualTaskCreate`** ([`schemas/manual_tasks.py`](../../src/backend/app/schemas/manual_tasks.py#L23-L34)):
   - Đang bật `ConfigDict(extra="forbid")` → **Bắt buộc** khai báo `is_rework: bool = False`, nếu không backend sẽ trả `422` khi frontend gửi `is_rework`.
   - Khuyến nghị validate thêm khi `is_rework=True`: `parent_task_id` bắt buộc khác `None`, `personal` bắt buộc `False`, `description.strip()` không rỗng (không fallback về `title`).
2. **Router `create_manual_task`** ([`manual_task_router.py`](../../src/backend/app/routers/manual_task_router.py#L60-L95)):
   - Trong nhánh `multipart/form-data`, đọc thêm `form.get("is_rework")` (tương tự cách parse `personal_val`) và đưa vào `payload["is_rework"]`.
3. **Service `ManualTaskService.create`** ([`manual_task_services.py`](../../src/backend/app/services/manual_task_services.py#L62-L79)):
   - Dòng 71 hiện kiểm tra `expected_status = "to-do" if request.personal else "pending-accept"`.
   - Cần sửa thành:
     ```python
     expected_status = "to-do" if (request.personal or request.is_rework) else "pending-accept"
     ```
     Nếu không sửa dòng này, service sẽ ném `502 Manual task assignment service returned an invalid result` khi repository trả về `status = "to-do"`.
4. **Repository `DatabaseManualTaskBackend.create`** ([`manual_task_repository.py`](../../src/backend/app/services/manual_task_repository.py#L56-L145)):
   - Dòng 113 hiện ghi `task_status = "to-do" if request.personal else "pending-accept"` → sửa thành `"to-do" if (request.personal or request.is_rework) else "pending-accept"`.
   - Khi `request.is_rework` là `True`:
     1. Kiểm tra caller là **Manager** của `project_id` (trả `403 Forbidden` nếu không phải Manager).
     2. Kiểm tra task cha (`request.parent_task_id`) thuộc đúng `project_id`, không phải personal task, và **đang ở trạng thái `'in-review'`** (trả `409 Conflict` nếu sai trạng thái).
     3. Kiểm tra task cha **chưa có rework child đang mở** (`EXISTS (SELECT 1 FROM [Task] WHERE [parent_task_id] = ? AND [status] <> 'done')`) → nếu đã có thì trả **`409 Conflict`**.
     4. Ghi task con mới với `status = 'to-do'`, `personal = 0`, `parent_task_id = request.parent_task_id`, cùng các thông tin thừa kế/chỉnh sửa (`user_id`, `due_date`, `sprint_id`, `purpose_id`, `resources`, `files`).
     5. Đảm bảo toàn bộ kiểm tra & ghi (kèm notification cho assignee nếu có) thực hiện an toàn trong cùng transaction.
   - Xác định caller từ Bearer token đã xác minh, không nhận `user_id` từ query string làm danh tính.

---

## 3. Lưu ý về trạng thái & luồng sau khi tạo Rework task

- **Trạng thái khởi tạo**: Rework task bắt đầu ở **`to-do`** (assignee không cần bấm Accept ở `pending-accept`, có thể bắt tay làm và chuyển `to-do → on-going → in-review → done` hoặc gửi Feedback như bình thường).
- **Task Board 5 cột chuẩn**: Giao diện Task Board giữ đúng 5 cột (`Pending`, `To Do`, `On Going`, `In Review`, `Done`) — **không** tạo cột `Rework` riêng trên Board. Khi tạo rework child, task cha chuyển sang `rework-requested`; backend tự động chuyển task cha sang `done` khi tất cả task con hoàn tất.
- **Tương thích với endpoint cũ `POST /api/tasks/{task_id}/rework`**:
  - Theo luồng UI mới, frontend không còn dùng `ReworkModal` tối giản (`feedback`, `due_date`) nữa mà dùng `NewTaskModal` (chế độ `Create a rework task`) gọi `POST /api/projects/{project_id}/tasks`.
  - Nếu backend chưa bỏ hoặc muốn giữ `POST /api/tasks/{task_id}/rework`, cần thống nhất chọn `POST /api/projects/{project_id}/tasks` làm endpoint chính để hỗ trợ đầy đủ việc chọn lại `assignee`, `purpose`, `sprint`, `due_date`, `resources` và `files`.

---

## 4. Checklist nghiệm thu tích hợp (Frontend ↔ Backend)

- [ ] DB bảng `[Task]` đã có cột `[review] NVARCHAR(MAX) NULL`.
- [ ] `GET` danh sách & chi tiết task trả về đủ `parent_task_id` và `review`.
- [ ] `PATCH /{user_id}/projects/{project_id}/tasks/{task_id}/status` lưu được `review` khi Manager chuyển `in-review → done`, chặn `409` nếu task cha còn rework child chưa `done`, và tự động cascade task cha sang `done` (cho phép `review` trống) khi tất cả task con đều `done`.
- [ ] `POST /api/projects/{project_id}/tasks` chấp nhận `is_rework: true` ở cả JSON và `multipart/form-data`, tạo task mới ở trạng thái **`to-do`**, gán đúng `parent_task_id`, chuyển task cha từ `in-review` sang `rework-requested`, và trả `409` nếu task cha không ở `in-review` hoặc đã có rework child đang mở.
- [ ] Thành viên (non-manager) gọi duyệt `done` cho official task (`personal = false`) hoặc tạo task với `is_rework: true` bị backend từ chối `403 Forbidden`.
- [ ] Chủ sở hữu personal task (`personal = true`, Member hoặc Manager) có thể chuyển `in-review → done` kèm hoặc không kèm `review`, và giá trị `review` (nếu có) được lưu vào DB và trả về trong các API `GET`/`PATCH`.
