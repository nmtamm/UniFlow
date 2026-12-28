# Project invitations

All invitation routes require a signed Bearer token for the path user. A different
user gets 403. Only a project manager can send or list pending invitations.

- `POST /api/{user_id}/projects` uses the existing name, server_id, platform and
  members payload. The creator must be the sole manager in the assignments.
  The project, manager membership and all member invitations commit together.
  Success returns 200 with `success` and `message`.
- `POST /api/{user_id}/projects/{project_id}/members` sends a batch of invitations.
  `GET /api/{user_id}/projects/{project_id}/invitations` lists pending invitations
  in the same member shape. See [Project Settings](project-settings-api-contract.md).
- `GET /api/{user_id}/notifications` includes invitations across project scopes,
  including for users with no projects. The notification ID identifies the invitation.
  `kind` and `event` are `project_invitation`, `task_id` is null, `actor_id` is the
  project's manager (only managers invite) and `note` reads `<username> invited you to join <project> as a member.`
  The pop-up takes both names from that sentence and shows any other wording as is,
  so change the two together. `invitation_status` is
  `pending`, `accepted` or `declined`. Reading a notification does not answer it.
- `POST /api/{user_id}/projects/{project_id}/invitations/respond` accepts
  `{"decision":"accept"}` or `{"decision":"decline"}`. It answers the caller's latest
  invitation to that project, so nobody can answer for someone else.
  Success returns 200 with `{"status":"accepted"}` or `{"status":"declined"}`.
  Accept activates the membership and both decisions mark the notification read
  in the same transaction. Repeating the same decision succeeds and changes nothing.
  A contrary decision returns 409. A caller who was never invited gets 404. Invalid decisions return 422.

A pending invitation is stored as a `Project_Member` row with `pending_accept = 1`, which
grants no project access. Declining deletes the row. Removing a member also deletes their
invitation notifications for that project.

Pending invitations reserve both the UniFlow account and the messaging account
within that project. Declining releases both. The manager can then invite again.
Existing members retain their access. The app announces invitations in a pop-up and lists
them in Notifications under the Invitations and All Projects views, never under a single
project.
