# Organize tasks — bàn giao và kiến trúc lưu trữ SQL

Tài liệu này mô tả cách lưu bản nháp phân Sprint và Purpose cho **Organize tasks** theo implementation hiện tại trong `src/backend/app/services/organization/` và `src/backend/app/routers/organize_router.py`. Danh sách route HTTP nằm trong [Task Board API contract](task-board-api-contract.md#project-data-and-task-organization).

## 1. Task chính thức và bản nháp

Task chính thức nằm trong bảng `Task`. Cập nhật `Task.sprint_id` hoặc `Task.purpose_id` nghĩa là việc gán đã có hiệu lực trên Task Board.

Bản nháp đề xuất được lưu trực tiếp trong SQL Server qua bảng `Temp_Proposal` (`task_id`, `sprint_id`, `purpose_id`) cùng cờ `is_proposed` trên bảng `Sprint` và `Purpose`.

| Thao tác trên UI / HTTP | Ảnh hưởng trong backend hiện tại |
| --- | --- |
| Mở tab / gọi `GET /api/{user_id}/projects/{project_id}/sprint-proposals` (hoặc `purpose-proposals`) | Đọc các `Sprint` / `Purpose` có `is_proposed = 1` hoặc đang được tham chiếu trong `Temp_Proposal`, cùng danh sách assignment từ `Temp_Proposal`. |
| Lưu chỉnh sửa thủ công (`PUT`) | Gọi `OrganizationRepository.add_or_update_proposal(sprint_id=..., purpose_id=..., task_ids=...)` để ghi/cập nhật các dòng `Temp_Proposal`. (`sprint_key` dùng dạng `"sprint-<id>"`, `purpose_key` dùng `"<id>"`). |
| Bấm **Get suggestions** (`POST`) | Gọi `OrganizationService.create_sprint_proposal` / `create_purpose_proposal`: gọi Gemini (`sprint_propose` / `purpose_propose`), tạo `Sprint` / `Purpose` mới với `is_proposed = 1` nếu `id is None`, và lưu assignment vào `Temp_Proposal`. |
| Bấm **Apply** (`POST .../apply`) | Gán `Task.sprint_id` / `Task.purpose_id` qua `TaskService`, chuyển `is_proposed = 0` cho các Sprint/Purpose được sử dụng, xóa dữ liệu `Temp_Proposal` tương ứng và trả về `200 {"status": "persisted"}`. |
| Chọn đích ở tab **Choose manually** (`POST .../sprint-assignments` hoặc `.../purpose-assignments`) | Gọi `TaskService.update_task_sprint_id` / `update_task_purpose_id` cập nhật trực tiếp `[Task]` và trả `204`. |

## 2. Các bảng SQL và phương thức repository

- **Bảng `Sprint` và `Purpose`**:
  - Có cột `is_proposed BIT` để phân biệt đích đã áp dụng (`0`) với đích đang ở trạng thái đề xuất (`1`).
  - `OrganizationRepository.create_sprint(..., is_proposed=...)` và `create_purpose(..., is_proposed=...)` chèn bản ghi mới.
  - `OrganizationRepository.update_sprint_proposed_status` / `update_purpose_proposed_status` cập nhật `is_proposed` (chỉ cập nhật khi `is_proposed = 1`).
  - `OrganizationRepository.delete_sprint` / `delete_purpose` xóa bản ghi nháp khi `is_proposed = 1`.
- **Bảng `Temp_Proposal`**:
  - `add_or_update_proposal(sprint_id, purpose_id, task_ids)`: chỉ chấp nhận một trong hai (`sprint_id` hoặc `purpose_id`), kiểm tra `task_id` đã tồn tại trong `Temp_Proposal` để `UPDATE` hoặc `INSERT`.
  - `get_proposal_assignments(sprint_id, purpose_id)`: truy vấn `task_id, sprint_id, purpose_id` theo cờ lọc `IS NOT NULL`.
  - `delete_proposal(task_id, sprint, purpose)`: xóa/làm rỗng cột `sprint_id` hoặc `purpose_id` trên `Temp_Proposal` (xóa dòng nếu cả hai đều rỗng).
- **Bảng `Task`**:
  - `TaskRepository.update_task_sprint_id(task_id, sprint_id)` và `update_task_purpose_id(task_id, purpose_id)` cập nhật gán chính thức qua `update_task_record` trong transaction.

## 3. Ghi chú tích hợp

- Các route trước đây dùng kho RAM (`pending.py` / `pending_repository.py` và trạng thái `not_persisted`) đã được thay thế bằng `OrganizationService` và `OrganizationRepository` dùng SQL trực tiếp.
- Các route trong `organize_router.py` dùng prefix `/api/{user_id}/projects/{project_id}/...` và kiểm tra quyền quản lý qua `OrganizationService.require_manager(user_id, project_id)`.
- Bộ test tương ứng nằm tại [`tests/test_unit_organize_api.py`](../../src/backend/tests/test_unit_organize_api.py) và [`tests/test_unit_organization_repository.py`](../../src/backend/tests/test_unit_organization_repository.py).
