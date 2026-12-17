# Automated System Test Requirements Report

## Result summary

| Spec | Scenarios | Passing | Failing |
|---|---:|---:|---:|
| Account Management | 35 | 35 | 0 |
| Manual Task Creation | 17 | 17 | 0 |
| Review and Rework Management | 8 | 8 | 0 |
| Proactive Notification | 11 | 11 | 0 |
| Extract Task | 7 | 7 | 0 |
| **Total** | **78** | **78** | **0** |

All five Cypress specs pass.

## Requirement 1: Automated system/UI testing

**Status: Met by the implemented specs, with one use-case scenario limitation.**

- Cypress is used for browser/system/UI testing.
- The suites run against the live frontend and backend.
- Microsoft SQL Server is used for isolated test setup and cleanup.
- 78 scenarios execute in the five specs.
- Account Management and Extract Task also cover registration/extraction workflows with live API calls.

One use-case rule is not met:

- Manual Task F14 Delete pending-accept task has only 1 scenario, but the requirement asks at least 5 scenarios for each use case.

## Requirement 2: Functional coverage

The use-case model contains 23 features/use cases:

1. Register
2. Log in
3. Forget password
4. Update full name
5. Update password
6. Delete account
7. Add project
8. Summarize chat
9. Extract task
10. Create personal task
11. Assign task
12. Edit personal task details
13. Edit task details
14. Delete pending-accept task
15. Add project's sprints
16. Add project's purpose
17. Divide tasks into sprint
18. Update task status
19. Review task submission
20. Review personal task submission
21. Track progress
22. Generate performance report
23. In-chat command

## Features tested across the five specs

The combined system tests exercise:

- F01 Register
- F02 Log in
- F03 Forget password
- F04 Update full name
- F05 Update password
- F06 Delete account
- F09 Extract task
- F10 Create personal task
- F11 Assign task
- F14 Delete pending-accept task
- F18 Update task status
- F19 Review task submission

**Functional coverage = 12 / 23 x 100 = 52.17%**

**Status: Not met.** The requirement requires at least 80%.

Proactive Notification is a real application feature, but it is not a separate use case in the supplied `use_case.mmd`. If it is added to the total feature inventory, it should be numbered F24 and would raise the tested count to 13, giving 13/24 = 54.17%.

## Scenario mapping

| Spec | Tested model features |
|---|---|
| Account Management | F01-F06 |
| Extract Task | F09 |
| Manual Task Creation | F10, F11, F14 |
| Review/Rework Management | F18, F19 |
| Proactive Notification | Not in use-case model; documented as UC 2.13 feature |

## Conclusion

- **All Cypress specs pass:** yes
- **At least five scenarios for every use case:** no
- **80% functional coverage:** no
- **Overall requirement:** not met

Additional suites are required for Add Project, AI Summary, personal task editing, task editing, sprint/purpose setup, task division, personal review, progress tracking, performance review, and in-chat commands.
