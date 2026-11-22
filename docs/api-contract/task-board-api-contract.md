# Interactive Task Board REST API

## Phạm vi

Hợp đồng dành cho backend tích hợp Kanban, Feedback trong Task Detail, rework, task cá nhân và chia sprint. Cấu hình mặc định dùng API hiện có cho danh sách, chi tiết, Accept và chuyển trạng thái.

Board có năm cột. **Pending** là bước chờ người được giao xác nhận sau khi Manager duyệt task trích xuất từ UC 2.6. Bốn trạng thái thực thi **To do → In progress → In review → Done** thuộc UC 2.10. Task thủ công bắt đầu ở **To do**. [Use Case Specifications, UC 2.6–2.11](../requirements/Use_Case_Specifications.pdf) · [Manual Task Assignment](manual-task-api-contract.md) · [Task Extraction](extraction-api-contract.md)

## Tình trạng tích hợp Task Board

| Thao tác | Frontend | Backend trong repo và phần còn thiếu |
| --- | --- | --- |
| Đọc Board, lọc và nhóm | Tải task và dữ liệu project theo phạm vi đã chọn. All Projects gọi theo từng project. Assignee, Status, Sprint và nhóm Time/Purpose được xử lý trong frontend. | Có API đọc hiện tại. API đọc task chưa trả `parent_task_id` và chưa giới hạn task cá nhân theo chủ sở hữu. |
| Mở Task Detail, xem link | Đọc task và mở link đính kèm đã có. | Dữ liệu hiện tại trả URL, thiếu ID cần để xóa từng link. |
| Accept, kéo thả và đổi trạng thái | Accept dùng route hiện tại. Kéo thả và nút trên thẻ hoặc trong Task Detail dùng chung luồng chuyển trạng thái. | Route Accept hiện nhận ID người dùng từ query. Đổi trạng thái dùng GET → POST → GET. Cần xác thực người gọi và ghi có điều kiện cùng giao dịch để thực thi đầy đủ hợp đồng mới. |
| New project task | Có form Manager, gửi POST và tải lại Board khi nhận xác nhận `201`. | Có route. Ghi task với schema hiện tại còn thiếu `Task.title` và ghi sai tên cột resource. |
| New personal task | Có form cho Manager và Member. Mặc định ở chế độ xem trước. | Chưa có POST tạo task cá nhân. Cần bảo vệ cả danh sách lẫn chi tiết trước khi bật cờ. |
| Feedback trong Task Detail | Có gửi, xem, Reply, Resend và Reject khi bật `VITE_TASK_BOARD_API=contract`. | Có các route feedback theo user/project. Backend chưa đăng ký các route theo task mà client dùng. |
| Request rework | Có từ thẻ và Task Detail, khi bật cờ rework. | Chưa có POST tạo task con. API đọc đang dùng cũng cần trả liên kết cha/con để giữ quan hệ sau khi tải lại. |
| Assign new tasks to sprint | Manager chọn sprint và các task chưa được xếp. Có hai modal tạo Sprint và Purpose, cùng luồng Auto assign gồm xem trước, chỉnh sửa và Apply. | Có API đọc Sprint và Purpose. Chưa có ba route ghi thủ công và hai route tự động. |
| Sửa metadata và quản lý tài nguyên sau khi tạo | Task Detail chỉ đọc metadata và mở link. Resend có form chỉnh metadata riêng trong luồng feedback. | Có route PATCH metadata và thêm/xóa link. Thiếu UI, client và API đọc danh sách link có ID. Tải tệp đính kèm còn thiếu UI và API. [Quản lý metadata và tài nguyên](#quản-lý-metadata-và-tài-nguyên-trong-task-detail) |

Dữ liệu project cho Board lấy từ `GET /api/{user_id}/projects` và các route `GET /api/{user_id}/projects/{project_id}/role`, `/members`, `/purposes`, `/sprints` dưới cùng đường dẫn project. [Hook đọc và làm mới Board](../../src/frontend/src/features/tasks/useBoard.ts) · [API tasks](../../src/frontend/src/services/api/tasks.ts) · [API Feedback](../../src/frontend/src/services/api/inbox.ts)

## Cấu hình frontend

| Cờ | Điều kiện bật |
| --- | --- |
| `VITE_TASK_BOARD_API=contract` | Backend cung cấp danh sách, chi tiết, Accept, chuyển trạng thái và các route Feedback trong phần Endpoints theo hợp đồng mới. Cờ này bật cả Send, Reply, Resend và Reject trong Task Detail. |
| `VITE_TASK_REWORK_API=true` | Backend hỗ trợ tạo rework, trả `parent_task_id` trên API danh sách và chi tiết đang dùng, đồng thời cập nhật task cha khi duyệt task con cuối cùng. |
| `VITE_TASK_PERSONAL_API=true` | Backend hỗ trợ tạo task cá nhân và thực thi quyền riêng tư trên API danh sách, chi tiết và số liệu. |
| `VITE_TASK_SPRINT_API=true` | Backend hỗ trợ cả preview và apply, và API sprint hiện có trả sprint đã lưu sau khi apply. |
| `VITE_TASK_SPRINT_MANAGEMENT_API=true` | Backend hỗ trợ tạo Sprint, tạo Purpose và gán task vào sprint theo nhóm, cùng các API đọc trả trạng thái mới. |

Các cờ thao tác độc lập với nhau và với `VITE_TASK_BOARD_API`. Giá trị mặc định tắt. Đặt các giá trị trong môi trường Vite trước khi chạy dev server hoặc build frontend. Khi tắt cờ cá nhân hoặc quản lý sprint thủ công, form vẫn mở ở chế độ xem trước và khóa nút lưu. Khi tắt cờ sprint tự động, modal Auto assign hiển thị trạng thái chưa khả dụng và khóa Preview. Khi tắt cờ rework, nút tương ứng báo chưa khả dụng.

### Tạo task từ Task Board

| Nút | Endpoint | Payload |
| --- | --- | --- |
| **New project task** → **Project Deliverable** | `POST /api/projects/{project_id}/tasks` | `description` gồm tiêu đề và nội dung, cách nhau bằng hai ký tự xuống dòng khi có nội dung. Các trường còn lại gồm `due_date`, `user_id`, `parent_task_id`, `sprint_id`, `purpose_id` và `resources`. |
| **New personal task** hoặc **New project task** → **Personal Task** | `POST /api/projects/{project_id}/personal-tasks` | `title`, `description` và `due_date`. Server lấy assignee từ phiên. |

Frontend gửi token phiên qua `Authorization: Bearer <token>` khi có, xác nhận phản hồi `201` với ID dương, đúng project, trạng thái `to-do` và loại task mong đợi, rồi tải lại Board. Với task dự án, frontend còn kiểm tra phản hồi có đúng assignee đã chọn. Khi gửi lỗi, form giữ bản nháp để người dùng kiểm tra hoặc thử lại.

Backend trong repo đã đăng ký route tạo task dự án. Mã ghi hiện tại chưa cung cấp giá trị cho cột bắt buộc `Task.title` và dùng `Resource.link` trong khi schema khai báo `Resource.url`. Các sai khác này có thể làm POST thất bại khi chạy với schema trong repo. Route tạo task cá nhân chưa có trong backend này, vì vậy giữ `VITE_TASK_PERSONAL_API=false`. [Hợp đồng Manual Task Assignment](manual-task-api-contract.md)

## API dùng với backend hiện tại

| Thao tác | API hiện có | Cách frontend sử dụng |
| --- | --- | --- |
| Danh sách task | `GET /api/{user_id}/projects/{project_id}/tasks` | Đọc danh sách theo project ngay từ lần gọi đầu. |
| Chi tiết task | `GET /api/{user_id}/projects/{project_id}/tasks/{task_id}` | Dùng project từ board hoặc đường dẫn thông báo. |
| Accept | `POST /api/tasks/{task_id}/accept?user_id={user_id}` | Đọc lại Task Detail sau phản hồi `{task_id,status}`. |
| Chuyển trạng thái | `POST /api/{user_id}/projects/{project_id}/tasks/{task_id}` | Dùng cùng luồng đọc, ghi và xác nhận cho nút trên card, Task Detail và kéo thả. |
| Project và dữ liệu bộ lọc | `GET /api/{user_id}/projects` và `GET /api/{user_id}/projects/{project_id}/{role,members,purposes,sprints}` | Đọc project mà người dùng tham gia và dữ liệu của từng project. Mỗi mục trong ngoặc là một route GET riêng. |
| Tạo project task | `POST /api/projects/{project_id}/tasks` | Đã nối nút **Create & Assign Task**. Chờ backend sửa lưu title, resource và phân quyền trước khi nghiệm thu ghi dữ liệu thật. |
| Thông báo vào Task Detail | `GET /api/{user_id}/notifications` và `POST /api/{user_id}/projects/{project_id}/notifications/mark-all-read` | Inbox đọc thông báo, đánh dấu đã đọc và mở đúng task từ liên kết. |
| Duyệt candidate | `POST /api/{user_id}/projects/{project_id}/extracted-tasks/{candidate_id}/promote` | Xử lý phản hồi `{success,message}` hiện tại và tải lại danh sách. ID task trong phản hồi là yêu cầu của hợp đồng mới. |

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

Frontend đã có mã gọi cả 14 thao tác trong bảng. Backend trong repo còn thiếu 13 route theo đúng cặp method và URL. Route Accept đã đăng ký, nhưng cần nâng cấp xác thực và phản hồi. Bảng này chỉ liệt kê các hợp đồng mà frontend hiện đã có client.

| Method và URL | Backend cần bàn giao | Phản hồi thành công | Cờ frontend |
| --- | --- | --- | --- |
| `GET /api/projects/{project_id}/tasks` | Thêm danh sách task theo phiên. [Danh sách và chi tiết](#danh-sách-và-chi-tiết) | `200`, `Task[]` | `VITE_TASK_BOARD_API=contract` |
| `GET /api/tasks/{task_id}` | Thêm chi tiết và kiểm tra quyền đọc. [Danh sách và chi tiết](#danh-sách-và-chi-tiết) | `200`, `Task` | `VITE_TASK_BOARD_API=contract` |
| `POST /api/tasks/{task_id}/accept` | Nâng cấp route hiện tại để đối chiếu người gọi trong phiên với assignee đã lưu và trả toàn bộ task. [Accept task](#accept-task) | `200`, `Task` | `VITE_TASK_BOARD_API=contract` |
| `PATCH /api/tasks/{task_id}/status` | Thêm cập nhật kèm `expected_status`. [Chuyển trạng thái](#chuyển-trạng-thái-theo-hợp-đồng-mới) | `200`, `Task` | `VITE_TASK_BOARD_API=contract` |
| `GET /api/tasks/{task_id}/feedback` | Thêm đọc feedback theo task và quyền người gọi. [Feedback](#feedback) | `200`, `Feedback[]` | `VITE_TASK_BOARD_API=contract` |
| `POST /api/tasks/{task_id}/feedback` | Thêm gửi feedback và thông báo Manager. [Gửi feedback](#gửi-feedback) | `201`, `Feedback` | `VITE_TASK_BOARD_API=contract` |
| `PATCH /api/tasks/{task_id}/feedback/{feedback_id}` | Thêm Reply, Resend và Reject. [Xử lý feedback](#xử-lý-feedback) | `200`, `Feedback` | `VITE_TASK_BOARD_API=contract` |
| `POST /api/tasks/{task_id}/rework` | Thêm tạo task con. [Request rework](#request-rework) | `201`, `Task` con | `VITE_TASK_REWORK_API=true` |
| `POST /api/projects/{project_id}/personal-tasks` | Thêm tạo task cá nhân. [New personal task](#new-personal-task) | `201`, `Task` cá nhân | `VITE_TASK_PERSONAL_API=true` |
| `POST /api/projects/{project_id}/sprint-proposals` | Thêm tạo bản xem trước. [Đề xuất chia sprint](#đề-xuất-chia-sprint) | `200`, đề xuất sprint | `VITE_TASK_SPRINT_API=true` |
| `POST /api/projects/{project_id}/sprint-proposals/{proposal_id}/apply` | Thêm lưu đề xuất đã duyệt. [Đề xuất chia sprint](#đề-xuất-chia-sprint) | `204`, body rỗng | `VITE_TASK_SPRINT_API=true` |
| `POST /api/projects/{project_id}/sprints` | Thêm tạo sprint bằng tay. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công) | `201`, sprint đã lưu | `VITE_TASK_SPRINT_MANAGEMENT_API=true` |
| `POST /api/projects/{project_id}/purposes` | Thêm tạo purpose bằng tay. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công) | `201`, purpose đã lưu | `VITE_TASK_SPRINT_MANAGEMENT_API=true` |
| `POST /api/projects/{project_id}/sprint-assignments` | Gán nhóm task đã chọn vào sprint có sẵn. [Quản lý Sprint và Purpose thủ công](#quản-lý-sprint-và-purpose-thủ-công) | `204`, body rỗng | `VITE_TASK_SPRINT_MANAGEMENT_API=true` |

Backend lấy danh tính từ phiên xác thực chung. Frontend gửi `Authorization: Bearer <token>` khi có token. Backend kiểm tra quyền trong project của từng tài nguyên. `user_id` trong task và trong payload chỉnh phân công là ID của assignee. `requester_id` trong feedback là ID do backend lấy từ phiên của người gửi. Các ID task, project, feedback và thành viên là số nguyên dương.

### Điều kiện bàn giao và bật cờ

- Với hợp đồng Board mới, backend cần cung cấp phiên xác thực để frontend nhận token và thực thi quyền theo project. API đăng nhập trong repo hiện chưa cấp token. Chỉ bật `VITE_TASK_BOARD_API=contract` sau khi toàn bộ bảy thao tác dùng cờ này đã sẵn sàng. Client chuyển URL đọc và cách gọi Accept theo cờ, không tự quay về API cũ khi request lỗi.
- Trước khi bật Personal Task, cả đường đọc đang dùng và đường đọc còn được mở trên server phải giới hạn task cá nhân theo chủ sở hữu. Bật rework sau khi danh sách và chi tiết trả `parent_task_id` và luồng duyệt task con cập nhật task cha. Bật sprint sau khi kiểm tra được bản xem trước, Apply và đọc lại phân công đã lưu.
- Route tạo project task đã có. Cần ghi `Task.title`, ánh xạ field API `link` sang `Resource.url`, kiểm tra Manager và assignee theo project, rồi ghi task và link trong cùng giao dịch. Xác nhận bằng thao tác tạo và đọc lại trên Board. [Manual Task Assignment](manual-task-api-contract.md#integration-gaps)
- UI và REST client quản lý tài nguyên sau khi tạo được bàn giao riêng. Backend đã đăng ký PATCH metadata và POST/DELETE link. Các route đọc link có ID và tải tệp đính kèm vẫn là đề xuất. [Quản lý metadata và tài nguyên](#quản-lý-metadata-và-tài-nguyên-trong-task-detail)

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

API danh sách trả các task người gọi được phép xem trong project, bao gồm task **Pending** đã được Manager duyệt. Project hợp lệ mà người gọi được phép truy cập nhưng không có task hiển thị trả `[]`. **All Projects** gọi endpoint theo từng project. Frontend lọc theo Assignee, Status và Sprint, rồi nhóm theo Time hoặc Purpose.

API chi tiết trả task theo ID và áp dụng quyền xem tương ứng. Feedback được tải bằng endpoint riêng cho cùng task ID.

Để hiển thị **Assigned by** như prototype, có thể bổ sung `assigned_by` vào phản hồi chi tiết với dạng `{"id":7,"full_name":"Minh Tâm"}` hoặc `null` đối với dữ liệu chưa ghi người giao. Đây là field đề xuất trên route chi tiết, chờ chốt nguồn dữ liệu và bổ sung hiển thị frontend.

### Accept task

`POST /api/tasks/42/accept` không có body hay tham số nhận diện người gọi. Chỉ assignee được chuyển chính task đó từ `pending-accept` sang `to-do`. Trả toàn bộ task đã lưu, giữ nguyên ID. Nếu assignee gửi lại yêu cầu khi task đã ở `to-do`, trả task hiện tại với `200` và giữ nguyên dữ liệu. Với trạng thái khác, trả `409`.

### Chuyển trạng thái theo hợp đồng mới

`PATCH /api/tasks/42/status`

```json
{
  "expected_status": "on-going",
  "status": "in-review"
}
```

| Trạng thái hiện tại | Trạng thái đích | Quyền đối với task nhóm |
| --- | --- | --- |
| `to-do` | `on-going` | Assignee hoặc Manager của project |
| `on-going` | `in-review` | Assignee hoặc Manager của project |
| `in-review` | `done` | Manager của project |

Chủ sở hữu thực hiện các bước chuyển của task cá nhân. Dùng endpoint Accept cho bước `pending-accept → to-do`. Các bước thực thi đi lần lượt.

Backend kiểm tra quyền và đối chiếu `expected_status` với trạng thái hiện tại trong cùng thao tác ghi. Nếu trạng thái đã thay đổi hoặc bước chuyển không hợp lệ, trả `409`. Frontend dùng task trả về để cập nhật thẻ. Khi gặp `409`, frontend khôi phục thẻ và tải lại danh sách. Khi task nhóm chuyển thành công sang `in-review`, lưu trạng thái và thông báo cho Manager trong cùng giao dịch. Gửi lại yêu cầu sau khi lần ghi trước đã thành công không được tạo thông báo review thứ hai.

## Request rework

`POST /api/tasks/{task_id}/rework` nhận `{"feedback":"Bổ sung kiểm thử cho luồng đăng nhập.","due_date":null}`. `feedback` bắt buộc có nội dung sau khi bỏ khoảng trắng đầu và cuối. `due_date` là timestamp có UTC offset hoặc `null`. Phản hồi `201` trả trực tiếp `Task` con với `status: "to-do"`, `personal: false`, cùng `project_id` và `user_id` với cha, và `parent_task_id` bằng ID trong URL.

Chỉ Manager của project chứa task có quyền tạo rework cho task nhóm ở `in-review`. Backend kiểm tra trạng thái và việc chưa có task con đang mở trong cùng giao dịch tạo task con. Trả `409` khi trạng thái đã đổi hoặc đã có task con chưa Done. Cả API danh sách và chi tiết đang dùng phải trả `parent_task_id` để khôi phục quan hệ sau khi tải lại. Backend chặn duyệt cha khi còn con mở. Khi duyệt task con cuối cùng, backend lưu trạng thái mới của cha trong cùng giao dịch và trả trạng thái đã lưu qua các API đọc. Frontend tải lại Board và chi tiết cha.

## New personal task

`POST /api/projects/{project_id}/personal-tasks` nhận `{"title":"Kiểm tra bản nháp","description":"Rà lại phần giới thiệu.","due_date":null}`. `title` bắt buộc, `description` là chuỗi có thể rỗng, và `due_date` là timestamp có UTC offset hoặc `null`. Phản hồi `201` trả trực tiếp `Task` với `status: "to-do"`, `personal: true`, `project_id` từ URL và `user_id` lấy từ phiên. Các trường `sprint_id`, `purpose_id` và `parent_task_id` mặc định `null`.

Manager và Member của project đều có quyền tạo. Chỉ chủ sở hữu được đọc task trên API danh sách và chi tiết. Backend loại task cá nhân khỏi số liệu project, số liệu sprint và đề xuất chia sprint. Trong **All Projects**, người dùng chọn một project mình tham gia.

## Đề xuất chia sprint

Manager mở **Assign new tasks to sprint** (hoặc **Auto-order into sprint** khi chưa có sprint) và chọn **Auto assign** trong cùng hộp thoại. Frontend tự tải đề xuất khi đã chọn project có task đủ điều kiện và cờ API bật. Bản xem trước điền sẵn theo phản hồi backend. Manager có thể chỉnh tên và ngày của sprint mới, đổi sprint của từng task hoặc để task chưa được gán. Frontend chỉ gửi Apply khi còn task được chọn sprint hợp lệ. Khi chuyển giữa hai chế độ trong cùng project, form giữ bản nháp cho mỗi chế độ.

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

Trong một project, Task Board chọn sẵn và khóa project. Trong **All Projects**, chỉ hiện những project mà người dùng có vai trò Manager. Ở **Manual assign**, Manager có thể tìm task theo tên, chọn tất cả kết quả đang hiển thị và kiểm tra số task đã chọn trước khi gửi. Tìm kiếm giữ lựa chọn của các task nằm ngoài kết quả hiện tại. Các route dưới đây dùng token phiên và đều yêu cầu Manager của project trong URL.

| Endpoint | JSON gửi | Phản hồi |
| --- | --- | --- |
| `POST /api/projects/7/sprints` | `{"name":"Release Sprint","description":"","start_date":"2026-12-02","end_date":"2026-12-12"}` | `201` với `{id,project_id,name,description,start_date,end_date}` đã lưu |
| `POST /api/projects/7/purposes` | `{"description":"Release validation"}` | `201` với `{id,project_id,description}` đã lưu |
| `POST /api/projects/7/sprint-assignments` | `{"sprint_id":12,"task_ids":[42,43]}` | `204`, body rỗng |

- Tên sprint bắt buộc và dài tối đa 100 ký tự sau khi bỏ khoảng trắng đầu cuối. Mô tả sprint có thể là chuỗi rỗng. Hai ngày dùng `YYYY-MM-DD`, với ngày kết thúc cùng ngày hoặc sau ngày bắt đầu. Mô tả purpose phải có nội dung.
- `task_ids` gồm ít nhất một ID, không lặp. Sprint và tất cả task phải thuộc project trong URL. Chỉ gán task nhóm có `sprint_id: null`. Kiểm tra và lưu toàn bộ task trong một giao dịch. Trả `409` nếu trạng thái phân công đã thay đổi, giữ nguyên dữ liệu của cả nhóm khi có lỗi. Frontend tải lại Board và chỉ giữ lựa chọn với các task còn đủ điều kiện.
- Sau khi tạo sprint hoặc purpose, API đọc hiện tại phải trả dữ liệu vừa tạo. Sau khi gán task, GET danh sách và chi tiết phải trả `sprint_id` mới. Frontend chọn sẵn sprint mới sau khi tạo và tải lại dữ liệu để cập nhật bộ lọc, thẻ và Task Detail. Tạo Purpose chỉ bổ sung lựa chọn cho project, còn gán task chỉ cập nhật sprint.
- Purpose là nhãn phân loại task dự án theo [Use Case Specifications, UC 2.10, trang 12–13](../requirements/Use_Case_Specifications.pdf#page=12), ví dụ QA hoặc Backend. Manager có thể chọn nhãn khi tạo **Project Deliverable**. Khi chọn **Group by → Purpose**, Board chỉ hiện nhóm có ít nhất một task mang nhãn và thỏa bộ lọc hiện tại. Luồng tạo nhãn lưu danh mục của project, còn luồng tạo task lưu liên kết qua `purpose_id`. Trong hộp thoại gán sprint, **New purpose** nằm trong phần thiết lập project riêng.
- Với backend trong repo, giữ `VITE_TASK_SPRINT_MANAGEMENT_API=false` và `VITE_TASK_SPRINT_API=false` cho tới khi các route tương ứng được cung cấp và nghiệm thu.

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

Manager thấy feedback của task thuộc project mình quản lý. Member thấy những feedback do mình gửi. Trả `[]` nếu người gọi có quyền đọc và không có bản ghi phù hợp. Trạng thái feedback gồm `open`, `resent` và `rejected`, tách biệt với trạng thái Kanban.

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

| `action` | Payload và kết quả |
| --- | --- |
| `reply` | Gửi `manager_response` có nội dung. Lưu câu trả lời, giữ trạng thái feedback và task. |
| `resend` | Gửi `manager_response` dạng chuỗi hoặc `null`. Có thể kèm `task` chứa metadata đã chỉnh. Lưu feedback thành `resent` và cập nhật metadata trong cùng giao dịch. Task Pending tiếp tục chờ assignee xác nhận. |
| `reject` | Gửi `manager_response` dạng chuỗi hoặc `null`. Lưu feedback thành `rejected` và giữ trạng thái nhận task. |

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

- Khi promote, dùng `kind: "task"` và `event: "assigned"` cho assignee. Khi gửi task nhóm vào In review, dùng `kind: "task"` và `event: "submitted_for_review"` cho Manager.
- Khi có feedback mới, dùng `kind: "feedback"` và `event: "feedback_received"`. Bản ghi phải có đúng `task_id` và `feedback_id`. `feedback_reason` là trường tùy chọn để hiển thị nhãn.
- Thông báo phản hồi dùng chung các event `feedback_replied`, `resent` và `feedback_rejected` theo thao tác. Khi thông báo dẫn tới một feedback, giữ đúng `feedback_id` để frontend mở thẳng bản ghi đó trong Task Detail.

## Quản lý metadata và tài nguyên trong Task Detail

Backend đã đăng ký `PATCH /api/tasks/{task_id}`, `POST /api/tasks/{task_id}/resources` và `DELETE /api/tasks/{task_id}/resources/{resource_id}`. Hợp đồng hiện tại quy định Manager sửa metadata và Manager hoặc assignee quản lý link. PATCH nhận các trường đã chỉnh và giữ giá trị của những trường bị bỏ qua. Endpoint thêm link nhận `{"link":"https://example.com/spec"}` và trả `201` với `{id,task_id,link}`. Endpoint xóa trả `204`. Cần xác minh quyền qua phiên và đồng bộ mã lưu link với cột `Resource.url` trước khi nối thao tác ghi. [Hợp đồng Manual Task Assignment](manual-task-api-contract.md#core-metadata-edits)

Các bổ sung dưới đây là **đề xuất**, đang chờ backend và frontend thống nhất.

| Khoảng trống | Hợp đồng đề xuất |
| --- | --- |
| Sửa tiêu đề độc lập | Mở rộng `PATCH /api/tasks/{task_id}` để nhận `title` tùy chọn. Khi có, tiêu đề phải chứa 1–100 ký tự sau khi bỏ khoảng trắng đầu cuối. Trả `200` có `title` đã lưu. `description` chỉnh riêng. Schema PATCH hiện tại từ chối `title`. |
| Đọc danh sách link có ID | `GET /api/tasks/{task_id}/resources` trả `200` với `[{id,task_id,link}]`, hoặc `[]` nếu người gọi có quyền xem và chưa có link. Frontend đọc lại danh sách sau khi thêm/xóa và dùng ID trong URL xóa. |
| Tệp đính kèm | `POST /api/tasks/{task_id}/attachments` nhận `multipart/form-data` với trường `file`, trả `201` với `{id,task_id,file_name,content_type,size_bytes}`. GET cùng URL trả mảng metadata. `GET /api/tasks/{task_id}/attachments/{attachment_id}` tải nội dung tệp. DELETE cùng URL trả `204`. |

Quyền đọc link và tệp theo quyền đọc task. Quyền thêm/xóa dành cho Manager của project hoặc assignee. Server kiểm tra tài nguyên thuộc task trong URL, trả `404` nếu tài nguyên ngoài phạm vi và `403` nếu người gọi không có quyền thao tác với tài nguyên đã xác định. Lưu tệp thất bại trả lỗi để UI giữ trạng thái cũ. Giới hạn kích thước, loại tệp và bộ lưu trữ cần được chốt trước khi triển khai uploader.

## Lỗi và nghiệm thu

| HTTP | Trường hợp |
| --- | --- |
| `401` | Phiên thiếu hoặc không hợp lệ |
| `403` | Người gọi đã đăng nhập nhưng thiếu quyền với tài nguyên hoặc thao tác |
| `404` | Project, task hoặc feedback không tồn tại trong phạm vi URL |
| `409` | Trạng thái đổi kể từ lúc frontend đọc hoặc bước chuyển vi phạm workflow |
| `422` | ID, JSON, enum hoặc timestamp không đúng hợp đồng |

Lỗi nghiệp vụ nên trả `detail` dạng chuỗi để frontend hiển thị, ví dụ `{"detail":"Task status changed. Reload and try again."}`.

- [ ] Manager duyệt hai lần cùng candidate và nhận cùng task ID. Board hiển thị đúng một thẻ Pending với metadata đã duyệt.
- [ ] Assignee chấp nhận cùng task sang To do. Gửi lại Accept vẫn thành công. Người khác nhận `403`.
- [ ] Member gửi task nhóm vào In review, Manager nhận đúng một thông báo kể cả khi client gửi lại yêu cầu, và Member nhận `403` nếu tự duyệt task nhóm sang Done.
- [ ] Hai client cập nhật dựa trên cùng trạng thái cũ. Yêu cầu xung đột nhận `409` và board tải lại trạng thái đã lưu.
- [ ] Scope gửi ngày đề xuất bằng `null`. Deadline nhận timestamp có offset. Manager và Member nhìn thấy đúng feedback theo quyền. Thông báo mở đúng feedback.
- [ ] Reply giữ trạng thái, Resend lưu feedback và sửa task cùng nhau, Reject giữ Pending khi task chưa được chấp nhận.
- [ ] Sau khi bật `VITE_TASK_BOARD_API=contract`, mở Task Detail bằng tài khoản assignee, dùng Send, rồi dùng tài khoản Manager cùng project để thử Reply, Resend và Reject. Kiểm tra phản hồi và dữ liệu sau khi tải lại.
- [ ] Bật riêng rework, tạo từ card và Task Detail, kiểm tra liên kết sau khi tải lại, chặn duyệt cha khi còn con mở và đọc trạng thái cha sau khi duyệt con cuối. Thử lại với Member và Manager của project khác.
- [ ] Bật riêng task cá nhân. Kiểm tra cả Manager lẫn Member trong phạm vi project và All Projects. Đọc lại dưới tài khoản khác và kiểm tra quyền xem chi tiết cùng số liệu project.
- [ ] Bật riêng sprint. Hủy preview, chỉnh tên/ngày và phân công rồi Apply, thử chia tiếp theo và tạo xung đột để kiểm tra preview mới.
- [ ] Bật riêng quản lý sprint thủ công. Tạo Sprint và Purpose, kiểm tra chúng xuất hiện trong các lựa chọn của project, rồi gán nhiều task chưa có sprint và đọc lại Board và Task Detail. Kiểm tra quyền bằng Member và thử task đã được xếp bởi một phiên khác.
- [ ] Manager tạo project task kèm link. Sau `201`, tải lại Board và Task Detail để kiểm tra title, assignee, deadline, cha, sprint, purpose và link. Thử lại bằng tài khoản Member và với assignee ở project khác để kiểm tra server từ chối.
- [ ] Khi cờ cá nhân tắt, Manager và Member vẫn mở và sửa form. Nút lưu bị khóa, không có POST và không xuất hiện thẻ mới.
- [ ] Sau khi có UI quản lý metadata và tài nguyên, kiểm tra quyền sửa tiêu đề của Manager, quyền thêm/xóa link hoặc tệp của assignee, và dữ liệu sau khi tải lại Task Detail.

Frontend kiểm thử các luồng này với API giả lập. Nghiệm thu tích hợp thực hiện khi backend cung cấp các endpoint tương ứng.

Mã frontend tham chiếu [Task Board API](../../src/frontend/src/services/api/tasks.ts), [Feedback và Inbox](../../src/frontend/src/services/api/inbox.ts), [Task Extraction](../../src/frontend/src/services/api/extraction.ts).
