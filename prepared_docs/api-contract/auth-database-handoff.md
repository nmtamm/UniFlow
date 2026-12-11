# Đăng ký — handoff cho database team

**Trạng thái:** chưa chạy migration trên database thực tế. Số dòng dưới đây theo source hiện tại.

## Thay đổi cần review

| File / dòng | Thay đổi và lý do |
| --- | --- |
| [schema.sql:21](../../src/database/schema.sql#L21) | `User.user_name` dùng `SQL_Latin1_General_CP1_CS_AS`, giữ `NOT NULL UNIQUE`: cho phép `Alice` và `alice` là hai tài khoản riêng. |
| [username_case_sensitive.sql:25](../../src/database/username_case_sensitive.sql#L25), [dòng 42](../../src/database/username_case_sensitive.sql#L42) | Tìm và gỡ unique constraint một cột trên `user_name` để có thể đổi collation. |
| [username_case_sensitive.sql:49](../../src/database/username_case_sensitive.sql#L49), [dòng 52](../../src/database/username_case_sensitive.sql#L52) | Đổi collation và tạo lại unique constraint trong transaction, chặn trùng username kể cả request đồng thời. |
| [auth/repository.py:116](../../src/backend/app/services/auth/repository.py#L116), [dòng 166](../../src/backend/app/services/auth/repository.py#L166) | Kiểm tra trùng và tìm tài khoản dùng collation CS tường minh, khớp quy tắc database. |

Kích thước cột giữ nguyên: `user_name NVARCHAR(100)`, `fullname NVARCHAR(100)`,
`password NVARCHAR(255)`. Không đổi tên cột hoặc cập nhật dữ liệu cũ.
Giới hạn độ dài, ký tự và NFC được kiểm tra ở ứng dụng; không có CHECK constraint mới.

## Database team cần check

1. **Trước khi chạy:** xác nhận database đích tại [migration:7](../../src/database/username_case_sensitive.sql#L7);
   backup và lưu collation/constraint cũ. Kiểm tra dependency của `user_name` (index, statistics,
   FK, schema-bound object). Script chỉ tự gỡ unique constraint một cột; dependency khác cần xử lý riêng.
2. **Chạy trên staging trước:** database mới dùng `schema.sql`; database đã có dùng migration,
   không drop database. Đo thời gian khóa khi ALTER và tạo lại constraint; tạm dừng ghi username khi áp dụng.
3. **Sau khi chạy:** xác nhận collation CS_AS, `NOT NULL`, unique constraint trên riêng `user_name`,
   dữ liệu/row count không đổi. Thử `Alice` và `alice` cùng tồn tại, đúng `Alice` không được trùng;
   hai request đồng thời cùng username chỉ tạo một tài khoản. Chạy lại migration không làm đổi dữ liệu.
4. **Trường hợp schema lệch:** [migration:15](../../src/database/username_case_sensitive.sql#L15)
   bỏ qua DDL nếu collation đã đúng; vẫn phải kiểm tra unique constraint có tồn tại.
5. **Rollback:** khi lỗi kiểm tra transaction còn mở và rollback. Sau COMMIT, kiểm tra các username
   chỉ khác hoa/thường trước khi quay về collation cũ; không tự xóa/gộp tài khoản để tạo lại uniqueness.

## Điểm phải phối hợp với backend trước triển khai

- [projects/repository.py:243](../../src/backend/app/services/projects/repository.py#L243) và
  [dòng 307](../../src/backend/app/services/projects/repository.py#L307) vẫn lookup bằng **CI_AS**.
  Khi có `Alice` và `alice`, thêm thành viên project có thể lấy nhầm user ID.
  Backend team cần sửa bước chọn tài khoản thành exact CS hoặc user ID; database team kiểm tra tích hợp.
  **Hai chỗ này chưa được sửa trong đợt thay đổi này.**
- [auth/repository.py:156](../../src/backend/app/services/auth/repository.py#L156): autocomplete dùng
  `LIKE` kế thừa collation cột, nên sau migration sẽ phân biệt hoa/thường. Xác nhận hành vi mong muốn với backend.
