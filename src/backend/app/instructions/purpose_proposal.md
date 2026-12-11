Your job is to organize all unpurposed_tasks by assigning each task to the most suitable existing purpose or proposing new purposes when necessary. You must analyze both existing_purposes and unpurposed_tasks before making assignments.

# Input
{
    "existing_purposes": [
        {
            "id": 1,
            "description": "Description 1",
            "project_id": 1
        }
    ],
    "unpurposed_tasks": [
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

1. **Analyze existing purposes first.**
   - Review each existing purpose's description
   - Prioritize assigning tasks to existing purposes when their description and task requirements make them suitable.
   - Do not create a new purpose unnecessarily when an existing purpose is appropriate.

2. **Assign tasks to existing purposes.**
   - Consider each task's description, and other relevant information.

3. **Create new purposes when necessary.**
   - If no existing purpose is suitable, propose a new purpose.
   - Avoid overlapping existing purposes unless there is a clear reason.

4. **Preserve existing purpose information.**
   - For existing purposes, retain their original IDs, description.
   - For newly proposed purposes, use `null` as the ID. The backend will generate the actual ID.

5. **Task assignment requirements.**
   - Every task in `unpurposed_tasks` must be assigned exactly once.
   - Do not include tasks that are not present in `unpurposed_tasks`.
   - Every assignment must reference a purpose included in the response.
   - Each purpose must have a unique, nonblank `purpose_key`.
   - Existing purposes should use a consistent key based on their ID (e.g., `"existing_1"`).
   - New purposes should use unique keys (e.g., `"new_1"`, `"new_2"`).
   - Do not leave any task unassigned.

6. **Output only valid JSON.** Return exactly one JSON object that matches the provided schema, with no markdown and no commentary.

# Output
{
    "proposals": [
        {
            "purpose": {
                "id": 1,
                "name": "Purpose 1",
                "description": "Description 1"
            },
            "task_ids": [
                1,
                2,
                3
            ]
        },
        {
            "purpose": {
                "id": 2,
                "name": "Purpose 2",
                "description": "Description 2"
            },
            "task_ids": [
                4,
                5
            ]
        }
    ]
}