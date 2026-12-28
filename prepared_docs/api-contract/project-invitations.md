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
  inviter and `note` reads `<username> invited you to join <project> as a member.`
  The pop-up takes both names from that sentence and shows any other wording as is,
  so change the two together. `invitation_status` is
  `pending`, `accepted` or `declined`. Reading a notification does not answer it.
- `POST /api/{user_id}/projects/{project_id}/invitations/respond` accepts
  `{"decision":"accept"}` or `{"decision":"decline"}`. Only the recipient can answer.
  Success returns 200 with `{"status":"accepted"}` or `{"status":"declined"}`.
  Accept creates the member row and both decisions mark the notification read
  in the same transaction. Repeating the same decision succeeds without a new
  membership. A contrary decision returns 409. An unknown or foreign invitation
  returns 404. Invalid decisions return 422.

Pending invitations reserve both the UniFlow account and the messaging account
within that project. Declining releases both. The manager can then invite again.
Existing members retain their access. The app announces invitations in a pop-up and lists
them in Notifications under the Invitations and All Projects views, never under a single
project.
