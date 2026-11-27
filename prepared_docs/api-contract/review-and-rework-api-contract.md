# Review & Rework REST API Contract

## Phạm vi & Bối cảnh

Tài liệu này mô tả hợp đồng API và các lưu ý tích hợp dành cho phía **Backend & Database** đối với luồng **Manager Evaluation (Accept / Request Rework)** mới được thiết kế trên UI Prototype:

1. **Ở cột `in-review` (góc nhìn Manager)**: ngoài thẻ Board chỉ hiển thị nút **`Review task`** để mở `TaskDetailModal`.
2. **Card `Evaluation` trong `TaskDetailModal`**:
   - **Quyết định `Accept`**: Manager bắt buộc nhập `Your review` (không được để trống) rồi bấm **`Submit review`** để duyệt task từ `in-review → done` kèm nội dung review.
   - **Quyết định `Rework`**: Manager chọn `Rework` → bấm **`Submit request`** để mở modal **`Create a rework task`** (tái sử dụng form `NewTaskModal` có sẵn thông tin task cha).
3. **Modal `Create a rework task`**:
   - Hiển thị thông tin task cha (kèm link/tài nguyên đính kèm nếu có).
   - Điền sẵn `title` (`Rework task from task <tên task cha>`, cho sửa), `description` (**bắt buộc**, để trống ban đầu), kế thừa `project`, `assignee`, `purpose`, `deadline`, `sprint` (cho sửa), khóa `parent_task_id` vào task cha, khóa `personal = false`.
   - Sau khi tạo thành công, **rework task đi thẳng vào cột `to-do`** (không qua `pending-accept` như task official thông thường).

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
  - `NULL` khi task chưa được Manager duyệt (`pending-accept`, `to-do`, `on-going`, `in-review`) hoặc được hoàn tất trước khi có tính năng này.
  - Chuỗi non-empty (đã `trim()`) khi Manager duyệt task dự án từ `in-review → done`.

---

## 2. Endpoints & Hợp đồng API

Tất cả endpoint dưới đây đều nằm dưới prefix `/api`.

| Thao tác | Method & Path | Tái sử dụng / Mở rộng | Mã thành công |
| --- | --- | --- | --- |
| Đọc danh sách / chi tiết task | `GET /api/{user_id}/projects/{project_id}/tasks` và `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}` | Tái sử dụng, bổ sung field `review` trong `TaskResponse` | `200 OK` |
| Duyệt task (`Accept` + lưu `review`) | `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status` | Tái sử dụng & mở rộng `TaskStatusUpdateRequest` thêm `review` | `200 OK` |
| Tạo rework task (`to-do`) | `POST /api/projects/{project_id}/tasks` | Tái sử dụng endpoint tạo task thủ công, bổ sung xử lý rework (`is_rework: true`) | `201 Created` |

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

1. **Schema `TaskStatusUpdateRequest`** ([`schemas/task.py`](../../src/backend/app/schemas/task.py#L117-L123)):
   - Thêm `review: str | None = None`.
   - Với project task (`personal = false`) chuyển từ `in-review → done`: kiểm tra `review` sau khi `.strip()` không được rỗng (trả `400`/`422` nếu thiếu, hoặc tương thích ngược tùy cấu hình flag).
2. **Kiểm tra task con mở (Rework child lock)**:
   - Nếu task đang có ít nhất một task con (`[parent_task_id] = task_id`) với `[status] <> 'done'`, **chặn** chuyển `in-review → done` và trả **`409 Conflict`**.
3. **Ghi nguyên tử (`update_task_status_atomic`)**:
   - Trong cùng câu lệnh `UPDATE [Task]` kiểm tra `WHERE [id] = ? AND [status] = ?`, cập nhật đồng thời `[status]`, `[complete_time]` và `[review]` (khi `status = 'done'`).
   - Trả về `200 OK` kèm đầy đủ `TaskResponse` (có `review` vừa lưu).
4. **Không tự động hoàn tất task cha (chờ Manager nhập `review` cuối cho task cha)**:
   - Khi duyệt (`in-review → done`) một rework child task (`parent_task_id IS NOT NULL`), backend **không** tự động chuyển task cha sang `done`.
   - Task cha giữ nguyên trạng thái `in-review` (lúc này không còn task con mở nên điều kiện khóa đã được gỡ), để Manager vào mở task cha, điền nhận xét `review` cuối cùng và tự bấm **`Submit review`** hoàn tất task cha.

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

---

## 3. Lưu ý về trạng thái & luồng sau khi tạo Rework task

- **Trạng thái khởi tạo**: Rework task bắt đầu ở **`to-do`** (assignee không cần bấm Accept ở `pending-accept`, có thể bắt tay làm và chuyển `to-do → on-going → in-review` hoặc gửi Feedback như bình thường).
- **Khóa task cha**: Trong thời gian rework task chưa `done`, task cha chuyển sang status **`rework_requested`** (xem bên dưới), không cho Manager bấm Approve hoặc tạo thêm rework task thứ 2 cho cùng task cha đó. Sau khi rework task chuyển sang `done`, task cha quay lại `in-review` để Manager nhập `review` cuối cùng và duyệt hoàn tất.
- **Status `rework_requested`** (thêm bởi [Proactive Notification](proactive-notification-api-contract.md)): là status của task **cha** trong lúc rework task còn mở, và thuộc cửa sổ nhắc của **member**. Yêu cầu database:
  - `CK_Task_Status` phải nhận thêm `'rework_requested'`; trước khi constraint được mở rộng thì **không ai ghi được** status này, nên luồng rework vẫn chạy theo cách cũ (task cha giữ `in-review`).
  - Trong `trg_Task_EnforceStatusProgression`, cho `rework_requested` **cùng bậc 4 với `in-review`** ở cả hai khối `CASE`, để `in-review ⇄ rework_requested` không bị coi là lùi status.
  - Nhắc việc: task cha ở `rework_requested` **không** sinh reminder riêng khi rework task của nó còn mở — một việc chỉ nhắc một lần.
- **Tương thích với endpoint cũ `POST /api/tasks/{task_id}/rework`**:
  - Theo luồng UI mới, frontend không còn dùng `ReworkModal` tối giản (`feedback`, `due_date`) nữa mà dùng `NewTaskModal` (chế độ `Create a rework task`) gọi `POST /api/projects/{project_id}/tasks`.
  - Nếu backend chưa bỏ hoặc muốn giữ `POST /api/tasks/{task_id}/rework`, cần thống nhất chọn `POST /api/projects/{project_id}/tasks` làm endpoint chính để hỗ trợ đầy đủ việc chọn lại `assignee`, `purpose`, `sprint`, `due_date`, `resources` và `files`.

---

## 4. Checklist nghiệm thu tích hợp (Frontend ↔ Backend)

- [ ] DB bảng `[Task]` đã có cột `[review] NVARCHAR(MAX) NULL`.
- [ ] `GET` danh sách & chi tiết task trả về đủ `parent_task_id` và `review`.
- [ ] `PATCH /{user_id}/projects/{project_id}/tasks/{task_id}/status` lưu được `review` khi Manager chuyển `in-review → done`, chặn `409` nếu task cha còn rework child chưa `done`, và giữ task cha ở `in-review` sau khi duyệt rework child cuối cùng để Manager nhập `review` cuối cho task cha.
- [ ] `POST /api/projects/{project_id}/tasks` chấp nhận `is_rework: true` ở cả JSON và `multipart/form-data`, tạo task mới ở trạng thái **`to-do`**, gán đúng `parent_task_id`, và trả `409` nếu task cha không ở `in-review` hoặc đã có rework child đang mở.
- [ ] Thành viên (non-manager) gọi duyệt `done` hoặc tạo task với `is_rework: true` bị backend từ chối `403 Forbidden`.
