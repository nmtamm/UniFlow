# Authentication API Contract

All endpoints are mounted under `/api`.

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
  "username": "minhtam_lead",
  "password": "example-password",
  "full_name": "Phan Minh Tam"
}
```

Success (`201`) returns the same `{user, token}` structure as login.
The required request field is `username`; the legacy `name` field alone does not
satisfy it and returns `422`, as does a missing or null `username`.
Usernames are trimmed and must be 5–24 characters using only `A–Z`, `a–z`,
`0–9`, `_`, or `-`. Invalid usernames return `400`; blank usernames return
`Username cannot be empty.` An empty full name, a password shorter than fifteen
characters, or an existing username also returns `400`.

Usernames are case-sensitive: `Alice` and `alice` are distinct; an exact duplicate
is rejected. Both the lookup and the database column/unique constraint use
`SQL_Latin1_General_CP1_CS_AS`. Existing databases must run
`src/database/username_case_sensitive.sql`; recreating or deleting data is not required.

Registration permits 10 requests per IP in a sliding 60-second window, including
invalid bodies. The next request returns `429` with `Retry-After` (seconds) and
`Too many registration requests. Please try again later.` Other routes do not
consume this limit. The limiter uses the ASGI client IP, not raw forwarded headers;
configure trusted proxy IP handling at the server if deployed behind a proxy.
State is per application process and resets on restart. This matches the current
single-worker backend; multiple workers/replicas require a shared limiter at the
gateway or a shared store to preserve the same aggregate 10/IP limit.

### Full-name policy (registration and profile updates)

`full_name` is required and must be a string; missing or null values return `422`.
Both operations normalize names to Unicode NFC and trim leading/trailing ASCII
spaces before validation and storage. Names must have 8–50 Unicode code points
after normalization and contain at least one Latin letter. Allowed characters
are Latin letters (including accents), combining accents U+0300–U+036F following
a Latin letter, ASCII spaces, apostrophes (`'` or `’`), and ASCII hyphens (`-`).
Digits, other scripts, emoji, tabs, newlines, control characters and other
punctuation are rejected, including tabs/newlines at either end.
Invalid names return `400`; blank names return `Full name cannot be empty.`
Names need not be unique and are not automatically capitalized.
Both frontend and backend identify Latin letters by the intersection of Unicode
`Letter` and `Script=Latin`, not by matching character names. Backend property
matching uses the `regex` dependency. Modifier letters such as `ʰ` and `ᵃ` therefore
follow the same rule as in the frontend. Both test suites consume
`src/frontend/src/test/fixtures/full-name-cases.json` for regression coverage.

Registration validation appears on the associated field with `aria-invalid`,
`aria-describedby` and `aria-errormessage`. Submit focuses the first invalid field;
backend field errors also move focus to that field. A backend field error persists
when unrelated fields change and clears when the affected field is edited.
Service/network/rate-limit errors stay on the form and are focused as form errors.
Fields are disabled while registration is pending so a response cannot refer to
input that has changed during the request.

### Password policy

Registration, password changes, and resets require at least 15 Unicode code
points after NFC normalization. All password operations normalize NFC without
trimming spaces. Unicode letters, numbers, symbols, emoji, and spaces are allowed;
Unicode categories Cc (controls), Cs (unpaired surrogates), Zl and Zp (line and
paragraph separators) are rejected. Normalized UTF-8 must not exceed 72 bytes.
The frontend validates the same rules before sending requests.

Invalid values return `400` with one of:

- `Password cannot be empty.`
- `Password cannot contain control characters, tabs or line breaks.`
- `Password must not exceed 72 UTF-8 bytes.`
- `Password must be at least 15 characters long.`

Missing/null fields return `422`. Login, current-password verification and
account deletion do not apply the new minimum, so shorter existing credentials
can still be used. New passwords must differ from the current password after
NFC normalization. Confirmation is frontend-only. Optional variety suggestions
do not prevent submission.

Hashing requires bcrypt. If unavailable, password operations return `503`:
`Password service is unavailable. Please try again later.` No SHA-256 fallback
is used. Historical fallback hashes cannot authenticate as bcrypt hashes and
need verified recovery. Existing non-NFC bcrypt credentials may also need
recovery; this change does not rewrite stored credentials.

### Update profile — `PUT /api/users/{user_id}`

Request:

```json
{"full_name": "Phan Minh Tam"}
```

`user_id` is a string path parameter and accepts a numeric ID or a `u_` prefix.
Success (`200`) returns `MemberResponse` directly, not wrapped in `user`. An
empty name or invalid ID returns `400`; a missing user returns `404`.
This route requires a signed Bearer session (`401` if missing, invalid, expired,
or a demo token). The authenticated user must match the target ID (`403` otherwise;
invalid `user_id` formats are parsed before the ownership check and return `400`).

### Reset password — `POST /api/auth/reset-password`

Request:

```json
{"username": "minhtam_lead", "new_password": "new-example-password"}
```

Success (`200`):

```json
{"message": "Password reset successfully! You can now sign in with your new password."}
```

The account must exist (`404`). A password shorter than fifteen characters or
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
This route requires a signed Bearer session matching `user_id` (`401` for
missing/invalid sessions; `403` when targeting another user's account).

### Delete account — `DELETE /api/users/{user_id}`

Request:

```json
{"password": "example-password"}
```

Success (`200`): `{"success": true}`. A missing user or an incorrect password returns
`401`, and an account still associated with any project cannot be deleted (`409`).

### Autocomplete usernames — `POST /api/users/autocomplete?query=minh`

Query parameter: `query` (string, required).
Success (`200`) returns a JSON array of matching `user_name` strings.

## Current authentication limitations

The reset/check-username and delete-account routes still do not declare a
dependency verifying the current user. Reset accepts only username and a new
password, without recovery proof. Validation is not ownership verification.
The delete-account route accepts a path user ID and verifies its password.

Recommended recovery design (not implemented): enroll a verified recovery email
or recovery codes, return a uniform response for existing/unknown accounts, and
issue cryptographically random single-use tokens stored as hashes with short
expiry. Rate-limit requests and attempts. Only reset after token verification;
invalidate outstanding reset tokens and revoke sessions afterward. The current
stateless access tokens need a server-side version/revocation mechanism for
session revocation.
