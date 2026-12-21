# Auto Division Task — Các điểm cần nhóm database duyệt

Ngày 16/12/2026 · Sprint và Purpose

**Có đúng hai câu SQL nghiệp vụ thay đổi trong mã Python.** Cả hai nằm trong `OrganizationRepository.add_or_update_proposal`. Không thay đổi schema, khóa ngoại, trigger hay cấu hình autocommit. Không cần chạy migration. Các câu SQL bên dưới dùng để đối chiếu, không phải script triển khai.

| Phạm vi | Trạng thái |
|---|---|
| SQL-01 và SQL-02 | Đã sửa trong mã nguồn, cần nhóm database duyệt |
| 6.3.A | Chưa sửa SELECT. Python đang lọc theo project |
| 6.3.B | Đã sửa cách gọi Python, giữ nguyên SQL xóa |
| 6.3.C | Chờ duyệt transaction và xử lý ghi đồng thời |

## 1. Hai câu UPDATE đã thống nhất về nghiệp vụ, chờ nhóm database duyệt

Xem [SQL-01 tại dòng 205](../src/backend/app/services/organization/repository.py#L205) và [SQL-02 tại dòng 210](../src/backend/app/services/organization/repository.py#L210).

Khi cùng một task có cả hai đề xuất, thay đổi một loại phải giữ nguyên loại kia. Thứ tự tham số vẫn là ID đích, sau đó là task ID.

~~~sql
-- SQL-01 trước khi sửa
UPDATE Temp_Proposal SET sprint_id = ?, purpose_id = NULL WHERE task_id = ?;
-- Đã sửa
UPDATE Temp_Proposal SET sprint_id = ? WHERE task_id = ?;

-- SQL-02 trước khi sửa
UPDATE Temp_Proposal SET purpose_id = ?, sprint_id = NULL WHERE task_id = ?;
-- Đã sửa
UPDATE Temp_Proposal SET purpose_id = ? WHERE task_id = ?;
~~~

Ở Python, tách các task đã có dòng để UPDATE và các task chưa có dòng để INSERT trong cùng một lần gọi. Khi người dùng gỡ lựa chọn, tính chênh lệch giữa hai bản nháp cùng project và cùng loại rồi gọi [delete_proposal](../src/backend/app/services/organization/repository.py#L269) theo từng task. Giữ nguyên đề xuất của loại còn lại.

## 2. Mục 6.3.A — Chỉ đề xuất, chưa sửa truy vấn

[get_proposal_assignments](../src/backend/app/services/organization/repository.py#L220) hiện đọc toàn bộ project. Đề nghị nhóm database xem xét JOIN Temp_Proposal với Task qua task_id và lọc theo Task.project_id. Ví dụ cho Sprint, với tham số là project_id đã kiểm tra quyền.

~~~sql
SELECT tp.task_id, tp.sprint_id, tp.purpose_id
FROM Temp_Proposal AS tp
JOIN [Task] AS t ON t.id = tp.task_id
WHERE t.project_id = ? AND tp.sprint_id IS NOT NULL;
~~~

Với Purpose, dùng điều kiện tp.purpose_id IS NOT NULL. Cần kiểm tra cả nhóm đích thuộc cùng project. Trong khi chờ duyệt, [ProposalPlan.load](../src/backend/app/services/organization/proposals.py#L33) lọc bằng Python trước khi trả dữ liệu, so sánh bản nháp, Apply hoặc dọn dữ liệu. Nếu không đọc được dữ liệu thì dừng thao tác ghi.

## 3. Mục 6.3.B — Đã sửa cách gọi và tái sử dụng SQL hiện có

Trước đây Apply truyền `task_id=None` vào điều kiện `WHERE task_id = ?` nên không khớp dòng nào. [ProposalPlan.assign](../src/backend/app/services/organization/proposals.py#L282) hiện gọi `delete_proposal` với từng ID thật sau khi cập nhật Task thành công. Áp dụng cùng nguyên tắc cho Choose manually. Với task đã được gán từ nơi khác, Apply dọn đề xuất lỗi thời rồi trả 409 để người dùng tải lại.

| Vị trí và thao tác | SQL giữ nguyên, thay đổi ở Python |
|---|---|
| [Lưu bản nháp](../src/backend/app/services/organization/proposals.py#L212) | SELECT kiểm tra và INSERT theo từng task chưa có dòng, kể cả khi danh sách có cả task cũ và mới. Gỡ từng task bị loại khỏi draft cùng project và cùng loại. |
| [Gỡ đề xuất](../src/backend/app/services/organization/repository.py#L269) | Nếu loại kia còn ID thì UPDATE cột cần gỡ thành NULL. Nếu loại kia trống thì DELETE dòng theo task_id. Không xóa cả hai loại cùng lúc. |
| [Ghi Task](../src/backend/app/services/tasks/repository.py#L669) | Dùng lại UPDATE theo ID cho Manual và Apply sau khi xác thực task và nhóm đích. |
| [Dọn nhóm](../src/backend/app/services/organization/proposals.py#L303) | Dùng lại UPDATE is_proposed và DELETE có điều kiện is_proposed = 1 cho [Sprint](../src/backend/app/services/organization/repository.py#L315) và [Purpose](../src/backend/app/services/organization/repository.py#L355). Giữ nhóm đang được task dự án hoặc đề xuất khác tham chiếu. |
| [Đọc task](../src/backend/app/services/tasks/repository.py#L498) và [mở kết nối ghi](../src/backend/app/services/organization/repository.py#L263) | Báo lỗi khi thiếu kết nối thay vì coi dự án trống hoặc báo ghi thành công. Đóng kết nối sau khi thêm hoặc sửa đề xuất. |
| [Generate](../src/backend/app/services/organization/service.py#L204) | Dùng lại các truy vấn đọc task và đề xuất sau khi AI trả kết quả. Bỏ qua task đã được gán hoặc đang chờ duyệt. |

Kiểm tra trước khi sửa trên UniFlowDB cho thấy hai trigger của Sprint và Purpose chỉ gỡ liên kết khi xóa nhóm tạm. Trigger CleanupNulls chỉ xóa dòng sau INSERT hoặc UPDATE trên Temp_Proposal khi cả hai ID nhóm đều NULL. Khóa ngoại CASCADE chỉ xóa theo thao tác xóa Task.

## 4. Mục 6.3.C — Đề nghị duyệt transaction và xử lý ghi đồng thời

- [Kết nối mặc định](../src/backend/app/database/database_connection.py) bật autocommit. Các thao tác ghi hiện mở kết nối riêng. Cần đánh giá dùng chung connection và transaction cho từng lần lưu draft và từng lần Apply, rollback nếu bất kỳ bước nào thất bại.
- [Manual và Apply](../src/backend/app/routers/organize_router.py) cùng gọi [hàm ghi Task theo ID](../src/backend/app/services/tasks/repository.py#L669). Việc xác thực và ghi hiện là các thao tác riêng. Đề nghị kiểm tra project và điều kiện trường tương ứng vẫn NULL ngay khi ghi Apply, trả conflict khi dữ liệu đã thay đổi. Kiểm tra bằng Python trước khi ghi vẫn có khoảng thời gian cho một yêu cầu khác cập nhật.
- Python đã kiểm tra lại kết quả AI và ưu tiên Manual. Cần đánh giá tình huống phát sinh tham chiếu mới giữa lúc đọc và lúc xóa nhóm, cùng rủi ro ghi một phần nếu mất kết nối sau khi cập nhật Task. Chưa có khóa phiên bản cho nhiều manager.
- [Schema Temp_Proposal](../src/database/schema.sql#L383) không khai báo UNIQUE trên task_id. Cần kiểm tra dữ liệu trùng và tình huống hai yêu cầu cùng tạo dòng trước khi dựa vào giả định mỗi task chỉ có một dòng. Chưa đề xuất chạy migration.

## 5. Kiểm thử

Đã kiểm tra luồng Python với [SQLite trong bộ nhớ](../src/backend/tests/test_unit_proposal_workflow.py) và [test API](../src/backend/tests/test_unit_organize_api.py). Các câu CREATE TABLE trong test chỉ tạo dữ liệu giả, không chạy trên SQL Server. Đã đọc thử Sprint và Purpose trên UniFlowDB và kiểm tra cấu trúc phản hồi. Chưa kiểm thử ghi trên SQL Server. Nhóm database nên xác nhận lại các ca sau trên môi trường thử nghiệm.

1. Đổi hoặc gỡ Sprint khi đang có Purpose và ngược lại. Gỡ cả hai thì không còn dòng tạm rỗng.
2. Một lần lưu có cả task mới và task đã tồn tại. Không bỏ sót INSERT.
3. Hai project cùng có đề xuất. Đọc, sửa, Apply và dọn dữ liệu project này không ảnh hưởng project kia.
4. Manual lưu trong khi AI đang chạy hoặc trước Apply. Kết quả Manual được bảo toàn.
5. Apply khi không còn assignment nhưng còn nhóm AI tạm. Chỉ dọn nhóm đủ điều kiện.
6. Mô phỏng lỗi giữa lần lưu hoặc Apply. Kiểm tra rollback toàn bộ thao tác.

## 6. Loại task cá nhân khỏi Auto Division

Backend chỉ xét task chung thuộc project và chưa được gán chính thức theo loại đang xử lý. Quy tắc này áp dụng trước khi gửi Gemini, khi kiểm tra lại kết quả và khi lưu hoặc Apply. GET không ghi dữ liệu. Nếu có đề xuất cũ cho task cá nhân, backend ẩn đề xuất đó và gọi lại [delete_proposal](../src/backend/app/services/organization/repository.py#L269) trong lần Generate, lưu bản nháp hợp lệ hoặc Apply tiếp theo của cùng loại. Không xóa Task và không thay đổi assignment chính thức.

Khi kiểm thử, tạo một task cá nhân có cả hai đề xuất. Sau khi lưu Purpose, kiểm tra sprint_id vẫn còn trên Temp_Proposal. Sau khi Apply Sprint, kiểm tra dòng tạm đã được dọn và cả hai ID chính thức trên Task vẫn giữ nguyên. Ca này đã được mô phỏng trong SQLite.

## 7. Edit và Remove trong Suggest with AI

Đợt bổ sung Edit và Remove giữ nguyên SQL của ứng dụng, schema và trigger. Các thay đổi SQL ở phần đầu tài liệu thuộc đợt sửa assignment trước đó.

### Các lệnh hiện có được gọi khi lưu

| Nghiệp vụ | Hàm repository và SQL | Điều kiện gọi |
|---|---|---|
| Edit Sprint | [update_sprint_record](../src/backend/app/services/organization/repository.py#L332) dùng `UPDATE Sprint SET {set_clause} WHERE id = ? AND is_proposed = 1` | Chỉ cập nhật các trường thay đổi trong name, description, start_date, end_date |
| Edit Purpose | [update_purpose_record](../src/backend/app/services/organization/repository.py#L372) dùng `UPDATE Purpose SET {set_clause} WHERE id = ? AND is_proposed = 1` | Chỉ cập nhật description khi thay đổi |
| Remove Sprint | [delete_sprint](../src/backend/app/services/organization/repository.py#L315) dùng `DELETE FROM Sprint WHERE id = ? AND is_proposed = 1` | ID thuộc removed_sprint_ids và đã qua kiểm tra |
| Remove Purpose | [delete_purpose](../src/backend/app/services/organization/repository.py#L355) dùng `DELETE FROM Purpose WHERE id = ? AND is_proposed = 1` | ID thuộc removed_purpose_ids và đã qua kiểm tra |
| Gỡ riêng một assignment | [delete_proposal](../src/backend/app/services/organization/repository.py#L269) dùng `UPDATE Temp_Proposal` và `DELETE FROM Temp_Proposal` theo task_id và cột còn lại | Dropdown hoặc dọn sau khi gán Task, bỏ qua dòng do trigger Remove xử lý |
| Apply Sprint | [update_sprint_proposed_status](../src/backend/app/services/organization/repository.py#L351) dùng câu UPDATE Sprint trên với `SET is_proposed = ?` | Đặt cờ thành false cho nhóm tạm có assignment hợp lệ |
| Apply Purpose | [update_purpose_proposed_status](../src/backend/app/services/organization/repository.py#L391) dùng câu UPDATE Purpose trên với `SET is_proposed = ?` | Đặt cờ thành false cho nhóm tạm có assignment hợp lệ |

[ProposalPlan](../src/backend/app/services/organization/proposals.py) xác định project và trạng thái tạm từ dữ liệu server. Python tạo tên cột từ danh sách cố định. Việc thiếu một nhóm trong payload không phải yêu cầu xóa. Group chính thức vẫn là đích assignment hợp lệ. Apply dọn nhóm tạm rỗng kể cả khi đã Edit, trừ nhóm có tham chiếu cần bảo vệ.

### Phụ thuộc trigger khi Remove

1. [trg_Sprint_InsteadOfDelete_Proposed](../src/database/trigger.sql#L605) đặt sprint_id thành NULL cho các dòng Temp_Proposal trỏ đến Sprint tạm rồi xóa nhóm. Purpose của cùng task được giữ lại.
2. [trg_Purpose_InsteadOfDelete_Proposed](../src/database/trigger.sql#L626) làm tương tự với purpose_id, giữ lại Sprint.
3. [trg_Temp_Proposal_CleanupNulls](../src/database/trigger.sql#L647) dọn dòng vừa ghi nếu cả hai cột đều NULL. Vì vậy Remove không gọi thêm delete_proposal cho mỗi task thuộc nhóm bị xóa. Nếu có chuyển task sang nhóm khác trong cùng yêu cầu, backend chuyển trước khi xóa.

### Kiểm thử và các điểm cần nhóm database xác nhận

- Đã chạy [test API](../src/backend/tests/test_unit_organize_api.py) và [test workflow](../src/backend/tests/test_unit_proposal_workflow.py) với dữ liệu cô lập. Các trigger SQLite chỉ mô phỏng kết quả nghiệp vụ. Chưa chạy Edit, Remove hoặc Apply trên SQL Server thật.
- Trên SQL Server thử nghiệm, xác nhận ba trigger được bật và chuỗi trigger hoạt động. Xóa nhóm chứa nhiều task, gồm cả task có hai loại đề xuất và task chỉ có một loại. Kiểm tra cả dòng còn lại và dòng phải biến mất bằng truy vấn trực tiếp, vì API lọc bỏ dòng rỗng. Thử cả hai chiều và trường hợp xóa nhóm trống.
- Thử sửa một trường, sửa nhiều trường, xóa mô tả Sprint và Apply. Kiểm tra trường khác giữ nguyên, nhóm bị xóa không xuất hiện lại và Task chính thức không bị xóa.
- Repository chưa trả số dòng bị tác động. API đọc lại để xác minh thay đổi. Đề nghị review cách phát hiện UPDATE hoặc DELETE không tác động dòng nào khi có INSTEAD OF trigger, cùng phạm vi transaction nếu lỗi xảy ra giữa nhiều lần ghi.
- Revision hiện chưa chống ghi đè giữa nhiều phiên. Cần thử hai tab cùng sửa một nhóm và trường hợp nhóm được Apply trong lúc tab khác Remove. Xem xét lọc theo project tại SQL, kiểm tra phiên bản và truy vấn Task tối giản không lấy Resource.
