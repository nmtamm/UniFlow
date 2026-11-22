"""SQL Server repository skeleton for Personal Task Creation (UC 2.8).

Teammate TODO: Implement the database queries in each method below.
Note: [Task] table has triggers, so INSERT statements must use
`DECLARE @out TABLE (...); INSERT ... OUTPUT INSERTED.* INTO @out ...; SELECT * FROM @out;`.
"""

from contextlib import contextmanager
from typing import Optional, Union

from ..schemas.personal_tasks import (
    PersonalResourceCreate,
    PersonalTaskCreate,
    PersonalTaskResource,
    PersonalTaskResponse,
    PersonalTaskUpdate,
)
from .personal_task_services import PersonalTaskBackend, PersonalTaskError


class PersonalTaskRepository(PersonalTaskBackend):
    """Database persistence stub for personal tasks (personal = 1)."""

    def __init__(self, connection_factory=None):
        self.connection_factory = connection_factory

    @contextmanager
    def connection(self):
        factory = self.connection_factory
        if factory is None:
            from ..database.database_connection import get_db_connection

            factory = get_db_connection
        conn = factory()
        if conn is None:
            raise PersonalTaskError(503, "Database is unavailable for personal tasks.")
        try:
            yield conn
        finally:
            conn.close()

    def create(
        self,
        project_id: int,
        request: PersonalTaskCreate,
        files: Optional[list] = None,
    ) -> Union[PersonalTaskResponse, dict]:
        """Tạo một task mới trong Database (hỗ trợ cả web links và binary files).

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:` (dùng transaction `conn.autocommit = False`).
        2. Kiểm tra `project_id` có tồn tại trong `[Project]` không (nếu không -> raise `PersonalTaskError(404, ...)`).
        3. Kiểm tra `request.user_id` có tồn tại trong `[User]` và là thành viên của project (`[Project_Member]`) không.
        4. Nếu có `parent_task_id`, `sprint_id`, hoặc `purpose_id`: kiểm tra tính hợp lệ và thuộc cùng `project_id`.
        5. Chuyển `request.due_date` về UTC naive datetime (`astimezone(timezone.utc).replace(tzinfo=None)`).
        6. INSERT vào `[Task]` với:
           - `[title] = request.title`
           - `[description] = request.description`
           - `[assigned_time] = GETDATE()`
           - `[due_date] = due_utc`
           - `[status] = 'to-do'` nếu `request.personal == True`, hoặc `'pending-accept'` nếu `request.personal == False` (kích hoạt notification trigger)
           - `[personal] = 1` nếu `request.personal` else `0`
           - `[user_id] = request.user_id`, `[project_id] = project_id`
           (Dùng `DECLARE @out TABLE (...)` + `OUTPUT INSERTED.id, INSERTED.assigned_time INTO @out` để tránh lỗi trigger).
        7. Web Links: Duyệt `request.resources` và INSERT từng link vào `[Resource] ([url], [task_id])`.
        8. Binary Files: Duyệt `files`, stream từng file lên Backblaze B2 (`upload_stream_to_backblaze`), lấy download URL và INSERT vào `[Resource] ([url], [task_id])`.
        9. Commit transaction và trả về dict đúng cấu trúc `PersonalTaskResponse`.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")

    def list_by_user(
        self, project_id: int, user_id: int
    ) -> list[Union[PersonalTaskResponse, dict]]:
        """Lấy danh sách tất cả personal tasks của `user_id` trong `project_id`.

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:`.
        2. Kiểm tra `project_id` hợp lệ (404 nếu project không tồn tại).
        3. Truy vấn `[Task]` với điều kiện:
           `WHERE [project_id] = ? AND [user_id] = ? AND [personal] = 1`
           (Đảm bảo chỉ trả về personal task của chính user đó, không lộ personal task của người khác).
        4. Với mỗi task, lấy thêm danh sách resource từ `[Resource] WHERE [task_id] = ?`.
        5. Chuẩn hóa `assigned_time` và `due_date` về UTC ISO string, trả về `list[dict]` khớp `PersonalTaskResponse`.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")

    def update(
        self, task_id: int, request: PersonalTaskUpdate
    ) -> Union[PersonalTaskResponse, dict]:
        """Cập nhật thông tin một personal task.

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:`.
        2. Tìm task theo `task_id`:
           - Nếu không tồn tại -> `PersonalTaskError(404, "Personal task not found.")`.
           - Nếu `personal != 1` -> `PersonalTaskError(400, "Task is not a personal task.")`.
           - Nếu `user_id != request.user_id` -> `PersonalTaskError(403, "You do not own this personal task.")`.
        3. Lấy các trường được gửi lên qua `request.model_dump(exclude_unset=True)` (bỏ qua `user_id`).
        4. Validate `parent_task_id`, `sprint_id`, `purpose_id` nếu có thay đổi.
        5. Thực hiện `UPDATE [Task] SET ... WHERE [id] = ? AND [personal] = 1 AND [user_id] = ?`.
           (Nếu `status == 'done'`, cập nhật thêm `[complete_time] = GETDATE()`).
        6. Đọc lại bản ghi sau khi update + danh sách `[Resource]` và trả về dict khớp `PersonalTaskResponse`.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")

    def delete(self, task_id: int, user_id: int) -> None:
        """Xóa một personal task và các tài nguyên đính kèm.

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:`.
        2. Kiểm tra task theo `task_id`:
           - Không tồn tại -> `PersonalTaskError(404, ...)`.
           - Không phải personal task (`personal != 1`) -> `PersonalTaskError(400, ...)`.
           - Không thuộc `user_id` -> `PersonalTaskError(403, ...)`.
        3. Trong transaction:
           - `DELETE FROM [Resource] WHERE [task_id] = ?`
           - `DELETE FROM [Task] WHERE [id] = ? AND [personal] = 1 AND [user_id] = ?`
           - Commit transaction.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")

    def add_resource(
        self, task_id: int, request: PersonalResourceCreate
    ) -> Union[PersonalTaskResource, dict]:
        """Thêm link tài nguyên đính kèm vào personal task.

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:`.
        2. Kiểm tra `task_id` tồn tại, `personal == 1`, và `user_id == request.user_id` (404/400/403).
        3. INSERT vào `[Resource] ([url], [task_id])` (dùng `OUTPUT INSERTED.id INTO @out`) và trả về `{"id": ..., "task_id": task_id, "link": request.link}`.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")

    def remove_resource(self, task_id: int, resource_id: int, user_id: int) -> None:
        """Xóa một link tài nguyên khỏi personal task.

        Chức năng cần implement (Teammate):
        1. Mở kết nối DB qua `with self.connection() as conn:`.
        2. Kiểm tra `task_id` tồn tại, `personal == 1`, và `user_id` là chủ sở hữu (404/400/403).
        3. Kiểm tra `resource_id` tồn tại và thuộc `task_id` (nếu không -> `PersonalTaskError(404, ...)`).
        4. `DELETE FROM [Resource] WHERE [id] = ? AND [task_id] = ?`.
        """
        raise PersonalTaskError(503, "Personal task repository is not implemented yet.")
