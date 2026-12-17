# Cypress System Test Report: Manual Task Creation

## Scope

This suite begins automated system/UI coverage with the use case **Manual Task Creation (Official and Personal)**.

The scenarios exercise the browser UI against the running frontend and backend.

## Feature inventory

| ID | Application feature/use case | Automated manual-task coverage |
|---|---|---|
| F01 | Register | Existing setup only |
| F02 | Log in | Cypress setup |
| F03 | Forget password | No |
| F04 | Update full name | No |
| F05 | Update password | No |
| F06 | Delete account | No |
| F07 | Add project | No |
| F08 | Summarize chat | No |
| F09 | Extract task | No |
| F10 | Create personal task | Yes |
| F11 | Assign official task | Yes |
| F12 | Edit personal task details | No |
| F13 | Edit task details | No |
| F14 | Delete pending-accept task | Yes |
| F15 | Add project sprints | No |
| F16 | Add project purpose | No |
| F17 | Divide tasks into sprint | No |
| F18 | Update task status | No |
| F19 | Review task submission | No |
| F20 | Review personal task submission | No |
| F21 | Track progress | No |
| F22 | Generate performance report | No |
| F23 | In-chat command | No |

For this use-case slice, there are 6 manual-task creation features: create official task, create personal task, select assignee, enforce member role lock, validate required fields, and attach/cancel a resource draft. The suite tests all 6 features.

## Manual-task feature coverage

### Features tested

| Feature | Use case(s) exercised | Automated scenarios |
|---|---|---|
| Create official task | F11 Assign task | Create official task; manual team assignment |
| Create personal task | F10 Create personal task | Manager personal task; member personal task; personal empty-title test |
| Select/change assignee for official task | F11 Assign task | Official task creation; manual team assignment |
| Manager/member task-type role lock | F10, F11 | Member personal-only form; manager personal-task toggle |
| Required title validation | F10, F11 | Official and personal empty-title scenarios |
| Attach a relevant link | F11 Assign task | Resource-link cancellation; Google Drive attachment |
| Upload a device file | F11 Assign task | File selected for Task A |
| Reject allocation and answer it | F11 Assign task | Manual and extracted task allocation rejection; manager approve/reject feedback |
| Override allocation feedback | F11 Assign task | Manual and extracted task allocation override/resend workflow |
| Delete pending-accept task | F14 Delete pending-accept task | Manager deletes a pending-accept task |
| Personal-task isolation | F10 Create personal task | Member/manager isolation checks and project API visibility |

**Manual-task feature coverage = (11 tested features / 11 identified manual-task features) x 100 = 100%**

This feature count covers the implemented behaviors exercised inside the Manual Task use case. It does not include unrelated application features.

### Application-wide coverage

The suite also exercises F02 Log in during setup and login workflow.

**Application functional coverage = (4 distinct use cases tested / 23 use cases in the application inventory) x 100 = 17.39%**

The four distinct tested use cases are F02 Log in, F10 Create personal task, F11 Assign task, and F14 Delete pending-accept task.

Full application coverage will require the remaining Cypress suites. The requested 80% threshold is not reported as met until additional use cases are automated.

## System scenarios

| Scenario | Feature(s) exercised | Expected result |
|---|---|---|
| Create official task | F11, assignee selection, required fields | Manager can create an official task for a member |
| Create manager personal task | F10, assignee lock | Personal task is assigned to the manager and appears on the board |
| Member opens personal form | F10, role-based lock | Personal checkbox is checked/disabled and assignee is read-only |
| Missing title validation | F11, required-field validation | Create button remains disabled |
| Resource link and cancel | Resource attachment/cancel draft | Valid URL is staged; cancel leaves no task on the board |
| Manual team assignment | F11, assignee selection | Manager creates and assigns an official task manually |
| Manual allocation rejection + manager approval | Allocation feedback, reject feedback | Member rejects allocation; manager rejects feedback and keeps original allocation |
| Extracted allocation rejection + manager approval | Extracted allocation feedback, reject feedback | Member rejects extracted allocation; manager rejects feedback |
| Manual allocation rejection + manager override | Resend update workflow | Member rejects allocation; manager opens and cancels update-resend override |
| Extracted allocation rejection + manager override | Resend update workflow | Member rejects extracted allocation; manager opens override workflow |
| Delete pending task | Pending-accept deletion | Manager deletes the task and it disappears from the board |
| Google Drive link | Resource attachment | Embedded Google Drive URL is staged and task is created |
| Device file upload | File resource attachment | File is selected through the device file input and task is created |
| Member personal task | Personal creation and isolation | Member can create a private task hidden from manager/project views |
| Manager personal task | Personal creation and isolation | Manager can create a private task hidden from member/project views |
| Personal task API isolation | Project task API visibility | Owner sees personal task; non-owner project task response excludes it |
| Personal task empty title | Required-field validation | Create button remains disabled |

## Latest execution result

- **Date:** 2026-12-17
- **Result:** 17 passing, 0 failing
- **SQL setup:** Microsoft SQL Server through the backend container
- **Runtime:** Cypress 15.21.2 / Electron

## Run prerequisites

1. Start Docker SQL and backend.
2. Start the frontend with `npm run dev` in `src/frontend`.
3. The SQL setup task uses the `backendcontainer` Docker container and reads the configured `SERVER`, `DATABASE`, `UID`, and `PWD` environment values from it.
4. Install Cypress dependencies:
   ```bash
   cd e2e
   npm install
   npx cypress install
   npm run cypress:manual-task
   ```
