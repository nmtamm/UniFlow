# UniFlow Automated System Test Report

- Generated: 2026-12-22T16:44:27+07:00
- Platform: Darwin
- Status: FAILED

| Spec | Tests | Passed | Failed | Pending | Skipped | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| tests/account-management.cy.js | 42 | 42 | 0 | 0 | 0 | PASS |
| tests/add-project.cy.js | 8 | 8 | 0 | 0 | 0 | PASS |
| tests/ai-summary.cy.js | 13 | 11 | 2 | 0 | 0 | FAIL |
| tests/extract-task.cy.js | 18 | 16 | 2 | 0 | 0 | FAIL |
| tests/inchat-commands.cy.js | 6 | 6 | 0 | 0 | 0 | PASS |
| tests/manual-task-creation.cy.js | 28 | 24 | 4 | 0 | 0 | FAIL |
| tests/performance-review.cy.js | 7 | 7 | 0 | 0 | 0 | PASS |
| tests/proactive-notification.cy.js | 19 | 14 | 5 | 0 | 0 | FAIL |
| tests/review-rework-management.cy.js | 16 | 10 | 6 | 0 | 0 | FAIL |
| tests/task-board.cy.js | 29 | 25 | 4 | 0 | 0 | FAIL |

## System test coverage

| Target | Statements | Functions | Branches |
| --- | ---: | ---: | ---: |
| Frontend | 58.81% (4998/8498) | 54.99% (1378/2506) | 51.47% (3440/6683) |
| Backend | 64.58% (4952/7668) | 69.05% (444/643) | 39.10% (811/2074) |

- **Frontend scope:** Instrumented frontend modules loaded during this run; unloaded modules are excluded.
  - Json Report: `/Users/nguyenthidieu/Documents/GitHub/CS300_Project/reports/system-tests/frontend-coverage/coverage-summary.json`
  - Html Report: `/Users/nguyenthidieu/Documents/GitHub/CS300_Project/reports/system-tests/frontend-coverage/index.html`

- **Backend scope:** Backend app since the instrumented process started; functions with executable statements are counted.
  - Json Report: `/Users/nguyenthidieu/Documents/GitHub/CS300_Project/reports/system-tests/backend-coverage.json`

## Failures and runner errors

- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-05: preserves Latest badge on the latest checkpoint when filtering by search query (Turn 1 Bug Probe)

```
AssertionError: Timed out retrying after 15000ms: Expected to find element: `.checkpoint-latest-tag`, but never found it. Queried from:

              > cy.get(.checkpoint-card-item).first()
    at Context.eval (webpack://e2e/./tests/ai-summary.cy.js:224:75)
```
- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-07: enforces LLM cooldown restriction on live summarize endpoint

```
CypressError: `cy.request()` failed on:

http://127.0.0.1:57890/api/259/projects/35/summarize

The response we received from your web server was:

  > 401: Unauthorized

This was considered a failure because the status code was not `2xx` or `3xx`.

If you do not want status codes to cause failures pass the option: `failOnStatusCode: false`

-----------------------------------------------------------

The request we sent was:

Method: POST
URL: http://127.0.0.1:57890/api/259/projects/35/summarize
Headers: {
  "Connection": "keep-alive",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Cypress/15.21.2 Chrome/138.0.7204.251 Electron/37.6.0 Safari/537.36",
  "accept": "*/*",
  "accept-encoding": "gzip, deflate",
  "content-length": 0
}

-----------------------------------------------------------

The response we got was:

Status: 401 - Unauthorized
Headers: {
  "date": "Tue, 22 Dec 2026 09:18:23 GMT",
  "server": "uvicorn",
  "content-length": "37",
  "content-type": "application/json",
  "vary": "Origin"
}
Body: {
  "detail": "Authentication required."
}


https://on.cypress.io/request
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134848:72)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise._settlePromiseFromHandler (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1492:31)
    at Promise._settlePromise (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1549:18)
    at Promise._settlePromise0 (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1594:10)
    at Promise._settlePromises (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1674:18)
    at _drainQueueStep (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2380:12)
    at _drainQueue (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2373:9)
    at Async._drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2389:5)
    at Async.drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2259:14)
```
- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-08: blocks duplicate run when project summarization_status is already processing

```
CypressError: `cy.request()` failed on:

http://127.0.0.1:57890/api/259/projects/35/summarize

The response we received from your web server was:

  > 401: Unauthorized

This was considered a failure because the status code was not `2xx` or `3xx`.

If you do not want status codes to cause failures pass the option: `failOnStatusCode: false`

-----------------------------------------------------------

The request we sent was:

Method: POST
URL: http://127.0.0.1:57890/api/259/projects/35/summarize
Headers: {
  "Connection": "keep-alive",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Cypress/15.21.2 Chrome/138.0.7204.251 Electron/37.6.0 Safari/537.36",
  "accept": "*/*",
  "accept-encoding": "gzip, deflate",
  "content-length": 0
}

-----------------------------------------------------------

The response we got was:

Status: 401 - Unauthorized
Headers: {
  "date": "Tue, 22 Dec 2026 09:18:25 GMT",
  "server": "uvicorn",
  "content-length": "37",
  "content-type": "application/json",
  "vary": "Origin"
}
Body: {
  "detail": "Authentication required."
}


https://on.cypress.io/request
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134848:72)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise._settlePromiseFromHandler (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1492:31)
    at Promise._settlePromise (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1549:18)
    at Promise._settlePromise0 (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1594:10)
    at Promise._settlePromises (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1674:18)
    at _drainQueueStep (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2380:12)
    at _drainQueue (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2373:9)
    at Async._drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2389:5)
    at Async.drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2259:14)
```
- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-09: displays persistent FailureCallout when summarization API fails (Turn 1 Bug Probe)

```
AssertionError: Timed out retrying after 15000ms: Expected to find element: `.summary-quota[role="status"]`, but never found it.
    at Context.eval (webpack://e2e/./tests/ai-summary.cy.js:295:44)
```
- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-11: allows Member role access to AI Summary and returns 404 for unknown project

```
AssertionError: Timed out retrying after 15000ms: expected 401 to equal 404
    at Context.eval (webpack://e2e/./tests/ai-summary.cy.js:328:7)
```
- tests/ai-summary.cy.js: System Test (Cypress): AI Summary (UC 2.5) > TC-AS-13: executes live summarization pipeline for a Telegram project (Turn 1 Bug Probe)

```
AssertionError: expected 401 to equal 200
    at Context.eval (webpack://e2e/./tests/ai-summary.cy.js:381:28)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/extract-task.cy.js: System Test: Task Extraction (UC 2.8) > TC-ET-03: member requests a change and manager edits and resends the promoted task

```
AssertionError: expected 500 to equal 200
    at Context.eval (webpack://e2e/./tests/extract-task.cy.js:265:39)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/extract-task.cy.js: System Test: Task Extraction (UC 2.8) > TC-ET-13: member token cannot promote a candidate

```
AssertionError: Timed out retrying after 15000ms: expected 500 to be one of [ 401, 403 ]
    at Context.eval (webpack://e2e/./tests/extract-task.cy.js:404:23)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/extract-task.cy.js: System Test: Task Extraction (UC 2.8) > TC-ET-14: back-to-back extraction requests are blocked during cooldown

```
AssertionError: expected false to equal true
    at Context.eval (webpack://e2e/./tests/extract-task.cy.js:417:14)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/manual-task-creation.cy.js: Manual task creation (Official and Personal) > F14: member cannot delete a pending project task through the API

```
AssertionError: Timed out retrying after 15000ms: expected 500 to equal 403
    at Context.eval (webpack://e2e/./tests/manual-task-creation.cy.js:461:25)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/manual-task-creation.cy.js: Manual task creation (Official and Personal) > F14: manager cannot delete a task outside pending-accept status

```
AssertionError: Timed out retrying after 15000ms: expected 500 to equal 409
    at Context.eval (webpack://e2e/./tests/manual-task-creation.cy.js:494:25)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/manual-task-creation.cy.js: Manual task creation (Official and Personal) > F14: deleting an unknown task returns not found

```
AssertionError: Timed out retrying after 15000ms: expected 500 to equal 404
    at Context.eval (webpack://e2e/./tests/manual-task-creation.cy.js:507:23)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/manual-task-creation.cy.js: Manual task creation (Official and Personal) > NFR Performance: task list API stays below 500 ms

```
AssertionError: expected 670 to be below 500
    at Context.eval (webpack://e2e/./tests/manual-task-creation.cy.js:605:40)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/proactive-notification.cy.js: System Test: Proactive Notification (UC 2.19) > TC-PN-05: member cannot change manager settings

```
AssertionError: Timed out retrying after 15000ms: expected 500 to equal 403
    at Context.eval (webpack://e2e/./tests/proactive-notification.cy.js:166:21)
```
- tests/proactive-notification.cy.js: System Test: Proactive Notification (UC 2.19) > TC-PN-06: member cannot impersonate the manager to change cadence

```
AssertionError: Timed out retrying after 15000ms: expected 200 to be one of [ 401, 403 ]
    at Context.eval (webpack://e2e/./tests/proactive-notification.cy.js:172:21)
```
- tests/proactive-notification.cy.js: System Test: Proactive Notification (UC 2.19) > TC-PN-10: member is reminded about rework not yet in review or done

```
AssertionError: expected [] to include 'Rework task'
    at Context.eval (webpack://e2e/./tests/proactive-notification.cy.js:216:62)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/proactive-notification.cy.js: System Test: Proactive Notification (UC 2.19) > TC-PN-13: another user cannot read a member’s reminders by changing the path

```
AssertionError: Timed out retrying after 15000ms: expected 200 to be one of [ 401, 403 ]
    at Context.eval (webpack://e2e/./tests/proactive-notification.cy.js:240:52)
```
- tests/proactive-notification.cy.js: System Test: Proactive Notification (UC 2.19) > TC-PN-18: reminder action remains visible and keyboard operable on mobile viewport

```
CypressError: Timed out retrying after 15000ms: `cy.wait()` timed out waiting `15000ms` for the 1st request to the route: `mobileRead`. No request ever occurred.

https://on.cypress.io/wait
    at cypressErr (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:75946:18)
    at Object.errByPath (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:76006:10)
    at checkForXhr (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:137348:84)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:137373:28)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at whenStable (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:152459:70)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:152359:14)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise._settlePromiseFromHandler (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1492:31)
    at Promise._settlePromise (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1549:18)
    at Promise._settlePromise0 (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1594:10)
    at Promise._settlePromises (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1674:18)
    at Promise._fulfill (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1618:18)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:5423:46)
```
- tests/review-rework-management.cy.js: Review and Rework management > rejected deliverable in review triggers rework

```
AssertionError: Timed out retrying after 15000ms: Expected to find content: 'Rework' within the element: <div.modal-card> and with the selector: 'button' but never did.
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:126:9)
    at withinFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134398:8)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134479:16)
    at __WEBPACK_DEFAULT_EXPORT__ (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:132315:10)
    at Context.within (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134465:67)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/review-rework-management.cy.js: Review and Rework management > manager accepts task submission and marks it done

```
AssertionError: Timed out retrying after 15000ms: Expected to find content: 'Submit review' within the element: <div.modal-card> and with the selector: 'button' but never did.
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:155:45)
    at withinFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134398:8)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134479:16)
    at __WEBPACK_DEFAULT_EXPORT__ (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:132315:10)
    at Context.within (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134465:67)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/review-rework-management.cy.js: Review and Rework management > completion propagates from child task through all parent tasks

```
AssertionError: Timed out retrying after 15000ms: Expected to find content: 'Submit review' within the element: <div.modal-card> and with the selector: 'button' but never did.
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:179:45)
    at withinFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134398:8)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134479:16)
    at __WEBPACK_DEFAULT_EXPORT__ (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:132315:10)
    at Context.within (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134465:67)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/review-rework-management.cy.js: Review and Rework management > rework review text is required

```
AssertionError: Timed out retrying after 15000ms: Expected to find content: 'Rework' within the element: <div.modal-card> and with the selector: 'button' but never did.
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:195:9)
    at withinFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134398:8)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134479:16)
    at __WEBPACK_DEFAULT_EXPORT__ (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:132315:10)
    at Context.within (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134465:67)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/review-rework-management.cy.js: Review and Rework management > acceptance review text is required

```
AssertionError: Timed out retrying after 15000ms: Expected to find content: 'Submit review' within the element: <div.modal-card> and with the selector: 'button' but never did.
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:209:45)
    at withinFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134398:8)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134479:16)
    at __WEBPACK_DEFAULT_EXPORT__ (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:132315:10)
    at Context.within (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:134465:67)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/review-rework-management.cy.js: Review and Rework management > NFR Performance: review status API stays below 500 ms

```
AssertionError: expected 1787 to be below 500
    at Context.eval (webpack://e2e/./tests/review-rework-management.cy.js:428:42)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
```
- tests/task-board.cy.js: System Test (Cypress): Task Board Features > Edit Task Details and Delete Task > TC-ET-01: Manager updates assigned task sprint, purpose, and resource link

```
AssertionError: expected [ 'to-do', null, null ] to deeply equal [ 'to-do', 60, 55 ]
    at applyChainer (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:120890:26)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:120943:16)
    at arrayReduce (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:18685:21)
    at lodash.reduce (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:27776:14)
    at applyChainers (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:120921:68)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.shouldFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:120947:66)
    at Context.should (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:120964:23)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
    at <unknown> (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:152739:15)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise._settlePromiseFromHandler (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1492:31)
    at Promise._settlePromise (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1549:18)
    at Promise._settlePromiseCtx (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1586:10)
    at _drainQueueStep (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2384:12)
    at _drainQueue (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2373:9)
    at Async._drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2389:5)
    at Async.drainQueues (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:2259:14)
```
- tests/task-board.cy.js: System Test (Cypress): Task Board Features > Edit Task Details and Delete Task > TC-ET-07: Member PATCH metadata on assigned project task returns 403 (Turn 1 Bug Probe)

```
AssertionError: Timed out retrying after 15000ms: expected 500 to equal 403
    at Context.eval (webpack://e2e/./tests/task-board.cy.js:447:17)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/task-board.cy.js: System Test (Cypress): Task Board Features > Edit Task Details and Delete Task > TC-ET-08: Manager DELETE on-going project task returns 409/403 instead of 500 (Turn 1 Bug Probe)

```
AssertionError: Timed out retrying after 15000ms: expected 500 to be one of [ 403, 409 ]
    at Context.eval (webpack://e2e/./tests/task-board.cy.js:468:15)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/task-board.cy.js: System Test (Cypress): Task Board Features > Auto Division > TC-AD-01: First-time Sprint Auto Division generates and applies new sprints via live Gemini

```
AssertionError: Timed out retrying after 15000ms: expected 422 to equal 200
    at Context.eval (webpack://e2e/./tests/task-board.cy.js:653:82)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
- tests/task-board.cy.js: System Test (Cypress): Task Board Features > Progress Tracking & Task Status Update > TC-PT-08: Manager triggers rework on In Review task; unauthenticated /accept returns 401 (Turn 1 Bug Probe)

```
AssertionError: Timed out retrying after 15000ms: expected 200 to equal 401
    at Context.eval (webpack://e2e/./tests/task-board.cy.js:1007:13)
    at getRet (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121395:20)
    at tryCatcher (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:1780:23)
    at Promise.attempt.Promise.try (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:4288:29)
    at Context.thenFn (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121406:66)
    at Context.then (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:121657:21)
    at wrapped (http://127.0.0.1:57913/__cypress/runner/cypress_runner.js:146598:19)
```
