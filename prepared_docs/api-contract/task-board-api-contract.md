# Interactive Task Board REST API

## Phạm vi

Hợp đồng dành cho backend tích hợp Kanban, Feedback trong Task Detail, rework, task cá nhân và gán Sprint/Purpose. Cấu hình mặc định dùng API hiện có cho danh sách, chi tiết, Accept và chuyển trạng thái.

Board có năm cột. **Pending** là bước chờ người được giao xác nhận sau khi Manager duyệt task trích xuất từ UC 2.6. Bốn trạng thái thực thi **To Do → On Going → In Review → Done** thuộc UC 2.10. Hợp đồng tạo task phân biệt task dự án ở **Pending** và task cá nhân ở **To Do**. Adapter tạo task dự án hiện vẫn đặt **To Do**. [Use Case Specifications, UC 2.6–2.11](../requirements/Use_Case_Specifications.pdf) · [Manual Task Assignment](manual-task-api-contract.md) · [Task Extraction](extraction-api-contract.md)

## Tình trạng tích hợp Task Board

| Thao tác                                       | Frontend                                                                                                                                                                         | Backend trong repo và phần còn thiếu                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Đọc Board, lọc và nhóm                         | Tải task và dữ liệu project theo phạm vi đã chọn. All Projects gọi theo từng project. Assignee, Status, Sprint và nhóm Time/Purpose được xử lý trong frontend.                   | Backend đã chuẩn hóa `GET /api/{user_id}/projects/{project_id}/tasks` và `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}`, trả `parent_task_id`, trả `200 []` khi dự án rỗng, cho phép mọi thành viên xem task dự án của nhau và bảo vệ riêng tư task cá nhân theo chủ sở hữu. |
| Mở Task Detail, xem link                       | Đọc task và mở link đính kèm đã có.                                                                                                                                              | Dữ liệu hiện tại trả URL, thiếu ID cần để xóa từng link.                                                                                                                                                                                                                                 |
| Accept, kéo thả và đổi trạng thái              | Accept dùng route scoped. Kéo thả và nút trên thẻ hoặc trong Task Detail dùng chung luồng chuyển trạng thái PATCH với optimistic locking.                                        | Backend đã cài đặt `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept` và `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status` với kiểm tra quyền, tiến trình tuần tự và `expected_status`.                                                                |
| New project task                               | Có form Manager, gửi POST và tải lại Board khi nhận xác nhận `201`.                                                                                                              | Có route. Ghi task với schema hiện tại còn thiếu `Task.title` và ghi sai tên cột resource.                                                                                                                                                                                               |
| New personal task                              | Có form cho Manager và Member. Mặc định ở chế độ xem trước.                                                                                                                      | Dùng chung `POST /api/projects/{project_id}/tasks` với `personal: true`; task được gán cho tài khoản đã xác thực và chỉ chủ sở hữu xem được trong danh sách project.                                                                                                                      |
| Feedback trong Task Detail                     | Có gửi, xem, Reply, Resend và Reject khi bật `VITE_TASK_BOARD_API=contract`.                                                                                                     | Có các route feedback theo user/project. Backend chưa đăng ký các route theo task mà client dùng.                                                                                                                                                                                        |
| Request rework                                 | Có từ thẻ và Task Detail, khi bật cờ rework.                                                                                                                                     | Chưa có POST tạo task con. API đọc đang dùng cũng cần trả liên kết cha/con để giữ quan hệ sau khi tải lại.                                                                                                                                                                               |
| Assign tasks                                   | Manager chọn **Sprint** để xếp lịch thủ công hoặc tự động, hoặc **Purpose** để gán nhãn hàng loạt thủ công hoặc từ đề xuất. Có thể tạo sprint và purpose ngay ở luồng tương ứng. | Đã dùng API đọc hiện có. Còn thiếu bốn route ghi thủ công và bốn route tạo/lưu đề xuất.                                                                                                                                                                                                  |
| Sửa metadata và quản lý tài nguyên sau khi tạo | Task Detail chỉ đọc metadata và mở link. Resend có form chỉnh metadata riêng trong luồng feedback.                                                                               | Có route PATCH metadata và thêm/xóa link. Client có hàm thêm/xóa link nhưng Task Detail chưa dùng. Còn thiếu client sửa metadata, API đọc link có ID và luồng quản lý tệp sau khi tạo. [Quản lý metadata và tài nguyên](#quản-lý-metadata-và-tài-nguyên-trong-task-detail)               |

Dữ liệu project cho Board lấy từ `GET /api/{user_id}/projects` và các route `GET /api/{user_id}/projects/{project_id}/role`, `/members`, `/purposes`, `/sprints` dưới cùng đường dẫn project. [Hook đọc và làm mới Board](../../src/frontend/src/features/tasks/useBoard.ts) · [API tasks](../../src/frontend/src/services/api/tasks.ts) · [API Feedback](../../src/frontend/src/services/api/inbox.ts)

## Cấu hình frontend

| Cờ                                      | Điều kiện bật                                                                                                                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_TASK_BOARD_API=contract`          | Backend cung cấp danh sách, chi tiết, Accept, chuyển trạng thái và các route Feedback trong phần Endpoints theo hợp đồng mới. Cờ này bật cả Send, Reply, Resend và Reject trong Task Detail. |
| `VITE_TASK_REWORK_API=true`             | Backend hỗ trợ tạo rework, trả `parent_task_id` trên API danh sách và chi tiết đang dùng, đồng thời cập nhật task cha khi duyệt task con cuối cùng.                                          |
| `VITE_TASK_SPRINT_API=true`             | Backend hỗ trợ cả preview và apply, và API sprint hiện có trả sprint đã lưu sau khi apply.                                                                                                   |
| `VITE_TASK_SPRINT_MANAGEMENT_API=true`  | Backend hỗ trợ tạo Sprint, tạo Purpose và gán task vào sprint theo nhóm, cùng các API đọc trả trạng thái mới.                                                                                |
| `VITE_TASK_PURPOSE_ASSIGNMENT_API=true` | Backend hỗ trợ gán Purpose hàng loạt.                                                                                                                                                        |
| `VITE_TASK_PURPOSE_PROPOSAL_API=true`   | Backend hỗ trợ tạo và lưu đề xuất Purpose.                                                                                                                                                   |

Các cờ thao tác độc lập với nhau và với `VITE_TASK_BOARD_API`. Giá trị mặc định tắt. Đặt các giá trị trong môi trường Vite trước khi chạy dev server hoặc build frontend. Khi tắt cờ ghi thủ công, form gán tương ứng mở ở chế độ xem trước. Khi tắt cờ tự động cho Sprint hoặc Purpose, **Auto assign** hiển thị trạng thái chưa khả dụng. Khi tắt cờ rework, nút tương ứng báo chưa khả dụng. `VITE_TASK_PERSONAL_API` là cờ cũ. Form **Create task** hiện dùng client chung và không dựa vào cờ này để khóa gửi.

### Tạo task từ Task Board

**Create task** gọi `POST /api/projects/{project_id}/tasks` cho cả Official và Personal task. Client gửi Bearer token nếu phiên có token, giữ bản nháp nếu request lỗi và tải lại Board khi phản hồi xác nhận tạo thành công. [Payload, phản hồi, quyền và upload](manual-task-api-contract.md#create-and-assign)

| Trường hợp                                        | Payload frontend đang gửi                                                                                                                           | Backend trong repo                                                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| JSON khi chỉ có link web hoặc không có tài nguyên | `title`, `description` (tiêu đề và nội dung cách nhau bằng một dòng trống), `due_date`, `user_id`, `personal`, các ID tùy chọn và mảng `resources`. | URL có sẵn, nhưng DTO dùng `extra="forbid"` và chưa khai báo `title`, `personal`. Request từ form bị từ chối ở bước xác thực body. |
| Multipart khi có file                             | Metadata cùng các trường `resources` dạng text và `files` dạng binary, lặp theo số item. `description` là nội dung riêng.                           | Route chỉ nhận JSON, chưa xử lý multipart hay lưu tệp cho Create task.                                                             |

Hợp đồng trả `201` kèm task đã lưu. Client xác nhận ID dương, đúng project, loại task và assignee nếu các trường này có trong phản hồi. Client chấp nhận các trạng thái tạo `to-do` và `pending-accept`. Backend cần ghi đúng title, xử lý loại task và lưu tài nguyên trước khi nghiệm thu với dữ liệu thật.

## API dùng với backend hiện tại

| Thao tác                  | API hiện có                                                                                                   | Cách frontend sử dụng                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Danh sách task            | `GET /api/{user_id}/projects/{project_id}/tasks`                                                              | Đọc danh sách theo project ngay từ lần gọi đầu.                                                                       |
| Chi tiết task             | `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}`                                                    | Dùng project từ board hoặc đường dẫn thông báo.                                                                       |
| Accept                    | `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept`                                            | Chuyển task từ `pending-accept` sang `to-do`, trả toàn bộ `TaskResponse`.                                             |
| Chuyển trạng thái         | `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`                                           | Cập nhật trạng thái kèm `expected_status` (optimistic locking).                                                       |
| Project và dữ liệu bộ lọc | `GET /api/{user_id}/projects` và `GET /api/{user_id}/projects/{project_id}/{role,members,purposes,sprints}`   | Đọc project mà người dùng tham gia và dữ liệu của từng project. Mỗi mục trong ngoặc là một route GET riêng.           |
| Create task               | `POST /api/projects/{project_id}/tasks`                                                                       | Client đã gọi đúng URL. Cần nâng cấp handler để nhận [payload Create task](#tạo-task-từ-task-board).                  |
| Thông báo vào Task Detail | `GET /api/{user_id}/notifications` và `POST /api/{user_id}/projects/{project_id}/notifications/mark-all-read` | Inbox đọc thông báo, đánh dấu đã đọc và mở đúng task từ liên kết.                                                     |
| Duyệt candidate           | `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{candidate_id}/promote`                            | Xử lý phản hồi `{success,message}` hiện tại và tải lại danh sách. ID task trong phản hồi là yêu cầu của hợp đồng mới. |

Các route Feedback cũ thuộc phạm vi user/project. Task Detail hiện gọi hợp đồng theo task và không có đường gọi dự phòng sang các route dưới đây.

| Thao tác cũ | Route backend                                                                                                                              | Khác biệt với client Task Detail                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Đọc         | `GET /api/{user_id}/projects/{project_id}/feedbacks` và `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks/{feedback_id}` | Route đầu trả danh sách theo project. Route sau cần biết ID feedback trước.                                                       |
| Gửi         | `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/feedbacks`                                                                      | Nhận DTO feedback đầy đủ, gồm các ID và trạng thái. Hợp đồng theo task lấy danh tính từ phiên và tạo trạng thái trên server.      |
| Phản hồi    | `POST /api/{user_id}/projects/{project_id}/feedbacks/{feedback_id}/reply`                                                                  | Nhận `manager_feedback` và `status`. Client Board gửi `action` qua PATCH và chờ phản hồi theo thao tác Reply, Resend hoặc Reject. |

### Đổi trạng thái với backend hiện tại

Frontend gọi **GET → POST → GET** trên cùng URL chi tiết. GET đầu lấy bản ghi mới nhất. Nếu task đã ở trạng thái đích, frontend dùng kết quả đó và bỏ qua POST. Nếu trạng thái, assignee hoặc loại task đã thay đổi, frontend tải lại board để người dùng kiểm tra trước khi thao tác lại.

Ví dụ payload của `POST /api/12/projects/7/tasks/42` để đưa task từ `to-do` sang `on-going`:

```json
{
  "task": {
    "id": 42,
    "project_id": 7,
    "title": "Review prototype",
    "description": "Verify the mobile layout.",
    "user_id": 12,
    "status": "on-going",
    "due_date": "2026-11-25T23:59:00+07:00",
    "personal": false,
    "assigned_time": "2026-11-20T09:00:00+07:00",
    "purpose_id": 5,
    "sprint_id": 3,
    "attachments": ["https://files.example.com/prototype.pdf"]
  }
}
```

Frontend gửi bản ghi từ GET đầu và chỉ thay `status`. Sau phản hồi `{success: true, message: "..."}`, frontend đọc lại task và chỉ báo thành công khi đúng ID, project và trạng thái đích. Nếu gặp lỗi hoặc lần đọc lại chưa thấy trạng thái đích, frontend khôi phục thẻ và tải lại board. Trong lúc chờ, thao tác lặp trên cùng thẻ được bỏ qua.

Route hiện có ghi cả bản ghi và hai lần GET diễn ra ngoài lần ghi. Việc kiểm tra trước khi ghi có thể phát hiện dữ liệu cũ, nhưng vẫn có khoảng thời gian để một phiên khác cập nhật cùng task. Phân quyền trên server và kiểm tra `expected_status` trong cùng thao tác ghi thuộc hợp đồng mới. Feedback trong Task Detail cũng tiếp tục chờ API theo hợp đồng mới.

## Endpoints theo hợp đồng mới

Frontend đã có mã gọi cả 16 thao tác trong bảng. Backend trong repo còn thiếu 15 route theo đúng cặp method và URL. Route Accept đã đăng ký, nhưng cần nâng cấp xác thực và phản hồi. Bảng này chỉ liệt kê các hợp đồng mà frontend hiện đã có client.

| Method và URL                                                           | Backend cần bàn giao                                                                                                   | Phản hồi thành công     | Cờ frontend                             |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------- |
| `GET /api/{user_id}/projects/{project_id}/tasks`                        | Danh sách task dự án, trả 200 `[]` khi rỗng, bảo mật task cá nhân. [Danh sách và chi tiết](#danh-sách-và-chi-tiết)     | `200`, `TaskResponse[]` | Mặc định                                |
| `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}`              | Chi tiết task và kiểm tra quyền đọc theo chủ sở hữu task cá nhân. [Danh sách và chi tiết](#danh-sách-và-chi-tiết)      | `200`, `TaskResponse`   | Mặc định                                |
| `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept`      | Xác nhận nhận task cho assignee, chuyển `pending-accept → to-do`. [Accept task](#accept-task)                          | `200`, `TaskResponse`   | Mặc định                                |
| `PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`     | Cập nhật trạng thái kèm `expected_status` và khóa lạc quan. [Chuyển trạng thái](#chuyển-trạng-thái)                    | `200`, `TaskResponse`   | Mặc định                                |
| `GET /api/tasks/{task_id}/feedback`                                     | Thêm đọc feedback theo task và quyền người gọi. [Feedback](#feedback)                                                  | `200`, `Feedback[]`     | `VITE_TASK_BOARD_API=contract`          |
| `POST /api/tasks/{task_id}/feedback`                                    | Thêm gửi feedback và thông báo Manager. [Gửi feedback](#gửi-feedback)                                                  | `201`, `Feedback`       | `VITE_TASK_BOARD_API=contract`          |
| `PATCH /api/tasks/{task_id}/feedback/{feedback_id}`                     | Thêm Reply, Resend và Reject. [Xử lý feedback](#xử-lý-feedback)                                                        | `200`, `Feedback`       | `VITE_TASK_BOARD_API=contract`          |
| `POST /api/tasks/{task_id}/rework`                                      | Thêm tạo task con. [Request rework](#request-rework)                                                                   | `201`, `Task` con       | `VITE_TASK_REWORK_API=true`             |
| `POST /api/projects/{project_id}/sprint-proposals`                      | Thêm tạo bản xem trước. [Đề xuất chia sprint](#đề-xuất-chia-sprint)                                                    | `200`, đề xuất sprint   | `VITE_TASK_SPRINT_API=true`             |
| `POST /api/projects/{project_id}/sprint-proposals/{proposal_id}/apply`  | Thêm lưu đề xuất đã duyệt. [Đề xuất chia sprint](#đề-xuất-chia-sprint)                                                 | `204`, body rỗng        | `VITE_TASK_SPRINT_API=true`             |
| `POST /api/projects/{project_id}/sprints`                               | Thêm tạo sprint bằng tay. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công)                    | `201`, sprint đã lưu    | `VITE_TASK_SPRINT_MANAGEMENT_API=true`  |
| `POST /api/projects/{project_id}/purposes`                              | Thêm tạo purpose bằng tay. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công)                   | `201`, purpose đã lưu   | `VITE_TASK_SPRINT_MANAGEMENT_API=true`  |
| `POST /api/projects/{project_id}/sprint-assignments`                    | Gán nhóm task đã chọn vào sprint có sẵn. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công)     | `204`, body rỗng        | `VITE_TASK_SPRINT_MANAGEMENT_API=true`  |
| `POST /api/projects/{project_id}/purpose-assignments`                   | Gán nhãn cho các task dự án chưa có Purpose. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công) | `204`, body rỗng        | `VITE_TASK_PURPOSE_ASSIGNMENT_API=true` |
| `POST /api/projects/{project_id}/purpose-proposals`                     | Tạo đề xuất nhãn cho các task dự án chưa có Purpose. [Đề xuất gán Purpose](#đề-xuất-gán-purpose)                       | `200`, đề xuất          | `VITE_TASK_PURPOSE_PROPOSAL_API=true`   |
| `POST /api/projects/{project_id}/purpose-proposals/{proposal_id}/apply` | Lưu đề xuất Purpose sau khi Manager chỉnh và xác nhận. [Đề xuất gán Purpose](#đề-xuất-gán-purpose)                     | `204`, body rỗng        | `VITE_TASK_PURPOSE_PROPOSAL_API=true`   |

Backend lấy danh tính từ phiên xác thực chung. Frontend gửi `Authorization: Bearer <token>` khi có token. Backend kiểm tra quyền trong project của từng tài nguyên. `user_id` trong task và trong payload chỉnh phân công là ID của assignee. `requester_id` trong feedback là ID do backend lấy từ phiên của người gửi. Các ID task, project, feedback và thành viên là số nguyên dương.

### Điều kiện bàn giao và bật cờ

- Với hợp đồng Board mới, backend cần cung cấp phiên xác thực để frontend nhận token và thực thi quyền theo project. API đăng nhập trong repo hiện chưa cấp token. Chỉ bật `VITE_TASK_BOARD_API=contract` sau khi toàn bộ bảy thao tác dùng cờ này đã sẵn sàng. Client chuyển URL đọc và cách gọi Accept theo cờ, không tự quay về API cũ khi request lỗi.
- Trước khi bàn giao Personal task, mọi API đọc liên quan phải giới hạn task cá nhân theo chủ sở hữu. Bật rework sau khi danh sách và chi tiết trả `parent_task_id` và luồng duyệt task con cập nhật task cha. Bật sprint sau khi kiểm tra được bản xem trước, Apply và đọc lại phân công đã lưu.
- Giữ một route Create task. Nâng cấp DTO và handler cho payload chung, lưu `Task.title` và `Resource.url`, áp dụng quyền theo loại task, rồi xác nhận bằng thao tác tạo và đọc lại trên Board. [Manual Task Assignment](manual-task-api-contract.md#integration-gaps)
- Quản lý tài nguyên sau khi tạo là phần bàn giao riêng. Backend đã đăng ký PATCH metadata và POST/DELETE link. REST client thêm/xóa link đã có, còn Task Detail chưa tích hợp các thao tác ghi. Các route đọc link có ID và quản lý tệp vẫn là đề xuất. [Quản lý metadata và tài nguyên](#quản-lý-metadata-và-tài-nguyên-trong-task-detail)

## Task

`GET /api/tasks/42` trả một đối tượng JSON trực tiếp. API danh sách trả một mảng cùng dạng.

```json
{
  "id": 42,
  "project_id": 7,
  "title": "Review prototype",
  "description": "Verify the mobile layout.",
  "user_id": 12,
  "status": "pending-accept",
  "due_date": "2026-11-25T23:59:00+07:00",
  "personal": false,
  "assigned_time": "2026-11-20T09:00:00+07:00",
  "purpose_id": 5,
  "sprint_id": 3,
  "parent_task_id": null,
  "attachments": ["https://files.example.com/prototype.pdf"]
}
```

- `due_date` giữ timestamp có UTC offset đã duyệt, ví dụ `+07:00` hoặc `Z`. Dùng `null` khi chưa có hạn. `assigned_time` là timestamp hoặc `null`.
- `description`, `user_id`, `purpose_id`, `sprint_id` và `parent_task_id` có thể là `null` khi dữ liệu tương ứng chưa có. Task trích xuất đã duyệt cần có assignee. Trả `attachments: []` khi task chưa có tài nguyên.
- Trả `personal: true` cho task cá nhân. Task cá nhân chỉ hiển thị cho chủ sở hữu. Frontend tra nhãn purpose và sprint qua các service dùng chung.

Schema SQL hiện yêu cầu `Task.due_date` có giá trị. Để triển khai hợp đồng cho Personal Task hoặc rework có deadline tùy chọn, backend cần lưu và đọc lại được `due_date: null`.

### Danh sách và chi tiết

- **Endpoint danh sách**: `GET /api/{user_id}/projects/{project_id}/tasks`
- **Endpoint chi tiết**: `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}`

#### Quyền xem task và logic bộ lọc:
- **Task của dự án (`personal: false`)**:
  - Mọi thành viên trong dự án (bao gồm cả Project Manager và Non-manager Member) đều có quyền xem toàn bộ task dự án của nhau.
  - API danh sách trả về toàn bộ task dự án thuộc `project_id`.
  - **Bộ lọc giao diện (UI Filter)**:
    - Đối với **Project Manager**: Bộ lọc thành viên (Assignee) mặc định là **"All"** (tất cả thành viên).
    - Đối với **Non-manager Member**: Bộ lọc thành viên mặc định là **chính bản thân họ** (để tập trung vào công việc cá nhân), nhưng thành viên **vẫn có thể chuyển sang "All" hoặc chọn bất kỳ thành viên nào khác trong nhóm** để xem task của đồng đội.
- **Task cá nhân (`personal: true`)**:
  - Task cá nhân mang tính riêng tư tuyệt đối, **chỉ hiển thị cho chủ sở hữu** (`task.user_id == user_id`).
  - Hệ thống tự động lọc bỏ task cá nhân của người khác khỏi danh sách. Nếu người dùng khác cố gắng truy cập chi tiết một task cá nhân không thuộc về mình, API chi tiết trả về **`404 Not Found`**.
- **Xử lý dự án chưa có task**:
  - Khi một project hợp lệ chưa có task nào, API danh sách trả về mã **`200 OK`** cùng mảng rỗng **`[]`** (không ném lỗi `404`).
- **All Projects**:
  - Frontend gọi endpoint danh sách theo từng project người dùng tham gia rồi tổng hợp lại.

### Accept task

`POST /api/{user_id}/projects/{project_id}/tasks/{task_id}/accept`

- Endpoint dành cho thành viên xác nhận nhận task đã được giao (từ trích xuất hoặc giao thủ công).
- **Quyền**: Chỉ assignee (`task.user_id == user_id`) mới được phép accept task của chính mình.
- **Tiến trình trạng thái**:
  - Nếu task đang ở `pending-accept`: Cập nhật trạng thái thành `to-do` trong CSDL và trả về toàn bộ đối tượng `TaskResponse` với mã `200 OK`.
  - Nếu task đã ở `to-do`: Idempotent, giữ nguyên dữ liệu và trả về `200 OK`.
  - Nếu task ở các trạng thái khác (`on-going`, `in-review`, `done`): Trả về `409 Conflict`.

### Chuyển trạng thái

`PATCH /api/{user_id}/projects/{project_id}/tasks/{task_id}/status`

```json
{
  "expected_status": "on-going",
  "status": "in-review"
}
```

| Trạng thái hiện tại | Trạng thái đích | Quyền đối với task nhóm           |
| ------------------- | --------------- | --------------------------------- |
| `to-do`             | `on-going`      | Assignee hoặc Manager của project |
| `on-going`          | `in-review`     | Assignee hoặc Manager của project |
| `in-review`         | `done`          | Manager của project               |

Chủ sở hữu thực hiện các bước chuyển của task cá nhân (bao gồm tự review/hoàn tất từ `in-review → done` qua `TaskDetailModal` kèm trường `review` tùy chọn trong payload `PATCH .../status`). Dùng endpoint Accept cho bước `pending-accept → to-do`. Các bước thực thi đi lần lượt.

Khi kéo thả, Board chỉ đánh dấu cột kế tiếp hợp lệ và gửi request khi thả đúng cột đó. Member kéo task được giao đến tối đa **In Review**; với task cá nhân của chính mình, chủ sở hữu (Member hoặc Manager) có thể kéo hoặc bấm **Review task** để mở `TaskDetailModal` tự review (tùy chọn) và hoàn tất sang **Done**. Manager của project có thể kéo từ **In Review** sang **Done** nếu task không còn rework đang mở. **Pending** dùng nút **Accept**, và thả cùng cột, kéo lùi, nhảy cột hoặc hủy thao tác đều không phát sinh request. Kéo thả và nút chuyển trạng thái dùng chung REST client.

Backend kiểm tra quyền và đối chiếu `expected_status` với trạng thái hiện tại trong cùng thao tác ghi (khóa lạc quan - optimistic locking). Nếu trạng thái đã thay đổi hoặc bước chuyển không hợp lệ, trả `409 Conflict`. Frontend dùng task trả về để cập nhật thẻ. Khi gặp `409`, frontend khôi phục thẻ và tải lại danh sách. Khi task nhóm chuyển thành công sang `in-review`, lưu trạng thái và thông báo cho Manager trong cùng giao dịch. Gửi lại yêu cầu sau khi lần ghi trước đã thành công không được tạo thông báo review thứ hai.

## Request rework

`POST /api/tasks/{task_id}/rework` nhận `{"feedback":"Bổ sung kiểm thử cho luồng đăng nhập.","due_date":null}`. `feedback` bắt buộc có nội dung sau khi bỏ khoảng trắng đầu và cuối. `due_date` là timestamp có UTC offset hoặc `null`. Phản hồi `201` trả trực tiếp `Task` con với `status: "to-do"`, `personal: false`, cùng `project_id` và `user_id` với cha, và `parent_task_id` bằng ID trong URL.

Chỉ Manager của project chứa task có quyền tạo rework cho task nhóm ở `in-review`. Backend kiểm tra trạng thái và việc chưa có task con đang mở trong cùng giao dịch tạo task con. Trả `409` khi trạng thái đã đổi hoặc đã có task con chưa Done. Cả API danh sách và chi tiết đang dùng phải trả `parent_task_id` để khôi phục quan hệ sau khi tải lại. Backend chặn duyệt cha khi còn con mở. Khi duyệt task con cuối cùng, backend lưu trạng thái mới của cha trong cùng giao dịch và trả trạng thái đã lưu qua các API đọc. Frontend tải lại Board và chi tiết cha.

## Task cá nhân

Frontend dùng `POST /api/projects/{project_id}/tasks` với `personal: true` trong form **Create task**. Backend phải lấy chủ sở hữu từ phiên, chặn `user_id` khác tài khoản đang đăng nhập và trả task ở `to-do`. Manager và Member đều có thể tạo task cá nhân trong project mình tham gia. API danh sách và chi tiết chỉ trả task cá nhân cho chủ sở hữu. Loại task này khỏi số liệu team/sprint và mọi luồng gán hàng loạt Sprint/Purpose. [Hợp đồng chung cho Create task](manual-task-api-contract.md#create-and-assign)

## Đề xuất chia sprint

Manager mở **Assign tasks → Sprint** và chọn **Auto assign** trong cùng hộp thoại. Frontend tự tải đề xuất khi đã chọn project có task đủ điều kiện và cờ API bật. Bản xem trước điền sẵn theo phản hồi backend. Manager có thể chỉnh tên và ngày của sprint mới, đổi sprint của từng task hoặc để task chưa được gán. Frontend chỉ gửi Apply khi còn task được chọn sprint hợp lệ. Khi chuyển giữa hai chế độ trong cùng project, form giữ bản nháp cho mỗi chế độ.

Chỉ Manager của project được preview và apply. `POST /api/projects/{project_id}/sprint-proposals` gửi body rỗng và trả một đề xuất với ID dạng chuỗi. Preview lưu dữ liệu đề xuất cần để kiểm tra xung đột, còn sprint và phân công trên Board chỉ được ghi khi Apply.

```json
{
  "proposal_id": "proposal-42",
  "sprints": [
    {"sprint_key":"existing-3","sprint_id":3,"name":"Sprint 1","start_date":"2026-11-16","end_date":"2026-11-22"},
    {"sprint_key":"new-1","sprint_id":null,"name":"Sprint 2","start_date":"2026-11-23","end_date":"2026-11-29"}
  ],
  "assignments": [
    {"task_id":43,"sprint_key":"new-1"},
    {"task_id":44,"sprint_key":null}
  ]
}
```

- `sprint_key` là khóa chuỗi duy nhất trong một đề xuất. `sprint_id` xác định sprint hiện có trong project, hoặc `null` với sprint mới. Ngày dùng dạng `YYYY-MM-DD`. Manager được chỉnh tên và ngày của sprint mới. Giá trị của sprint hiện có giữ theo bản preview.
- `assignments` chứa mỗi task nhóm đủ điều kiện, chưa có sprint trong project đúng một lần. `sprint_key` tham chiếu một sprint trong đề xuất hoặc dùng `null` để task tiếp tục chưa có sprint. Các lần chia tiếp theo chỉ xét task chưa có sprint.
- `POST /api/projects/{project_id}/sprint-proposals/{proposal_id}/apply` nhận `{"sprints":[...],"assignments":[...]}` từ bản preview đã chỉnh. Backend xác minh quyền, project, ID đề xuất, tập task và sprint, trường được phép sửa, tên sprint và khoảng ngày hợp lệ. Tạo sprint và lưu các phân công trong cùng giao dịch. Các task đã có sprint giữ nguyên. Thành công trả `204`. Frontend tải lại danh sách sprint và Board sau khi Apply.
- Trả `409` nếu đề xuất hết hạn, đã dùng hoặc dữ liệu liên quan đã đổi. Frontend tải lại dữ liệu liên quan, yêu cầu một đề xuất mới và chờ Manager xem và xác nhận lại. Hủy preview kết thúc luồng mà không gửi Apply.

## Quản lý Sprint và Purpose thủ công

Trong một project, Task Board chọn sẵn và khóa project. Trong **All Projects**, chỉ hiện những project mà người dùng có vai trò Manager. Ở **Sprint → Manual assign** hoặc **Purpose**, Manager có thể tìm task theo tên, chọn tất cả kết quả đang hiển thị và kiểm tra số task đã chọn trước khi gửi. Mỗi chế độ giữ bản nháp riêng trong cùng project. Tìm kiếm giữ lựa chọn của các task nằm ngoài kết quả hiện tại. Các route dưới đây dùng token phiên và đều yêu cầu Manager của project trong URL.

| Endpoint                                   | JSON gửi                                                                                       | Phản hồi                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `POST /api/projects/7/sprints`             | `{"name":"Release Sprint","description":"","start_date":"2026-12-02","end_date":"2026-12-12"}` | `201` với `{id,project_id,name,description,start_date,end_date}` đã lưu |
| `POST /api/projects/7/purposes`            | `{"description":"Release validation"}`                                                         | `201` với `{id,project_id,description}` đã lưu                          |
| `POST /api/projects/7/sprint-assignments`  | `{"sprint_id":12,"task_ids":[42,43]}`                                                          | `204`, body rỗng                                                        |
| `POST /api/projects/7/purpose-assignments` | `{"purpose_id":5,"task_ids":[42,43]}`                                                          | `204`, body rỗng                                                        |

- Tên sprint bắt buộc và dài tối đa 100 ký tự sau khi bỏ khoảng trắng đầu cuối. Mô tả sprint có thể là chuỗi rỗng. Hai ngày dùng `YYYY-MM-DD`, với ngày kết thúc cùng ngày hoặc sau ngày bắt đầu. Mô tả purpose phải có nội dung.
- `task_ids` gồm ít nhất một ID, không lặp. Sprint và tất cả task phải thuộc project trong URL. Chỉ gán task nhóm có `sprint_id: null`. Kiểm tra và lưu toàn bộ task trong một giao dịch. Trả `409` nếu trạng thái phân công đã thay đổi, giữ nguyên dữ liệu của cả nhóm khi có lỗi. Frontend tải lại Board và chỉ giữ lựa chọn với các task còn đủ điều kiện.
- Sau khi tạo sprint hoặc purpose, API đọc hiện tại phải trả dữ liệu vừa tạo. Frontend chọn sẵn đích mới. Sau khi gán Sprint hoặc Purpose, GET danh sách và chi tiết trả `sprint_id` hoặc `purpose_id` mới để cập nhật Board. Mỗi route gán chỉ cập nhật trường tương ứng.
- Purpose là nhãn phân loại task dự án theo [Use Case Specifications, UC 2.10, trang 12–13](../requirements/Use_Case_Specifications.pdf#page=12), ví dụ QA hoặc Backend. Manager có thể chọn nhãn khi tạo task dự án qua **Create task**. Khi chọn **Group by → Purpose**, Board chỉ hiện nhóm có ít nhất một task mang nhãn và thỏa bộ lọc hiện tại. Trong **Assign tasks → Purpose**, **New purpose** chọn sẵn nhãn mới để gán. Hộp thoại chỉ liệt kê task dự án chưa có Purpose, kể cả task đã có sprint.
- Khi gán Purpose, kiểm tra quyền Manager, Purpose cùng project và ít nhất một ID task nguyên dương, duy nhất. Task phải thuộc cùng project, là task dự án và có `purpose_id: null`. Lưu toàn bộ danh sách trong một giao dịch, chỉ cập nhật `purpose_id`. Trả `422` cho payload hoặc Purpose không hợp lệ, `409` nếu một task không còn đủ điều kiện. Frontend tải lại dữ liệu và giữ các lựa chọn còn hợp lệ khi có xung đột. API đọc danh sách và chi tiết trả `purpose_id` đã lưu để Board nhóm lại.
- Giữ các cờ ghi ở mục **Cấu hình frontend** ở trạng thái tắt trên backend hiện tại cho tới khi cung cấp và nghiệm thu route tương ứng. Chế độ mock bật riêng các cờ gán Sprint và Purpose.

## Đề xuất gán Purpose

Manager mở **Assign tasks → Purpose → Auto assign**. Frontend gọi `POST /api/projects/{project_id}/purpose-proposals` với body rỗng khi project có task dự án chưa gắn nhãn. Backend xác nhận quyền Manager và có thể đề xuất nhãn hiện có hoặc nhãn mới, kể cả khi project chưa có Purpose. Tạo đề xuất chưa ghi nhãn hay thay đổi task. Phản hồi `200`:

```json
{
  "proposal_id": "purpose-preview-1",
  "purposes": [
    {"purpose_key": "existing-5", "purpose_id": 5, "description": "QA"},
    {"purpose_key": "new-1", "purpose_id": null, "description": "Access & permissions"}
  ],
  "assignments": [
    {"task_id": 42, "purpose_key": "new-1"},
    {"task_id": 43, "purpose_key": null}
  ]
}
```

- `purpose_key` là khóa duy nhất trong đề xuất. Với nhãn hiện có, `purpose_id` là ID thuộc project. Với nhãn đề xuất mới, `purpose_id` bằng `null`. `assignments` có đúng một mục cho mỗi task dự án đủ điều kiện trong snapshot, bao gồm task đã có Sprint. Giá trị `purpose_key: null` giữ task ở trạng thái chưa có nhãn. Khi hết task đủ điều kiện, trả `assignments: []`.
- Manager có thể đổi tên nhãn mới, đổi nhãn cho từng task hoặc chọn **Leave without a purpose**. Apply gọi `POST /api/projects/{project_id}/purpose-proposals/{proposal_id}/apply` với cả mảng `purposes` lẫn `assignments`. Kiểm tra khớp tập khóa nhãn và ID task với đề xuất, mỗi task xuất hiện đúng một lần và ít nhất một task có nhãn. Trong mảng nhãn, Manager chỉ sửa `description` của nhãn mới. Tên nhãn mới được dùng phải có nội dung sau khi bỏ khoảng trắng đầu cuối và không trùng tên, kể cả khác chữ hoa/thường.
- Trong cùng một giao dịch, tạo các nhãn mới được ít nhất một task chọn, ánh xạ khóa đề xuất sang ID thật và cập nhật `purpose_id`. Các nhãn mới bỏ trống hoặc không được chọn không được tạo. Thành công trả `204`. API đọc danh sách và chi tiết trả nhãn vừa lưu.
- Backend gắn đề xuất với project, người tạo và snapshot task/Purpose. Trả `401` hoặc `403` nếu phiên hoặc quyền không hợp lệ, `422` nếu payload không hợp lệ, và `409` nếu đề xuất đã hết hạn, đã dùng hoặc dữ liệu liên quan đã đổi. Khi có `409`, frontend tải lại Board, xin đề xuất mới và chờ Manager xác nhận lần nữa.

### Route đọc và giới hạn tích hợp

| Dữ liệu của Assign tasks        | Route backend hiện có                                                                                   | Frontend                                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Task trong project              | `GET /api/{user_id}/projects/{project_id}/tasks`                                                        | Dùng mặc định để liệt kê task và tải lại Board                       |
| Vai trò và danh sách thành viên | `GET /api/{user_id}/projects/{project_id}/role`, `GET /api/{user_id}/projects/{project_id}/members`     | Dùng để giới hạn các project Manager được phép chọn và hiển thị task |
| Sprint và Purpose               | `GET /api/{user_id}/projects/{project_id}/sprints`, `GET /api/{user_id}/projects/{project_id}/purposes` | Dùng để hiển thị đích gán và tra tên trên Board                      |

Các route metadata trả `200` với JSON trực tiếp. Danh sách project có `id`, `name`, `platform`. Route `/role` trả tên vai trò và frontend so sánh `manager` không phân biệt hoa thường. Route `/members` trả mảng `{user_id,username,fullname}`; frontend dùng `username` khi `fullname` trống. Route `/sprints` trả mảng `{id,project_id,name,description,start_date,end_date}` và `/purposes` trả mảng `{id,project_id,description}`. Đọc lại sau thao tác ghi phải thấy ngay dữ liệu đã lưu. Trả `[]` khi project hợp lệ chưa có Sprint/Purpose và lỗi HTTP khi đọc thất bại.

`PATCH /api/tasks/{task_id}` có thể cập nhật metadata của một task. Adapter hiện tại chưa nhận danh tính đã xác thực để kiểm tra quyền Manager và route này chưa hỗ trợ điều kiện task còn trống hoặc giao dịch nguyên tử cho một nhóm. Luồng **Assign tasks** dùng các route ghi theo project trong hợp đồng trên để tránh lưu dở dang và ghi đè task đã được phiên khác gán.

## Feedback

`GET /api/tasks/42/feedback` trả mảng trực tiếp, ví dụ:

```json
[
  {
    "id": 101,
    "task_id": 42,
    "project_id": 7,
    "requester_id": 12,
    "reason": "deadline",
    "member_feedback": "Cần thêm một ngày để kiểm thử trên thiết bị.",
    "manager_response": null,
    "requested_due_date": "2026-11-26T23:59:00+07:00",
    "status": "open"
  }
]
```

Manager thấy feedback của task thuộc project mình quản lý. Member thấy những feedback do mình gửi. Trả `[]` nếu người gọi có quyền đọc và không có bản ghi phù hợp. Trạng thái feedback gồm `open`, `resent` và `feedback_rejected`, tách biệt với trạng thái Kanban.

### Gửi feedback

`POST /api/tasks/42/feedback`

```json
{
  "reason": "scope",
  "member_feedback": "Đề xuất kiểm thử luồng desktop trong sprint này.",
  "requested_due_date": null
}
```

Chỉ assignee được gửi. `reason` nhận `scope`, `deadline`, `assignee` hoặc `other`. `member_feedback` là nội dung đã bỏ khoảng trắng đầu cuối và phải có nội dung. Chỉ lý do `deadline` cho phép `requested_due_date` khác `null`, với timestamp có UTC offset. Có thể gửi `null` khi chưa có ngày đề xuất.

Backend tạo feedback ở trạng thái `open`, lấy `requester_id` từ phiên, và gửi thông báo kèm `feedback_id` cho Manager. Task đang Pending giữ nguyên `pending-accept`.

### Xử lý feedback

`PATCH /api/tasks/42/feedback/101` chỉ dành cho Manager của project chứa task. Backend xác minh `feedback_id` thuộc đúng task trong URL.

| `action` | Payload và kết quả                                                                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reply`  | Gửi `manager_response` có nội dung. Lưu câu trả lời, giữ trạng thái feedback và task.                                                                                                                        |
| `resend` | Gửi `manager_response` dạng chuỗi hoặc `null`. Có thể kèm `task` chứa metadata đã chỉnh. Lưu feedback thành `resent` và cập nhật metadata trong cùng giao dịch. Task Pending tiếp tục chờ assignee xác nhận. |
| `reject` | Gửi `manager_response` dạng chuỗi hoặc `null`. Lưu feedback thành `feedback_rejected` và giữ trạng thái nhận task.                                                                                           |

Ví dụ `resend` kèm chỉnh sửa:

```json
{
  "action": "resend",
  "manager_response": "Đã cập nhật hạn và để task ngoài sprint.",
  "task": {
    "title": "Review prototype",
    "description": "Verify the mobile layout.",
    "user_id": 12,
    "purpose_id": 5,
    "sprint_id": null,
    "due_date": "2026-11-26T23:59:00+07:00"
  }
}
```

Khi có `task`, các trường chỉnh sửa được hỗ trợ là `title`, `description`, `user_id`, `purpose_id`, `sprint_id` và `due_date`. Trường không gửi giữ giá trị cũ. Giá trị `null` cho `purpose_id`, `sprint_id` hoặc `due_date` xóa giá trị tương ứng. Backend xác minh assignee, purpose và sprint thuộc đúng project. Với `reply` và `reject`, frontend chỉ gửi `action` và `manager_response`.

## Bàn giao từ Task Extraction

Handler hiện có `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{candidate_id}/promote` là điểm bàn giao. Thành công trả `{"success":true,"task_id":42}`, trong đó `task_id` là ID số của task đã lưu trên Board. Backend kiểm tra Manager theo phiên xác thực. Nếu vẫn giữ `user_id` trong URL, giá trị này phải khớp với người gọi đã xác thực.

- Candidate chỉ xuất hiện trong Extraction trước khi được duyệt. Duyệt tạo đúng một task `pending-accept` và thông báo cho assignee. Duyệt lại cùng candidate trả cùng `task_id`, giữ nguyên task và số thông báo đã tạo.
- Giữ assignee, `purpose_id`, sprint, deadline có offset hoặc `null`, và các tài nguyên đã duyệt. Ánh xạ `parent_ref` sang `parent_task_id` thật. Nếu candidate cha bị loại, task con được duyệt có `parent_task_id: null`.
- Duyệt của Manager đưa task vào Pending. Khi task xuất hiện ở Pending, assignee có thể gửi feedback hoặc dùng Accept để đưa chính task đó sang `to-do`.

## Thông báo dùng chung

Frontend tiếp tục đọc `GET /api/{user_id}/notifications` và đánh dấu đã đọc qua `POST /api/{user_id}/projects/{project_id}/notifications/mark-all-read`. Các bản ghi thông báo task dùng `id`, `user_id` của người nhận, `project_id`, `task_id`, `created_at`, `unread`, `task_title`, `due_date` (có thể `null`), `kind`, `event`, `actor_id`, `note` và `feedback_id` (có thể `null`).

- Event là `assigned` khi tạo task `pending-accept`, `submitted_for_review` khi task chuyển sang `in-review`, `rework-requested` khi task chuyển sang `rework-requested`, và `completed` khi task chuyển sang `done`.
- Thay đổi `attachments`, `purpose` hoặc `sprint` khi không đồng thời đổi trạng thái tạo event `task_updated`. Feedback mới ở trạng thái `open` tạo event `feedback` cho Manager; chuyển trạng thái feedback sang `resent` hoặc `feedback_rejected` tạo event tương ứng cho assignee.
- Summary của project dùng thêm event `summary_created`. Notification cấp project có `task_id`, `task_title` và `due_date` bằng `null`; các notification feedback có `feedback_id` và `feedback_reason` khi có thể xác định.

## Quản lý metadata và tài nguyên trong Task Detail

Backend đã đăng ký `PATCH /api/tasks/{task_id}`, `POST /api/tasks/{task_id}/resources` và `DELETE /api/tasks/{task_id}/resources/{resource_id}`. Hợp đồng hiện tại quy định Manager sửa metadata và Manager hoặc assignee quản lý link. PATCH nhận các trường đã chỉnh và giữ giá trị của những trường bị bỏ qua. Endpoint thêm link nhận `{"link":"https://example.com/spec"}` và trả `201` với `{id,task_id,link}`. Endpoint xóa trả `204`. Cần xác minh quyền qua phiên và đồng bộ mã lưu link với cột `Resource.url` trước khi nối thao tác ghi. [Hợp đồng Manual Task Assignment](manual-task-api-contract.md#core-metadata-edits)

Các bổ sung dưới đây là **đề xuất**, đang chờ backend và frontend thống nhất.

| Khoảng trống             | Hợp đồng đề xuất                                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sửa tiêu đề độc lập      | Mở rộng `PATCH /api/tasks/{task_id}` để nhận `title` tùy chọn. Khi có, tiêu đề phải chứa 1–100 ký tự sau khi bỏ khoảng trắng đầu cuối. Trả `200` có `title` đã lưu. `description` chỉnh riêng. Schema PATCH hiện tại từ chối `title`.                                                     |
| Đọc danh sách link có ID | `GET /api/tasks/{task_id}/resources` trả `200` với `[{id,task_id,link}]`, hoặc `[]` nếu người gọi có quyền xem và chưa có link. Frontend đọc lại danh sách sau khi thêm/xóa và dùng ID trong URL xóa.                                                                                     |
| Tệp đính kèm             | `POST /api/tasks/{task_id}/attachments` nhận `multipart/form-data` với trường `file`, trả `201` với `{id,task_id,file_name,content_type,size_bytes}`. GET cùng URL trả mảng metadata. `GET /api/tasks/{task_id}/attachments/{attachment_id}` tải nội dung tệp. DELETE cùng URL trả `204`. |

Quyền đọc link và tệp theo quyền đọc task. Quyền thêm/xóa dành cho Manager của project hoặc assignee. Server kiểm tra tài nguyên thuộc task trong URL, trả `404` nếu tài nguyên ngoài phạm vi và `403` nếu người gọi không có quyền thao tác với tài nguyên đã xác định. Lưu tệp thất bại trả lỗi để UI giữ trạng thái cũ. Giới hạn kích thước, loại tệp và bộ lưu trữ cần được chốt trước khi triển khai uploader.

## Lỗi và nghiệm thu

| HTTP  | Trường hợp                                                              |
| ----- | ----------------------------------------------------------------------- |
| `401` | Phiên thiếu hoặc không hợp lệ                                           |
| `403` | Người gọi đã đăng nhập nhưng thiếu quyền với tài nguyên hoặc thao tác   |
| `404` | Project, task hoặc feedback không tồn tại trong phạm vi URL             |
| `409` | Trạng thái đổi kể từ lúc frontend đọc hoặc bước chuyển vi phạm workflow |
| `422` | ID, JSON, enum hoặc timestamp không đúng hợp đồng                       |

Lỗi nghiệp vụ nên trả `detail` dạng chuỗi để frontend hiển thị, ví dụ `{"detail":"Task status changed. Reload and try again."}`.

- [ ] Manager duyệt hai lần cùng candidate và nhận cùng task ID. Board hiển thị đúng một thẻ Pending với metadata đã duyệt.
- [ ] Assignee chấp nhận cùng task sang To Do. Gửi lại Accept vẫn thành công. Người khác nhận `403`.
- [ ] Member gửi task nhóm vào In Review, Manager nhận đúng một thông báo kể cả khi client gửi lại yêu cầu, và Member nhận `403` nếu tự duyệt task nhóm sang Done.
- [ ] Hai client cập nhật dựa trên cùng trạng thái cũ. Yêu cầu xung đột nhận `409` và board tải lại trạng thái đã lưu.
- [ ] Kéo một task qua cột liền sau và đọc lại sau khi tải trang. Thử kéo lùi, nhảy cột hoặc kéo sang Done bằng Member, kiểm tra frontend không gửi request ghi.
- [ ] Scope gửi ngày đề xuất bằng `null`. Deadline nhận timestamp có offset. Manager và Member nhìn thấy đúng feedback theo quyền. Thông báo mở đúng feedback.
- [ ] Reply giữ trạng thái, Resend lưu feedback và sửa task cùng nhau, Reject giữ Pending khi task chưa được chấp nhận.
- [ ] Sau khi bật `VITE_TASK_BOARD_API=contract`, mở Task Detail bằng tài khoản assignee, dùng Send, rồi dùng tài khoản Manager cùng project để thử Reply, Resend và Reject. Kiểm tra phản hồi và dữ liệu sau khi tải lại.
- [ ] Bật riêng rework, tạo từ card và Task Detail, kiểm tra liên kết sau khi tải lại, chặn duyệt cha khi còn con mở và đọc trạng thái cha sau khi duyệt con cuối. Thử lại với Member và Manager của project khác.
- [ ] Tạo task cá nhân qua Create task bằng Manager và Member. Kiểm tra chủ sở hữu lấy từ phiên, thẻ chỉ chủ sở hữu thấy và số liệu team không tăng.
- [ ] Bật riêng sprint. Hủy preview, chỉnh tên/ngày và phân công rồi Apply, thử chia tiếp theo và tạo xung đột để kiểm tra preview mới.
- [ ] Bật riêng gán Purpose thủ công và tự động. Kiểm tra tạo và đổi tên nhãn đề xuất, lưu chỉ nhãn được dùng, hủy bản xem trước, bỏ qua task và thử xung đột. Kiểm tra Board và Task Detail sau khi lưu.
- [ ] Bật riêng quản lý sprint thủ công. Tạo Sprint và Purpose, kiểm tra chúng xuất hiện trong các lựa chọn của project, rồi gán nhiều task chưa có sprint và đọc lại Board và Task Detail. Kiểm tra quyền bằng Member và thử task đã được xếp bởi một phiên khác.
- [ ] Manager tạo project task kèm link. Sau `201`, tải lại Board và Task Detail để kiểm tra title, assignee, deadline, cha, sprint, purpose và link. Thử lại bằng tài khoản Member và với assignee ở project khác để kiểm tra server từ chối.
- [ ] Tạo task kèm file và link web trong cùng request multipart. Kiểm tra tải được tệp sau khi mở lại Task Detail, đồng thời thử lỗi lưu file để xác nhận không tạo task hoặc link dở dang.
- [ ] Sau khi có UI quản lý metadata và tài nguyên, kiểm tra quyền sửa tiêu đề của Manager, quyền thêm/xóa link hoặc tệp của assignee, và dữ liệu sau khi tải lại Task Detail.

Frontend kiểm thử các luồng này với API giả lập. Nghiệm thu tích hợp thực hiện khi backend cung cấp các endpoint tương ứng.

Mã frontend tham chiếu [Task Board API](../../src/frontend/src/services/api/tasks.ts), [Feedback và Inbox](../../src/frontend/src/services/api/inbox.ts), [Task Extraction](../../src/frontend/src/services/api/extraction.ts).
