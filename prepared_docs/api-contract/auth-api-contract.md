# Authentication API Contract

All endpoints are mounted under `/api/auth`.

## MemberResponse

```json
{
  "id": 1024,
  "name": "minhtam_lead",
  "fullName": "Phan Minh Tam",
  "initials": "PT",
  "avatarColor": "#4361EE"
}
```

`id` is the integer database ID. Login and registration return this object in
the `user` field along with a signed `token`. The schema permits a `null` token,
but the service returns one on successful login or registration.

## Endpoints

### Login — `POST /api/auth/login`

Request:

```json
{"username": "minhtam_lead", "password": "example-password"}
```

Success (`200`):

```json
{
  "user": {
    "id": 1024,
    "name": "minhtam_lead",
    "fullName": "Phan Minh Tam",
    "initials": "PT",
    "avatarColor": "#4361EE"
  },
  "token": "<access-token>"
}
```

Invalid username or password returns `401`.

### Register — `POST /api/auth/register`

Request:

```json
{
  "name": "minhtam_lead",
  "password": "example-password",
  "full_name": "Phan Minh Tam"
}
```

Success (`201`) returns the same `{user, token}` structure as login. An empty
username or full name, a password shorter than eight characters, or an existing
username returns `400`.

### Update profile — `PUT /api/auth/profile/{user_id}`

Request:

```json
{"full_name": "Phan Minh Tam"}
```

`user_id` is a string path parameter and accepts a numeric ID or a `u_` prefix.
Success (`200`) returns `MemberResponse` directly, not wrapped in `user`. An
empty name or invalid ID returns `400`; a missing user returns `404`.

### Reset password — `POST /api/auth/reset-password`

Request:

```json
{"username": "minhtam_lead", "new_password": "new-example-password"}
```

Success (`200`):

```json
{"message": "Password reset successfully! You can now sign in with your new password."}
```

The account must exist (`404`). A password shorter than eight characters or
identical to the current password returns `400`.

### Check username — `GET /api/auth/check-username?username=minhtam_lead`

Success returns the JSON boolean `true`. An empty username returns `400`; an
unknown username returns `404`. The endpoint does not return an
`{"exists": ...}` object.

### Change password — `POST /api/auth/change-password`

Request:

```json
{
  "user_id": 1024,
  "current_password": "old-example-password",
  "new_password": "new-example-password"
}
```

`user_id` may be an integer or a string ID understood by the service. Success
(`200`): `{"success": true}`. A missing user returns `404`; an incorrect
current password returns `401`; an invalid or unchanged new password returns
`400`.

### Delete account — `DELETE /api/auth/users/{user_id}`

Request:

```json
{"password": "example-password"}
```

Success (`200`): `{"success": true}`. A missing user returns `404`, an incorrect
password returns `401`, and an account with assigned tasks cannot be deleted
(`409`).

## Current authentication limitations

Login and registration issue a token, but the profile, reset/check username,
change-password, and delete-account routes do not declare a dependency that
verifies the current user. `change-password` accepts `user_id` in the body and
`delete-account` accepts it in the path. Client-supplied IDs alone do not prove
that the caller owns the account.
