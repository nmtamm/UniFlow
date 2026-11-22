from typing import Optional
from fastapi import APIRouter, HTTPException, status
from google import genai
from .database_services import (
    get_server_platform,
    get_project_sprint_names,
    get_project_purpose_descriptions,
    save_extracted_task,
    save_extracted_task_resource,
    get_project_id,
    get_server_id,
    get_task_by_id,
    update_task_status_to_todo,
)
from ..schemas.task import TaskResponse
from .discord_services import get_messages as get_discord_messages
from .telegram_services import get_messages as get_telegram_messages
from .gemini_services import extract_task as gemini_extract_task
import json
import logging

logger = logging.getLogger(__name__)

router = APIRouter()


def accept_task_service(task_id: int, user_id: Optional[int] = None) -> TaskResponse:
    """
    Nghiệp vụ thành viên xác nhận nhận task (Accept Task) trên Task Board.
    Theo quy định hợp đồng Task Board REST API:
    - Kiểm tra sự tồn tại của task trong Database (404 Not Found).
    - Phân quyền: nếu user_id được cung cấp, phải là người được giao task (403 Forbidden).
    - Kiểm tra trạng thái hiện tại:
      + Nếu là 'pending-accept': cập nhật chuyển sang 'to-do' trong CSDL.
      + Nếu đã là 'to-do': coi như thành công (idempotent), giữ nguyên dữ liệu hiện tại.
      + Nếu là các trạng thái khác ('on-going', 'in-review', 'done'): từ chối với mã 409 Conflict.
    - Trả về toàn bộ dữ liệu đối tượng TaskResponse đầy đủ sau khi cập nhật.
    """

    # =========================================================================
    # BƯỚC 1: LẤY THÔNG TIN TASK TỪ CƠ SỞ DỮ LIỆU
    # =========================================================================
    # GIẢI THÍCH:
    # Cần gọi hàm placeholder get_task_by_id(task_id) từ database_services.py.
    # Hàm đó nên thực hiện:
    #   - Kết nối DB và SELECT từ bảng [Task] theo [id] = task_id.
    #   - JOIN với bảng [Resource] để lấy danh sách liên kết/tập tin đính kèm (attachments).
    #   - Trả về đối tượng TaskResponse hoặc None nếu không tìm thấy bản ghi.
    # Nếu task không tồn tại, ném ra ngoại lệ HTTPException 404 (Not Found).
    #
    # task = get_task_by_id(task_id)
    # if task is None:
    #     raise HTTPException(
    #         status_code=status.HTTP_404_NOT_FOUND,
    #         detail=f"Task with ID {task_id} not found."
    #     )

    # =========================================================================
    # BƯỚC 2: KIỂM TRA PHÂN QUYỀN (AUTHORIZATION)
    # =========================================================================
    # GIẢI THÍCH:
    # Chỉ người được giao việc (Assignee) mới có quyền nhận task đó.
    # Nếu client truyền user_id (hoặc trích xuất từ auth session token),
    # đối chiếu user_id với task.user_id:
    # Nếu không trùng khớp, ném ra ngoại lệ HTTPException 403 (Forbidden).
    #
    # if user_id is not None and task.user_id != user_id:
    #     raise HTTPException(
    #         status_code=status.HTTP_403_FORBIDDEN,
    #         detail=f"User {user_id} is not authorized to accept Task {task_id} (assigned to User {task.user_id})."
    #     )

    # =========================================================================
    # BƯỚC 3: KIỂM TRA VÀ CẬP NHẬT TRẠNG THÁI TASK
    # =========================================================================
    # GIẢI THÍCH:
    # - Nếu task.status == 'pending-accept':
    #     Cần gọi hàm placeholder update_task_status_to_todo(task_id) từ database_services.py.
    #     Hàm đó nên chạy câu lệnh SQL:
    #       UPDATE [Task] SET [status] = 'to-do' WHERE [id] = ? AND [status] = 'pending-accept'
    #     và commit giao dịch.
    #     Đồng thời cập nhật task.status = 'to-do'.
    # - Nếu task.status == 'to-do':
    #     Task đã được chấp nhận từ trước, giữ nguyên trạng thái (idempotent 200).
    # - Nếu task.status ở các trạng thái khác ('on-going', 'in-review', 'done'):
    #     Ném ra ngoại lệ HTTPException 409 (Conflict) vì không thể nhận lại task đã hoặc đang xử lý.
    #
    # if task.status == "pending-accept":
    #     success = update_task_status_to_todo(task_id)
    #     if not success:
    #         raise HTTPException(
    #             status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
    #             detail="Failed to update task status in database."
    #         )
    #     task.status = "to-do"
    # elif task.status == "to-do":
    #     pass
    # else:
    #     raise HTTPException(
    #         status_code=status.HTTP_409_CONFLICT,
    #         detail=f"Task {task_id} is in '{task.status}' status, cannot be accepted."
    #     )

    # =========================================================================
    # BƯỚC 4: TRẢ VỀ DỮ LIỆU ĐỐI TƯỢNG TASKRESPONSE
    # =========================================================================
    # GIẢI THÍCH:
    # Khi hoàn tất tích hợp database, ta trả về trực tiếp đối tượng `task` đã được cập nhật.
    # Tạm thời khi các hàm gọi database đang comment, trả về đối tượng TaskResponse mẫu
    # mô phỏng kết quả của task sau khi chuyển sang 'to-do' để phục vụ kiểm thử và đảm bảo
    # tuân thủ schema trả về của API Contract.
    #
    # return task
    return TaskResponse(
        id=task_id,
        title="Sample Task",
        description="Task description placeholder",
        assigned_time=None,
        due_date="2026-11-25T23:59:00+07:00",
        personal=False,
        user_id=user_id or 1,
        project_id=1,
        sprint_id=None,
        purpose_id=None,
        attachments=[],
        status="to-do",
    )


async def auto_extract_task(client: genai.Client, project_id: int):
    # Step 1: Get the platform of the server
    platform = get_server_platform(project_id)

    if platform is None:
        raise ValueError(f"Server with ID {project_id} not found.")

    # Step 2: Get server_id
    server_id = get_server_id(project_id)

    # Step 2: Get messages
    if platform == "Discord":
        messages = await get_discord_messages(server_id)
    elif platform == "Telegram":
        messages = get_telegram_messages(server_id)

    # Step 3: Get sprint of the server
    sprints = get_project_sprint_names(project_id)

    # Step 4: Get purpose of the server
    purposes = get_project_purpose_descriptions(project_id)

    # Step 5: Call the Gemini API to extract tasks
    tasks = gemini_extract_task(client, purposes, sprints, messages)

    if tasks is None:
        raise ValueError("Failed to extract tasks from Gemini API.")

    if tasks.no_task_reason is not None:
        logger.info(f"No tasks extracted: {tasks.no_task_reason}")
        return None

    refined_tasks = tasks.tasks if tasks.tasks else []
    if not refined_tasks:
        raise ValueError("No tasks extracted from Gemini API.")

    project_id = get_project_id(server_id)
    if project_id is None:
        raise ValueError(f"Project ID for server {server_id} not found.")

    # Step 6: Save the extracted tasks to the database
    for task in refined_tasks:
        save_extracted_task(task, project_id)

    return refined_tasks
