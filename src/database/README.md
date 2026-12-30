# Database Set Up Guidelines:
## Drop existed database (if any)
If you run with SSMS in Windows, get to the database name (e.g., UniFlowDB), right click and select **Delete**, choose **Close existing connections** then click **OK** to finish

## Create new database 
1. Run [schema.sql](schema.sql).
2. For an existing database, run [username_case_sensitive.sql](username_case_sensitive.sql) once to update username collation and its unique constraint. It preserves the stored names and makes `Alice` and `alice` distinct. The migration is transactional and can be run again; it does nothing when the collation is already correct.
3. Before applying the auth migration, follow the dependency checks, rollout and rollback notes in [Auth database handoff](../../prepared_docs/api-contract/auth-database-handoff.md). This existing-database migration does not require dropping/recreating the database.

## Create or update triggers
1. Run [trigger.sql](trigger.sql).

## Set up Service Broker before starting the backend
1. On a newly created database, run [service_broker.sql](service_broker.sql) after the schema and trigger scripts.