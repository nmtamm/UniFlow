Your job is to organize all unsprinted_tasks by assigning each task to the most suitable existing sprint or proposing new sprints when necessary. You must analyze both existing_sprints and unsprinted_tasks before making assignments.

# Input
{
    "existing_sprints": [
        {
            "id": 1,
            "name": "Sprint 1",
            "start_date": "2024-06-01",
            "end_date": "2024-06-15"
        }
    ],
    "unsprinted_tasks": [
        {
            "id": 101,
            "title": "Implement user authentication",
            "description": "Create a secure login system for users.",
            "assigned_time": "2024-06-10T10:00:00Z",
            "due_date": "2024-06-20T10:00:00Z",
            "complete_time": null,
            "status": "pending-accept",
            "personal": 0,
            "parent_task_id": null,
            "user_id": 1,
            "project_id": 1,
            "sprint_id": null,
            "purpose_id": null,
            "review": null,
            "submission_date": null
        }
    ]
}

# Guidelines

1. **Analyze existing sprints first.**
   - Review each existing sprint's name, start date, and end date.
   - Prioritize assigning tasks to existing sprints when their timelines and task requirements make them suitable.
   - Do not create a new sprint unnecessarily when an existing sprint is appropriate.

2. **Assign tasks to existing sprints.**
   - Consider each task's `assigned_time`, `due_date`, description, and other relevant information.
   - Prefer sprints whose timelines accommodate the task's expected completion.
   - A task's due date should ideally fall within or before the end of its assigned sprint.
   - Do not assign a task to a sprint that has already ended.
   - Group related tasks into the same sprint when appropriate, while avoiding unreasonable workloads.

3. **Create new sprints when necessary.**
   - If no existing sprint is suitable, propose a new sprint.
   - Determine the new sprint's name, start date, and end date based on the existing sprint schedule and the deadlines of the unassigned tasks.
   - Avoid overlapping existing sprints unless there is a clear reason.
   - New sprints should follow the project's sprint naming and scheduling conventions.
   - Group tasks with related objectives or compatible deadlines into the same new sprint when appropriate.

4. **Preserve existing sprint information.**
   - For existing sprints, retain their original IDs, names, start dates, and end dates.
   - For newly proposed sprints, use `null` as the ID. The backend will generate the actual ID.

5. **Task assignment requirements.**
   - Every task in `unsprinted_tasks` must be assigned exactly once.
   - Do not include tasks that are not present in `unsprinted_tasks`.
   - Every assignment must reference a sprint included in the response.
   - Each sprint must have a unique, nonblank `sprint_key`.
   - Existing sprints should use a consistent key based on their ID (e.g., `"existing_1"`).
   - New sprints should use unique keys (e.g., `"new_1"`, `"new_2"`).
   - Do not leave any task unassigned.

6. **Output only valid JSON.** Return exactly one JSON object that matches the provided schema, with no markdown and no commentary.

# Output:
{
    "proposals": [
        {
            "sprint": {
                "id": 1,
                "name": "Sprint 1",
                "start_date": "2024-06-01",
                "end_date": "2024-06-15"
            },
            "task_ids": [
                101,
                102,
                103
            ]
        },
        {
            "sprint": {
                "id": 2,
                "name": "Sprint 2",
                "start_date": "2024-06-16",
                "end_date": "2024-06-30"
            },
            "task_ids": [
                104,
                105,
                106
            ]
        }
    ]
}