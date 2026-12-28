# Database Set Up Guidelines:
## Drop existed database (if any)
If you run with SSMS in Windows, get to the database name (e.g., UniFlowDB), right click and select **Delete**, choose **Close existing connections** then click **OK** to finish
![alt text](img/drop_database.png)

## Create new database 
Run [schema.sql](schema.sql).

For an existing database, run [username_case_sensitive.sql](username_case_sensitive.sql)
once to update username collation and its unique constraint. It preserves the
stored names and makes `Alice` and `alice` distinct. The migration is transactional
and can be run again; it does nothing when the collation is already correct.

Before applying the auth migration, follow the dependency checks, rollout and
rollback notes in [Auth database handoff](../../prepared_docs/api-contract/auth-database-handoff.md).
This existing-database migration does not require dropping/recreating the database.

## Create or update triggers
Run [trigger.sql](trigger.sql).
Run this script again after trigger changes so existing database triggers and the notification event constraint are updated. The script normalizes the legacy `rework_requested` event to `rework-requested`.

## Set up Service Broker before starting the backend
On a newly created database, run [service_broker.sql](service_broker.sql) after the schema and trigger scripts. It creates the queues, services, and triggers used by the notifications, project scheduler, summary status, extraction status, and performance review scheduler workers. The script creates these queues and services unconditionally, so run it once per fresh database.

## Project invitations

On an existing database, run the block between the project invitations migration
markers in [schema.sql](schema.sql) against the application database, then rerun
[trigger.sql](trigger.sql) for account cleanup. Existing memberships stay active.
The notification trigger in the existing Service Broker setup also handles invitations.

## Project-owned Gemini keys (BYO-LLM)

Use the [BYO-LLM SQL Server handoff](../../prepared_docs/api-contract/project-byo-llm-database.md)
for the schema, upgrade, trigger patch and SQL Server acceptance checks. Keep
`PROJECT_BYO_LLM_ENABLED=false` until the database changes are deployed and verified.

## Seed user data 
Run [mock_data.sql](/src/backend/app/database/mock_data.sql). **DO NOT RUN EVERYTHING IN THIS SCRIPT**

![alt text](img/seed_user_data.png)

## Add new project
Get to `http://localhost:5173`, log in to any account, click **Add Project** and add your Telegram/Discord

## Seed purpose and sprint data
Run [mock_data.sql](/src/backend/app/database/mock_data.sql). **RUN THE LAST TWO BLOCK IN THIS SCRIPT** 

![alt text](img/seed_purpose_sprint.png)
