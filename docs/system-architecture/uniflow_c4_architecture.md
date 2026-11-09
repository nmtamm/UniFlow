# UniFlow Platform — C4 Architectural Model
**Project:** UniFlow – Integrated Task & Conversation Management Platform  
**Architecture Style:** Pragmatic Layered Architecture with Ports & Adapters (Hexagonal Lite)  
**Standardized Reference:** C4 Model by Simon Brown (Context, Container, Component)

---

## 1. Executive Summary

This document formalizes the software architecture of the **UniFlow Platform** into the standard **C4 Model** (Context, Container, Component, and Code). It synthesizes the diverse architectural perspectives provided in `architecture.md` (Use-Case View, Physical/Deployment View, Development View, Process View, and Logical View) into a unified, hierarchical blueprint.

---

## 2. Level 1: System Context Diagram

The System Context diagram defines the boundary of the UniFlow system, its human users (Actors), and its integration with external third-party systems and cloud platforms.

```mermaid
flowchart TB
    classDef person fill:#08427B,stroke:#052E56,color:#FFFFFF,stroke-width:2px;
    classDef system fill:#1168BD,stroke:#0B4884,color:#FFFFFF,stroke-width:2px;
    classDef external fill:#6C757D,stroke:#495057,color:#FFFFFF,stroke-width:2px;

    subgraph USERS["Primary Actors"]
        PM["👤 Project Manager<br/>[Person]<br/>Administers workspaces, links channels,<br/>triggers AI extraction, approves tasks"]:::person
        TM["👤 Team Member<br/>[Person]<br/>Collaborates on tasks, reviews summaries,<br/>updates Kanban board, creates personal tasks"]:::person
    end

    UNIFLOW["🌟 UniFlow Platform<br/>[Software System]<br/>Integrated task and conversation management platform.<br/>Extracts actionable tasks from chat channels and<br/>synchronizes them into an interactive Kanban board"]:::system

    subgraph EXT_SERVICES["External Services & Systems"]
        DISCORD["💬 Discord Platform<br/>[External System]<br/>OAuth2 authorization, Gateway events,<br/>and channel message history REST API"]:::external
        TELEGRAM["✈️ Telegram Platform<br/>[External System]<br/>Login widget authentication and<br/>Bot API group conversation streaming"]:::external
        GEMINI["🧠 Google Gemini API<br/>[External System]<br/>Primary cloud LLM for incremental<br/>summarization and task/deadline extraction"]:::external
        OLLAMA["💻 Private Ollama / Local LLM<br/>[External System]<br/>On-device OpenAI-compatible endpoint<br/>for zero-data retention (BYO-LLM) & offline mode"]:::external
        R2["📦 Cloudflare R2<br/>[External System]<br/>S3-compatible, zero-egress object storage<br/>for attachments and compiled progress reports"]:::external
    end

    %% User Interactions
    PM -->|"Manages projects, links channels via pairing codes,<br/>triggers AI extraction, delegates tasks [HTTPS]"| UNIFLOW
    TM -->|"Accepts tasks, manages personal checklists,<br/>moves Kanban cards, views summaries [HTTPS]"| UNIFLOW

    %% External Integrations
    UNIFLOW <-->|"Authenticates users, listens to events,<br/>fetches channel history [HTTPS, WebSocket]"| DISCORD
    UNIFLOW <-->|"Verifies HMAC login, polls updates<br/>via Bot API [HTTPS]"| TELEGRAM
    UNIFLOW -->|"Sends message deltas for summarization<br/>and task extraction [HTTPS REST]"| GEMINI
    UNIFLOW -.->|"Inference requests for private / offline<br/>BYO-LLM processing [HTTP localhost:11434]"| OLLAMA
    UNIFLOW <-->|"Stores file attachments and generates<br/>pre-signed report URLs [HTTPS, S3 API]"| R2
```

### Context Elements Description
* **Project Manager:** Team leader who initiates projects, pairs chat channels using short-lived pairing codes (`UF-xxxx`), stages and verifies AI-extracted candidate tasks (Tier 1 Approval), and requests task reworks.
* **Team Member:** Collaborator who tracks assignments, accepts or rejects staged deliverables (Tier 2 Acceptance), manages private personal tasks (isolated from sprint metrics), and updates card progress across Kanban columns.
* **UniFlow Platform:** The core software system providing chat stream ingestion, incremental summarization, LLM task extraction, two-tier approval workflow, and Kanban board management.
* **Discord & Telegram:** Messaging platforms serving as both authentication identity providers and raw conversation data sources.
* **Google Gemini & Ollama:** Multi-tier AI engines supporting primary online cloud inference (Gemini Flash), local fallback (Qwen2.5-7B), and Bring Your Own LLM (BYO-LLM) for strict data privacy.
* **Cloudflare R2:** Zero-egress object storage hosting user attachments and generated report exports (`.tex`, `.md`, `.csv`).

---

## 3. Level 2: Container Diagram

The Container diagram decomposes the UniFlow platform into its high-level runtime units (applications, datastores, and interfaces), showing the distribution of responsibilities and inter-container protocols.

```mermaid
flowchart TB
    classDef person fill:#08427B,stroke:#052E56,color:#FFFFFF,stroke-width:2px;
    classDef container fill:#438DD5,stroke:#2E6295,color:#FFFFFF,stroke-width:2px;
    classDef db fill:#2B6CB0,stroke:#1A4971,color:#FFFFFF,stroke-width:2px;
    classDef external fill:#6C757D,stroke:#495057,color:#FFFFFF,stroke-width:2px;
    classDef boundary fill:#F8FAFC,stroke:#334155,stroke-width:2px,stroke-dasharray: 4 4;

    PM["👤 Project Manager<br/>[Person]"]:::person
    TM["👤 Team Member<br/>[Person]"]:::person

    subgraph SYSTEM_BOUNDARY["UniFlow Platform Boundary"]
        SPA["🖥️ Single-Page Application (SPA)<br/>[Container: React 18, Vite, TypeScript]<br/>Tailwind CSS, Radix UI, Zustand, TanStack Query.<br/>Interactive Kanban board, AI staging modals,<br/>workspace switcher, and analytics views"]:::container

        API["⚙️ Backend Web API Application<br/>[Container: Python 3.11, FastAPI, Uvicorn]<br/>Layered architecture with Ports & Adapters.<br/>Exposes REST endpoints, validates DTOs, orchestrates<br/>business logic, and drives infrastructure adapters"]:::container

        DB[("🗄️ Relational Database<br/>[Container: Microsoft SQL Server]<br/>Managed via SSMS / Port 1433.<br/>Persists users, projects, tasks, sprints,<br/>summaries, and triggers notifications")]:::db

        STORAGE[("📦 Object Storage<br/>[Container: Cloudflare R2 Bucket]<br/>Zero-egress S3-compatible storage for<br/>task attachments and compiled progress reports")]:::db
    end

    subgraph EXTERNAL_BOUNDARY["External Services"]
        DISCORD["💬 Discord Platform<br/>[OAuth2, Gateway, REST]"]:::external
        TELEGRAM["✈️ Telegram Platform<br/>[Widget Auth, Bot API]"]:::external
        GEMINI["🧠 Google Gemini API<br/>[Cloud LLM]"]:::external
        OLLAMA["💻 Private Ollama Endpoint<br/>[BYO-LLM localhost:11434]"]:::external
    end

    %% Client Interactions
    PM -->|"Uses web browser [HTTPS]"| SPA
    TM -->|"Uses web browser [HTTPS]"| SPA

    %% Container to Container
    SPA <==>|"REST API calls with Bearer JWT<br/>[JSON / HTTPS]"| API
    API <==>|"Executes SQL queries & transactions<br/>[ODBC Driver 18 / TCP 1433]"| DB
    API <==>|"Uploads files & generates signed URLs<br/>[S3 API / HTTPS]"| STORAGE

    %% Backend to External
    API <-->|"OAuth token exchange & message events<br/>[HTTPS / WebSocket]"| DISCORD
    API <-->|"HMAC verification & Bot API polling<br/>[HTTPS]"| TELEGRAM
    API -->|"Structured prompt requests<br/>[HTTPS REST]"| GEMINI
    API -.->|"Local inference requests<br/>[HTTP :11434]"| OLLAMA

    %% Client direct BYO-LLM fallback
    SPA -.->|"Direct private inference (BYO-LLM)<br/>[HTTP localhost:11434]"| OLLAMA
```

### Containers Technical Profile
1. **Single-Page Application (SPA):**
   - **Framework:** React 18 with Vite and TypeScript.
   - **State Management:** Zustand (client-side session, JWT tokens, UI states) and TanStack Query (server state caching and query key invalidation).
   - **User Experience:** Drag-and-drop Kanban engine (`@hello-pangea/dnd`), Radix UI primitives with Tailwind CSS, Lucide Icons.
2. **Backend Web API Container:**
   - **Framework:** Python 3.11+ with FastAPI served by Uvicorn ASGI workers.
   - **Architectural Style:** Hexagonal Lite (Ports & Adapters). Domain logic is completely decoupled from framework and database details.
   - **Validation:** Pydantic v2 schemas providing strict compile-time and runtime boundary guarantees.
3. **Microsoft SQL Server Database:**
   - **Technology:** MS SQL Server (accessed via SQLAlchemy ORM and ODBC Driver 18 on TCP port 1433).
   - **Features:** Enterprise relational persistence with automated database triggers (`AFTER INSERT on Task -> INSERT INTO Notification -> INSERT INTO Notification_User`).
4. **Cloudflare R2 Object Storage:**
   - **Technology:** S3-compatible cloud storage with zero egress fees.
   - **Usage:** Holds large binary assets, task attachments, and on-demand compiled progress reports (`.tex`, `.md`, `.csv`).

---

## 4. Level 3: Component Diagram (Backend API Application)

The Component diagram decomposes the **Backend Web API Container** into its cohesive modules, detailing the **Presentation Layer (Routers)**, **Domain Services**, **Abstract Ports**, and **Infrastructure Adapters** adhering to the Dependency Inversion Principle.

```mermaid
flowchart TB
    classDef router fill:#FEF3C7,stroke:#D97706,color:#78350F,stroke-width:1.5px;
    classDef service fill:#DCFCE7,stroke:#16A34A,color:#14532D,stroke-width:2px;
    classDef port fill:#FAF5FF,stroke:#9333EA,color:#581C87,stroke-width:1.5px,stroke-dasharray: 4 4;
    classDef adapter fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D,stroke-width:1.5px;
    classDef ext fill:#F1F5F9,stroke:#64748B,color:#1E293B,stroke-width:1.5px;
    classDef boundary fill:#F8FAFC,stroke:#475569,stroke-width:2px,stroke-dasharray: 3 3;

    SPA["🖥️ React SPA (Client)"]:::ext
    DB[("🗄️ SQL Server DB")]:::ext
    R2[("📦 Cloudflare R2")]:::ext
    EXT_CHAT["💬 Discord / Telegram"]:::ext
    EXT_AI["🧠 Gemini / Ollama"]:::ext

    subgraph BACKEND["Backend Web API Container (FastAPI Core)"]

        subgraph PRESENTATION["1. Presentation Layer (Routers & Dependencies)"]
            direction TB
            R_AUTH["AuthRouter<br/>/api/auth/*"]:::router
            R_PROJ["ProjectRouter<br/>/api/projects/*"]:::router
            R_TASK["TaskRouter<br/>/api/tasks/*"]:::router
            R_EXTR["ExtractionRouter<br/>/api/extract"]:::router
            R_REP["ReportRouter<br/>/api/reports/*"]:::router
        end

        subgraph DOMAIN["2. Application & Domain Service Layer"]
            direction TB
            S_AUTH["AuthService<br/>(Password validation, JWT, OAuth)"]:::service
            S_PROJ["ProjectService<br/>(Channel pairing, Sprint partition)"]:::service
            S_TASK["TaskService<br/>(Kanban logic, Two-tier approval, Rework)"]:::service
            S_AI["AIExtractionService<br/>(Incremental summary, Task candidate curation)"]:::service
            S_SYNC["MessageSyncService<br/>(Chat deduplication & cleaning)"]:::service
            S_LLMF["LLMFactory<br/>(Dynamic adapter resolution)"]:::service
        end

        subgraph PORTS["3. Abstract Ports (Boundary Interfaces)"]
            direction TB
            P_AUTH["<< Port >><br/>IAuthService"]:::port
            P_USER["<< Port >><br/>IUserRepository"]:::port
            P_TASK["<< Port >><br/>ITaskRepository"]:::port
            P_CHAT["<< Port >><br/>IChatSource"]:::port
            P_AI["<< Port >><br/>ILLMService"]:::port
            P_STORE["<< Port >><br/>IStorageService"]:::port
        end

        subgraph ADAPTERS["4. Infrastructure Adapters (Drivers)"]
            direction TB
            A_OAUTH["DiscordOAuth2Adapter /<br/>TelegramAuthAdapter"]:::adapter
            A_UREPO["SQLServerUserRepository<br/>(SQLAlchemy + ODBC 18)"]:::adapter
            A_TREPO["SQLServerTaskRepository<br/>(SQLAlchemy + ODBC 18)"]:::adapter
            A_CHAT["DiscordBotAdapter /<br/>TelegramAdapter"]:::adapter
            A_AI["GeminiAPIAdapter /<br/>CustomOpenAIAdapter / Qwen"]:::adapter
            A_STORE["CloudflareR2Adapter<br/>(S3 Client)"]:::adapter
        end

        %% Router to Service
        R_AUTH --> S_AUTH
        R_PROJ --> S_PROJ
        R_TASK --> S_TASK
        R_EXTR --> S_AI
        R_REP --> S_PROJ

        %% Service to Port Dependencies
        S_AUTH --> P_AUTH
        S_AUTH --> P_USER
        S_PROJ --> P_TASK
        S_PROJ --> P_STORE
        S_TASK --> P_TASK
        S_AI --> P_CHAT
        S_AI --> P_AI
        S_AI --> P_TASK
        S_AI --> S_LLMF
        S_SYNC --> P_CHAT
        S_LLMF ..> P_AI

        %% Adapter Realizations
        A_OAUTH -.->|implements| P_AUTH
        A_UREPO -.->|implements| P_USER
        A_TREPO -.->|implements| P_TASK
        A_CHAT -.->|implements| P_CHAT
        A_AI -.->|implements| P_AI
        A_STORE -.->|implements| P_STORE
    end

    %% Inbound & Outbound Connections
    SPA ==>|HTTP REST JSON| PRESENTATION
    A_UREPO <==>|TCP 1433| DB
    A_TREPO <==>|TCP 1433| DB
    A_STORE <==>|HTTPS S3| R2
    A_CHAT <==>|HTTPS / WSS| EXT_CHAT
    A_AI <==>|HTTPS REST| EXT_AI
    A_OAUTH <==>|HTTPS| EXT_CHAT
```

### Components Functional Breakdown
* **Routers (`app.api.v1`):** Receive incoming HTTP requests, unpack and validate Pydantic DTO schemas, verify JWT bearer authorization tokens, and route calls to appropriate domain services.
* **Domain Services (`app.services`):** Enforce core business rules. For example, `TaskService` isolates personal tasks (`is_personal = 1`) from sprint metrics and enforces that only managers can modify core project task deliverables.
* **Abstract Ports (`app.ports`):** Python `abc.ABC` interface definitions establishing architectural boundaries. The core domain never imports concrete drivers.
* **Infrastructure Adapters (`app.adapters`):** Concrete implementations translating port calls into third-party SDK calls (SQLAlchemy ORM for SQL Server, `discord.py`, `google-genai` for Gemini, and S3 APIs for Cloudflare R2).

---

## 5. Architectural Quality Attribute Traceability

| C4 Level | Key Driver / Quality Attribute | Architectural Realization in UniFlow |
| :--- | :--- | :--- |
| **L1 Context** | **User Collaboration & Channel Ingestion** | Bridges asynchronous chat channels (Discord/Telegram) with Kanban boards via authorized bots and pairing codes (`UF-xxxx`). |
| **L1 Context** | **Privacy & Zero-Data Retention** | Supports Bring Your Own LLM (BYO-LLM) using local Ollama endpoints so sensitive discussions never leave on-premise infrastructure. |
| **L2 Container** | **High Performance & Reactivity** | Decouples interactive UI state (Zustand + TanStack Query in React SPA) from asynchronous backend processing (FastAPI + Uvicorn). |
| **L2 Container** | **Enterprise Relational Integrity** | Standardizes persistence on Microsoft SQL Server via ODBC 18 with automated SQL triggers for notification fan-out. |
| **L3 Component** | **Maintainability & Testability** | Adheres to Dependency Inversion (Hexagonal Lite). Every external driver implements an abstract port interface, enabling standalone unit testing and runtime swapping. |
| **L3 Component** | **Incremental LLM Efficiency** | `AIExtractionService` uses `latest_summarization_time` and `latest_summary` checkpoints on the `Project` entity to avoid redundant token re-processing. |
