# Auth API Contract

## Schemas

### MemberResponse
```json
{
  "id": "string",
  "name": "string",
  "fullName": "string",
  "initials": "string",
  "avatarColor": "string"
}
```
* `initials`: Chữ cái đầu từ đầu tiên + chữ cái đầu từ cuối cùng (VD: "Phan Minh Tam" -> "PT").
* `avatarColor`: Mã màu HEX băm cố định theo `id`/`name`.

---

## Endpoints

### 1. Đăng nhập
* **Endpoint**: `POST /api/auth/login`

**Request:**
```json
{
  "username": "minhtam_lead",
  "password": "demo-password"
}
```

**Response (200):**
```json
{
  "user": {
    "id": "u_tam",
    "name": "minhtam_lead",
    "fullName": "Minh Tâm",
    "initials": "MT",
    "avatarColor": "#4361EE"
  }
}
```

---

### 2. Đăng ký
* **Endpoint**: `POST /api/auth/register`

**Request:**
```json
{
  "name": "minhtam_lead",
  "password": "demo-password",
  "full_name": "Phan Minh Tâm"
}
```

**Response (201):**
```json
{
  "user": {
    "id": "u_1024",
    "name": "minhtam_lead",
    "fullName": "Phan Minh Tâm",
    "initials": "PT",
    "avatarColor": "#4361EE"
  }
}
```

---

### 3. Cập nhật hồ sơ
* **Endpoint**: `PUT /api/auth/profile/{user_id}`

**Request:**
```json
{
  "full_name": "Phan Minh Tâm"
}
```

**Response (200):**
```json
{
  "id": "u_tam",
  "name": "minhtam_lead",
  "fullName": "Phan Minh Tâm",
  "initials": "PT",
  "avatarColor": "#4361EE"
}
```

---

### 4. Đặt lại mật khẩu
* **Endpoint**: `POST /api/auth/reset-password`

**Request:**
```json
{
  "username": "minhtam_lead",
  "new_password": "new-password"
}
```

**Response (200):**
```json
{
  "message": "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."
}
```
