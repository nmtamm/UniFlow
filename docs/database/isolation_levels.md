# Database Design Recommendations: Transaction Isolation Levels

## 1. Executive Summary

UniFlow is a collaborative web platform (React 18 frontend + FastAPI backend) integrated with messaging bots (Discord, Telegram) and background AI extraction pipelines, backed by **Microsoft SQL Server (MSSQL)**.

Because multiple users, bots, and background workers read and write concurrently, choosing appropriate transaction isolation levels is essential to prevent concurrency anomalies (lost updates, dirty reads, non-repeatable reads, phantom reads, and deadlocks) without sacrificing database throughput.

---

## 2. Concurrency Anomalies in UniFlow

| Anomaly | Technical Definition | Concrete Impact on UniFlow |
| :--- | :--- | :--- |
| **Dirty Read** | Reading uncommitted data from another transaction that subsequently rolls back. | A member acts on or views a task assignment that was never committed by the manager. |
| **Non-Repeatable Read** | A query reads a row twice within one transaction and receives different values because another transaction committed an update in between. | A manager reviews an extracted batch of tasks while a teammate modifies a task title, causing discrepancies during task allocation. |
| **Phantom Read** | A query reads a set of rows satisfying a condition; another transaction inserts new rows matching that condition before the first transaction finishes. | During sprint closure, new tasks are inserted into the sprint after progress metrics and burndown rates are calculated. |
| **Lost Update** | Two transactions read the same row and concurrently update it without coordination; the later write overwrites the earlier write. | **Critical Risk**: Two team members click "Claim Task" simultaneously, or both edit task descriptions at the same time. |

---

## 3. SQL Server Isolation Levels Comparison

| Isolation Level | Dirty Read | Non-Repeatable Read | Phantom Read | Concurrency / Blocking Behavior | Tempdb Overhead |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Read Uncommitted** | Possible | Possible | Possible | Maximum (Ignores shared locks) | None |
| **Read Committed** *(Default MSSQL)* | Prevented | Possible | Possible | Moderate (Shared locks held during query) | None |
| **Read Committed Snapshot (RCSI)** | Prevented | Possible | Possible | **High (Non-blocking reads using version store)** | Moderate |
| **Repeatable Read** | Prevented | Prevented | Possible | Low (Shared locks held until transaction completes) | None |
| **Snapshot Isolation** | Prevented | Prevented | Prevented | **High (Optimistic, write-conflict detection)** | Moderate |
| **Serializable** | Prevented | Prevented | Prevented | Lowest (Range locks, high deadlock risk) | None |

---

## 4. Recommended Isolation Strategy for UniFlow

### 4.1 Global Recommendation: Enable Read Committed Snapshot Isolation (RCSI)

In standard MSSQL `READ COMMITTED`, `SELECT` statements acquire shared locks (`S-locks`) that block `UPDATE`/`INSERT` transactions on the same rows or pages, and vice-versa. For a collaborative web app with frequent dashboard polling and background bot syncs, this causes unnecessary locking bottlenecks.

> [!IMPORTANT]
> It is strongly recommended to enable **Read Committed Snapshot Isolation (RCSI)** on `UniFlowDB`:
> ```sql
> ALTER DATABASE UniFlowDB SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
> ```

#### Advantages for UniFlow:
1. **Readers Never Block Writers**: Background Discord/Telegram bots saving messages or users updating task cards will never be blocked by members querying Kanban boards.
2. **Writers Never Block Readers**: When an extraction batch inserts tasks, user dashboards can still read committed data immediately without waiting for locks to release.
3. **Zero Application Changes**: The connection continues using standard `READ COMMITTED`, but the SQL engine transparently uses row versioning in `tempdb`.

---

### 4.2 Workload-Specific Isolation Recommendations

```mermaid
flowchart LR
    subgraph Operations["UniFlow Workloads"]
        OP1["Dashboard Reads & Kanban View"]
        OP2["Task Claiming & Status Updates"]
        OP3["Message Extraction & Task Division"]
        OP4["Sprint Archival & Milestone Closure"]
    end

    subgraph Levels["Recommended Isolation Strategy"]
        L1["READ COMMITTED (RCSI)<br/>High throughput, non-blocking"]
        L2["Atomic Precondition / UPDLOCK<br/>Optimistic Concurrency"]
        L3["SNAPSHOT Isolation<br/>Point-in-time invariant view"]
        L4["SERIALIZABLE<br/>Strict range locks, zero phantoms"]
    end

    OP1 --> L1
    OP2 --> L2
    OP3 --> L3
    OP4 --> L4
```

#### 1. Dashboard, Kanban Views, and Notification Queries
* **Recommended Setting**: `READ COMMITTED` (with RCSI enabled).
* **Rationale**: Maximum concurrency. Reading task counts, member avatars, and notifications should be instant and never contend with background updates.

#### 2. Concurrent Task Claiming ("Claim Task" Button)
* **Recommended Pattern**: **Optimistic Atomic Precondition** OR **Pessimistic Row Lock (`UPDLOCK, ROWLOCK`)**.
* **Rationale**: Prevents lost updates when two members press "Claim Task" at the same instant.
* **Recommended SQL Implementation**:
  ```sql
  -- Atomic conditional state transition:
  UPDATE [Task]
  SET [user_id] = @UserId, [status] = 'on-going'
  WHERE [id] = @TaskId AND [status] = 'to-do';
  
  -- If @@ROWCOUNT == 0: Raise HTTP 409 Conflict to Frontend
  ```

#### 3. AI Message Extraction & Candidate Division (UC 2.5)
* **Recommended Setting**: `SNAPSHOT` Isolation.
* **Enabling Database Setting**:
  ```sql
  ALTER DATABASE UniFlowDB SET ALLOW_SNAPSHOT_ISOLATION ON;
  ```
* **Rationale**:
  - The extraction pipeline reads from `last_fetched_at` up to `request_time`.
  - While the LLM processes messages and the manager reviews candidates, team members continue chatting.
  - `SNAPSHOT` isolation ensures the extraction process sees a transaction-consistent point-in-time snapshot across `Project`, `Project_Member`, `Purpose`, and `Task` without locking the tables.

#### 4. Sprint Archival & Milestone Finalization
* **Recommended Setting**: `SERIALIZABLE` (scoped strictly to the closing transaction).
* **Rationale**: When finalizing a sprint, calculating velocity/burndown, and moving unfinished tasks to the next backlog, range locks prevent phantom tasks from being inserted mid-calculation.

---

## 5. Summary Matrix & Action Items

| Workload / Operation | Recommended Isolation | Concurrency Mechanism | Primary Anomaly Prevented |
| :--- | :--- | :--- | :--- |
| **General Reads (Kanban, Alerts)** | `READ COMMITTED` (RCSI) | Row versioning in `tempdb` | Reader-writer blocking |
| **Task Claiming / Transitions** | `READ COMMITTED` | Atomic `UPDATE ... WHERE status = 'to-do'` | Lost Updates |
| **AI Extraction Pipeline (UC 2.5)** | `SNAPSHOT` | Invariant point-in-time snapshot | Non-Repeatable Reads |
| **Sprint Milestone Closure** | `SERIALIZABLE` | Key-range locks (`RangeS-S`) | Phantom Reads |
