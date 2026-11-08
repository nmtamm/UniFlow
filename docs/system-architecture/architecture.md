<<<<<<< HEAD
# SOFTWARE ARCHITECTURE DOCUMENT (SAD)
## PROJECT: UNIFLOW – INTEGRATED TASK & CONVERSATION MANAGEMENT PLATFORM

**Course:** CS300 – Introduction to Software Engineering  
**Institution:** Faculty of Information Technology, University of Science, VNU-HCM (HCMUS)  
**Class:** 24A01 | **Team:** 03  
**Primary Architecture Pattern:** Pragmatic Layered Architecture with Ports & Adapters (Hexagonal Lite)  
**Document Version:** 2.0 (English Edition – Standardized for Milestone PA2 & PA3)  

---

## 1. ARCHITECTURAL OVERVIEW & QUALITY ATTRIBUTES

### 1.1. Executive Summary & Context
UniFlow is an integrated conversation and project task management platform designed to eliminate communication fragmentation across messaging channels (specifically Discord and Telegram). In modern development workflows, essential task allocations, deadlines, and project agreements frequently become buried in lengthy chat histories. 

UniFlow bridges this gap by automatically gathering conversational data via authorized webhooks and bot integrations, applying Large Language Models (LLMs) to extract actionable tasks, and synchronizing them into an interactive four-column Kanban workflow board.

### 1.2. Key Quality Attributes & Architectural Drivers
1. **Maintainability & High Cohesion:**
   - Strict separation of concerns across the Client (React SPA), Presentation (FastAPI REST Controllers), Core Application/Domain Services, and Infrastructure Drivers.
   - Elimination of circular dependencies and fat controllers.
2. **Extensibility & Decoupling via Dependency Inversion (Ports & Adapters):**
   - **Database Independence & Enterprise Persistence:** Encapsulation of database interactions via repository adapters conforming to `ITaskRepository` and `IUserRepository`, backed by Microsoft SQL Server (managed via SQL Server Management Studio - SSMS) using SQLAlchemy ORM and ODBC drivers without coupling domain logic to SQL Server specifics.
   - **Multi-Provider Messaging:** Unified `IChatSource` port allows integrating Discord as the primary active driver for PA3, with Telegram ready as an adapter stub for PA4.
   - **AI Provider Agnosticism:** Unified `ILLMService` port supports Google Gemini Flash as the primary online engine, local Qwen2.5-7B as an offline fallback, and an on-premise port for the HCMUS AI-FIT lab server.
3. **Data Privacy & Zero-Data Retention (BYO-LLM):**
   - First-class support for **Bring Your Own LLM (BYO-LLM)**: Users can configure private local endpoints (e.g., Ollama or LM Studio at `http://localhost:11434/v1`) via an OpenAI-compatible adapter. Sensitive workplace conversations are processed entirely on-device without reaching external third-party cloud servers.
4. **Multi-Channel Authentication:**
   - Dual identity federation supporting **Discord OAuth2** (Authorization Code Grant) and the **Telegram Login Widget** (HMAC-SHA256 signature verification), standardizing credentials into secure JSON Web Tokens (JWT).

---

## 2. OFFICIAL TECHNOLOGY STACK

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        UNIFLOW TECHNOLOGY STACK                        │
├────────────────────────────────────────────────────────────────────────┤
│ • Frontend Framework   : React 18+ (Vite, TypeScript)                  │
│ • UI & Styling         : Tailwind CSS, Shadcn/ui (Radix), Lucide Icons │
│ • Kanban Drag & Drop   : @hello-pangea/dnd (Cross-column DnD Engine)   │
│ • Client State & Cache : Zustand (Client Store) + TanStack Query       │
│ • Backend Framework    : Python 3.11+ with FastAPI (Uvicorn ASGI)      │
│ • Data Validation      : Pydantic v2 (Strict Schema DTOs)              │
│ • Authentication       : Discord OAuth2 + Telegram Widget + Bearer JWT │
│ • Database (DBMS)      : Microsoft SQL Server (Managed via SSMS)       │
│ • Database Driver / ORM: SQLAlchemy v2 + pyodbc / aioodbc (ODBC 18)    │
│ • Object Storage       : Cloudflare R2 (S3-compatible, Zero-Egress)    │
│ • Messaging Adapters   : Discord Bot API (discord.py), Telegram Port   │
│ • AI Extraction Engine :                                               │
│     - Primary Engine   : Google Gemini 1.5/2.0 Flash API (Cloud)       │
│     - Offline Fallback : Qwen2.5-7B (Local Ollama Engine)              │
│     - Lab On-Premise   : AI-FIT Server (HCMUS Campus Network)          │
│     - BYO-LLM Adapter  : Custom OpenAI-compatible Local Endpoint       │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. RUP 4+1 ARCHITECTURAL VIEW MODEL

To help developers, stakeholders, and evaluators progressively understand the UniFlow system architecture—from the simplest, most concrete views to the deepest internal domain abstractions—this document organizes the RUP 4+1 Architectural Views in order of **increasing complexity**:

```mermaid
flowchart LR
    V1["3.1. Use-Case View (+1)<br/>(User Goals & Scenarios)"] 
    --> V2["3.2. Physical View<br/>(Infrastructure & Deployment)"]
    --> V3["3.3. Development View<br/>(Packages & Code Modules)"]
    --> V4["3.4. Process View<br/>(Dynamic Interaction Flows)"]
    --> V5["3.5. Logical View<br/>(Core Domain & Ports/Adapters)"]

    style V1 fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#14532D
    style V2 fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0C4A6E
    style V3 fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F
    style V4 fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,color:#581C87
    style V5 fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#7F1D1D
```

1. **Use-Case View (+1):** Introduces primary actors and essential functional capabilities without implementation overhead.
2. **Physical / Deployment View:** Grounds the architecture in concrete hardware nodes, server processes, and network topologies.
3. **Development View:** Maps the codebase organization, monorepo directory hierarchy, third-party libraries, and build artifacts.
4. **Process View:** Details runtime message sequencing, concurrency, and request lifecycles across primary scenarios.
5. **Logical View:** Formalizes internal object-oriented abstractions, domain services, and Hexagonal Lite (Ports & Adapters) boundaries.

---

### 3.1. USE-CASE VIEW (+1 SCENARIOS)

The Use-Case View serves as the central unifying anchor for the RUP 4+1 architectural model. It identifies the primary actors who interact with UniFlow and formalizes the core functional capabilities provided by the platform, establishing traceability for all subsequent technical views.

#### 3.1.1. System Use-Case Model Diagram

```mermaid
flowchart LR
    %% Actors
    ActorManager["👤 Project Manager"]
    ActorMember["👤 Team Member"]

    %% System Boundary
    subgraph SYSTEM["UniFlow Platform Scope"]
        direction TB
        
        subgraph SCOPE_AUTH["1. Account & Identity"]
            UC_REGISTER(["Create a New Account"])
            UC_LOGIN(["User Login Authentication"])
            UC_FORGET(["Forget Password"])
        end

        subgraph SCOPE_PROJ["2. Project & Workspace"]
            UC_ADD_PROJ(["Add Project & Link Channel"])
            UC_SUMMARIZE(["Intelligent Chat Summarization"])
        end

        subgraph SCOPE_TASK["3. Task Board & Extraction"]
            UC_EXTRACT(["Automatic Task & Deadline Extraction"])
            UC_MANUAL(["Manual Task Assignment"])
            UC_PERSONAL(["Personal Task Creation"])
            UC_BOARD(["Interactive Task Board & Rework"])
            UC_SPRINT(["Auto-Sprint Division"])
        end

        subgraph SCOPE_REPORT["4. Analytics & Governance"]
            UC_REPORT(["Automated Report Generation"])
        end
    end

    %% Member Associations
    ActorMember --> UC_REGISTER
    ActorMember --> UC_LOGIN
    ActorMember --> UC_FORGET
    ActorMember --> UC_SUMMARIZE
    ActorMember --> UC_PERSONAL
    ActorMember --> UC_BOARD
    ActorMember --> UC_REPORT

    %% Manager Associations
    ActorManager --> UC_REGISTER
    ActorManager --> UC_LOGIN
    ActorManager --> UC_FORGET
    ActorManager --> UC_ADD_PROJ
    ActorManager --> UC_SUMMARIZE
    ActorManager --> UC_EXTRACT
    ActorManager --> UC_MANUAL
    ActorManager --> UC_PERSONAL
    ActorManager --> UC_BOARD
    ActorManager --> UC_SPRINT
    ActorManager --> UC_REPORT
```

#### 3.1.2. Primary Actors & Functional Scopes

| Actor | Description & Responsibilities | Key Associated Capabilities |
| :--- | :--- | :--- |
| **Team Member** | Regular team participant collaborating on workspace tasks, monitoring conversations, and completing delegated assignments. | Account registration, Login, Password recovery, Viewing and activating chat summaries, Creating private personal tasks, Reviewing & accepting assigned tasks, Managing task attachments, Dragging Kanban cards (to-do, on-going, in-review), Exporting reports. |
| **Project Manager** | Team leader responsible for workspace administration, Discord/Telegram channel binding, task delegation, and progress governance. | All Member capabilities plus: Channel linking via pairing codes, Triggering AI task extraction, Staging/approving candidate tasks, Creating & manually assigning project tasks, Requesting rework, Auto-sprint partitioning. |

---

### 3.2. PHYSICAL / DEPLOYMENT VIEW

The Physical View maps software elements onto hardware nodes and cloud infrastructure across development and production environments.

#### 3.2.1. Environment 1: Local Evaluation & Academic Defense (PA3 Prototype)

The entire application operates self-contained on a developer or evaluator workstation, supporting both connected and air-gapped evaluation scenarios:

```mermaid

flowchart TB
    classDef app fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A;
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F;
    classDef cloud fill:#F1F5F9,stroke:#64748B,color:#334155;
    classDef ai fill:#F3E8FF,stroke:#9333EA,color:#581C87;

    subgraph APP["UniFlow Application - Local or Deployed"]
        direction TB
        FE["Frontend<br/>React 18<br/>localhost:5173 / Server Host"]:::app
        BE["Backend<br/>FastAPI + Uvicorn<br/>localhost:8000 / Server Host"]:::app
        FE <-->|"HTTP(S) REST / JSON"| BE
    end

    subgraph DATA["Data and File Storage"]
        DB[("Microsoft SQL Server<br/>Relational Data")]:::data
        R2["Cloudflare R2<br/>Object and File Storage"]:::data
    end

    subgraph AI["AI Services"]
        GEMINI["Google Gemini API<br/>Primary AI"]:::ai
        QWEN["Qwen2.5 7B<br/>Google Colab + ngrok<br/>Fallback AI Endpoint"]:::ai
    end

    subgraph INTEGRATIONS["External Collaboration Services"]
        DO["Discord OAuth2<br/>Bot Installation"]:::cloud
        DG["Discord Gateway<br/>Bot Message Events"]:::cloud
        DR["Discord REST API<br/>Historical Message Retrieval"]:::cloud
        TG["Telegram Bot API<br/>Group Messages and Updates"]:::cloud
    end

    BE <-->|"SQL connection<br/>Tailscale VPN during local evaluation"| DB
    BE <-->|"S3-compatible API over HTTPS"| R2
    BE -->|"HTTPS API requests"| GEMINI
    BE -.->|"Fallback inference requests"| QWEN

    FE -->|"Open authorization URL"| DO
    DO -.->|"Bot installation completed"| DG
    BE <-->|"Bot token + Gateway connection"| DG
    BE <-->|"HTTPS requests, when needed"| DR
    BE <-->|"HTTPS Bot API requests / polling"| TG

```

* **Frontend Node:** Node development server serving the React SPA on `http://localhost:5173`.
* **Backend Node:** FastAPI application hosted by Uvicorn on `http://localhost:8000`.
* **Persistence Node:** Microsoft SQL Server instance running locally or on network, administered and managed via SQL Server Management Studio (SSMS), connected via SQLAlchemy + pyodbc on TCP port 1433.
* **Authentication:** Direct network calls to Discord OAuth2 / Telegram Login widget.
* **AI Extraction:** Google Gemini Flash API via public internet, or local Ollama engine (`http://localhost:11434`) when disconnected.

#### 3.2.2. Environment 2: Production Cloud Architecture (PA5 Release)

```mermaid
flowchart LR
    Browser["Client Web Browser<br/>(Desktop / Mobile)"] -->|HTTPS| CloudflareCDN["Cloudflare Edge Network<br/>(DNS / SSL / DDoS Protection)"]
    
    CloudflareCDN -->|Static Assets| Vercel["Frontend Host<br/>(Vercel / Cloudflare Pages)"]
    CloudflareCDN -->|API Requests - /api/*| BackendHost["Backend Container (Render / Fly.io / VPS)<br/>FastAPI + Uvicorn"]
    
    BackendHost -->|OAuth2| DiscordOAuth["Discord OAuth2 Server"]
    BackendHost -->|HMAC Verify| TelegramAuth["Telegram Auth Gateway"]
    BackendHost -->|TCP Port 1433| SQLServerCloud[("Microsoft SQL Server Database<br/>(Managed via SSMS)")]
    BackendHost -->|S3 API| R2Storage[("Cloudflare R2 Bucket<br/>(Zero Egress Storage)")]
    BackendHost -->|Bot Gateway| DiscordAPI["Discord Channel API"]
    BackendHost -->|HTTPS REST| GeminiCloud["Google Gemini Cloud API"]
    
    Browser -.->|Direct Private HTTP| LocalOllama["User Private Local Ollama<br/>(BYO-LLM localhost:11434)"]
```
---

### 3.3. DEVELOPMENT VIEW

The Development View describes the static organization of software modules, source code packages, build artifacts, and dependency governance rules within the development environment.

#### 3.3.1. Package Diagram (Source Code Hierarchy & Dependency Inversion)

The Package Diagram captures the internal package layout of both the Frontend and Backend codebases. The Frontend adopts a **Feature-Driven (Vertical Slice) Architecture** that encapsulates cohesive business domain logic into modular feature packages, while the Backend adheres to the **Dependency Inversion Principle (DIP)** via Hexagonal Lite (Ports & Adapters) where application services and infrastructure adapters both depend on abstract boundary interfaces rather than on concrete driver implementations.

```mermaid
flowchart TB
    %% STYLING
    classDef pkg fill:#F8FAFC,stroke:#334155,stroke-width:2px,color:#0F172A;
    classDef shellpkg fill:#EFF6FF,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A;
    classDef featpkg fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F;
    classDef sharedpkg fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,color:#1E293B;
    classDef subpkg fill:#EFF6FF,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A;
    classDef portpkg fill:#FAF5FF,stroke:#9333EA,stroke-width:1.5px,stroke-dasharray: 4 4,color:#581C87;
    classDef adaptpkg fill:#FEF2F2,stroke:#DC2626,stroke-width:1.5px,color:#7F1D1D;

    subgraph FRONTEND["Package: src/frontend (Feature-Driven Architecture)"]
        direction TB

        subgraph F_SHELL["1. Application Shell & Routing"]
            direction TB
            F_APP["app/<br/>(main.tsx, AppShell, Router, Providers)"]:::shellpkg
            F_PAGES["pages/<br/>(Auth, Dashboard, Tasks, Extraction, Reports)"]:::shellpkg
        end

        subgraph F_FEATURES["2. Feature-Driven Slices (features/*)"]
            direction TB
            FEAT_AUTH["auth<br/>(Login, Register, Demo Roles)"]:::featpkg
            FEAT_PROJ["projects<br/>(Project Switcher, Integrations)"]:::featpkg
            FEAT_TASK["tasks<br/>(Kanban Board, Sprints, Rework)"]:::featpkg
            FEAT_EXTR["extraction<br/>(Chat Ingest, AI Task Division)"]:::featpkg
            FEAT_CAL["calendar<br/>(Deadlines, Day Details)"]:::featpkg
            FEAT_REP["reports<br/>(Analytics, Velocity, Salary, Export)"]:::featpkg
            FEAT_NOTIF["notifications<br/>(Drawer, Check-in, Monitor)"]:::featpkg
        end

        subgraph F_SHARED["3. Shared Foundation & Infrastructure"]
            direction TB
            F_COMP["components/<br/>(ui, layout, modals)"]:::sharedpkg
            F_SERVICES["services/api/<br/>(TanStack Query, HTTP Client)"]:::shellpkg
            F_HOOKS["hooks/<br/>(useRole, useSession, useModals)"]:::sharedpkg
            F_TYPES["types/ & utils/ & styles/<br/>(Contracts, Pure Helpers, Tokens)"]:::sharedpkg
        end

        F_APP --> F_PAGES
        F_PAGES --> F_FEATURES
        F_FEATURES --> F_COMP
        F_FEATURES --> F_SERVICES
        F_FEATURES --> F_HOOKS
        F_FEATURES --> F_TYPES
        F_COMP --> F_TYPES
        F_SERVICES --> F_TYPES
        F_HOOKS --> F_TYPES
    end

    subgraph BACKEND["Package: backend.app (FastAPI Core)"]
        direction TB
        B_MAIN["app.main<br/>(Composition Root & App Factory)"]:::subpkg
        B_API["app.api.v1<br/>(FastAPI Routers & Deps)"]:::subpkg
        B_SERVICES["app.services<br/>(Domain Business Logic)"]:::subpkg
        B_PORTS["app.ports<br/>(Abstract ABC Interfaces)"]:::portpkg
        B_ADAPTERS["app.adapters<br/>(Infrastructure Drivers)"]:::adaptpkg
        B_SCHEMAS["app.schemas<br/>(Pydantic DTOs & Validation)"]:::subpkg

        B_MAIN --> B_API
        B_MAIN --> B_SERVICES
        B_MAIN --> B_ADAPTERS
        
        B_API --> B_SERVICES
        B_API --> B_SCHEMAS

        B_SERVICES --> B_PORTS
        B_SERVICES --> B_SCHEMAS

        B_ADAPTERS -.->|«implements»| B_PORTS
        B_ADAPTERS --> B_SCHEMAS
    end

    F_SERVICES -.->|HTTP REST JSON - Bearer JWT| B_API
```

##### Feature-Driven Package Architecture (`src/frontend`)

The frontend application (`src/frontend`) is organized using a **Feature-Driven (Vertical Slice) Package Hierarchy** that groups user workflows, view components, local state, and business domain logic by distinct capabilities rather than technical roles:

1. **Application Shell & Routing Layer (`src/app/`, `src/pages/`, `src/main.tsx`):**
   - **`main.tsx` & `app/App.tsx`:** Vite application bootstrapping, stylesheet inclusion (`styles/tokens.css`, `styles/tailwind.css`, `styles/global.css`), and root provider mounting.
   - **`app/router/` (`routes.tsx`, `RequireAuth.tsx`):** Client-side route declarations and authorization route guards verifying authentication state before displaying private routes.
   - **`app/providers/`:** Cross-cutting React Context providers managing authentication session (`SessionProvider`), active project scope (`ProjectScopeProvider`), notification toasts (`ToastProvider`), and application-wide modal dialogs (`ModalsProvider`).
   - **`app/layouts/` (`AppShell.tsx`):** Unified responsive layout shell featuring the top navigation bar, collapsible sidebar navigation, role indicator, and content outlet.
   - **`pages/` (`Auth`, `Dashboard`, `Extraction`, `Tasks`, `Reports`):** Thin routable page components that serve as layout orchestrators, assembling one or more feature modules into coherent route views.

2. **Feature-Driven Domain Slices (`src/features/*`):**
   Each vertical feature package operates as a self-contained module exposing its public contract through an explicit `index.ts` barrier:
   - **`features/auth/`:** User authentication screens, demo role quick-switching (`Manager` vs. `Member`), and token persistence.
   - **`features/projects/`:** Project switcher dropdown, multi-tenant workspace context, project creation dialogs, and external chat workspace linking (Discord bot token / Telegram group integration).
   - **`features/tasks/`:** Kanban task board with drag-and-drop column states (`To do`, `In progress`, `In review`, `Done`), sprint selector, task cards, rework cycle tracking, and task detail creation/editing dialogs.
   - **`features/extraction/`:** Raw chat transcript ingestion from Discord/Telegram, automated AI message summarization, candidate task proposal review, and interactive AI task division modals.
   - **`features/calendar/`:** Interactive deadline and milestone calendar with monthly/weekly views and day-detail schedule drawers.
   - **`features/reports/`:** Analytics dashboard visualizing velocity charts, rework ratios, workload distribution, risk indicators, salary review audits, and multi-format exports (Markdown, CSV, LaTeX).
   - **`features/notifications/`:** Side drawer notification center, activity check-in prompts, and sidebar monitor status badges.

3. **Shared Foundation & Infrastructure Layer:**
   - **`components/` (`ui/`, `layout/`, `modals/`):** Reusable design system atoms and layout shells (Button with CVA & Radix Slot, Dialog, DropdownMenu, Avatar, Tag, Panel, StatTile, Segmented, StepTabs, Icon powered by Lucide, Toast, Modal, Drawer) styled via Tailwind CSS utility classes, Radix UI accessibility primitives, and clay theme tokens.
   - **`services/api/` (`client.ts`, `queryKeys.ts`, domain endpoints):** Centralized HTTP REST data client and TanStack Query hooks. Acts as the **sole authorized gateway** for frontend-to-backend communication. Supported by `services/mock/` for standalone local evaluation.
   - **`hooks/`:** Shared custom React hooks (`useRole`, `useSession`, `useProjectScope`, `useModals`, `useToast`, `useWorkspace`).
   - **`types/`:** Global TypeScript data transfer objects (DTOs), database entity representations, and enum definitions.
   - **`utils/`:** Pure algorithmic helpers for date manipulations (`date.ts`), task filtering and status mapping (`task.ts`), format converters, class merging (`cn.ts` via `clsx` + `tailwind-merge`), and download generation (`download.ts`).
   - **`styles/`:** Global CSS custom property definitions (`tokens.css`) defining the UniFlow Clay theme, the Tailwind CSS entrypoint (`tailwind.css`), and base element rules (`global.css`), seamlessly bridged into `tailwind.config.ts`.

##### Package Dependency & Boundary Governance Rules

To preserve loose coupling and avoid architectural erosion, the frontend package hierarchy enforces four architectural invariants (guarded by ESLint):
- **Strict Feature Encapsulation:** A feature package is never permitted to import internal implementation files from another feature package (`@/features/<feature>/*`). Any cross-feature interaction must route through the feature's public `index.ts` or be hoisted to shared providers / pages.
- **Data Access Boundary:** UI components and features must never execute direct network calls or import sample/mock database state (`@/services/mock`). All data fetching and cache invalidations are routed through `@/services/api` using query key factory conventions.
- **Thin Route Pages:** Pages contain minimal logic; they exclusively compose features, supply layout scaffolding, and route parameters.
- **Strict Directionality:** Dependencies flow strictly downward from Application Shell -> Pages -> Features -> Shared Components / Services -> Foundation Types & Utilities.

---

#### 3.3.2. Implementation Component Diagram (Runtime & Build Artifacts)

The Implementation Component Diagram illustrates the physical and compiled software artifacts produced by build toolchains, their embedded third-party runtime dependencies, and their connections to persistence storage drivers.

```mermaid
flowchart TB
    %% STYLING
    classDef comp fill:#E0F2FE,stroke:#0369A1,stroke-width:2px,color:#0F172A;
    classDef lib fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,color:#1E293B;
    classDef store fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F;

    subgraph CLIENT_ARTIFACT["Client-Side Artifacts (Browser Engine)"]
        SPA_BUNDLE["«artifact»<br/><b>uniflow-web-spa.bundle.js</b><br/>(Compiled React 18 + Vite Dist)"]:::comp
        ZUSTAND_LIB["«library»<br/>zustand v4.5"]:::lib
        TANSTACK_LIB["«library»<br/>@tanstack/react-query v5"]:::lib
        DND_LIB["«library»<br/>@hello-pangea/dnd v16"]:::lib
        AXIOS_LIB["«library»<br/>axios v1.7"]:::lib

        SPA_BUNDLE -.-> ZUSTAND_LIB
        SPA_BUNDLE -.-> TANSTACK_LIB
        SPA_BUNDLE -.-> DND_LIB
        SPA_BUNDLE -.-> AXIOS_LIB
    end

    subgraph SERVER_ARTIFACT["Server-Side Artifacts (Python 3.11 Runtime)"]
        ASGI_APP["«component»<br/><b>FastAPI Core ASGI Application</b><br/>(Uvicorn Worker Process)"]:::comp
        
        PYDANTIC_LIB["«library»<br/>pydantic v2 (Validation)"]:::lib
        SQLALCHEMY_LIB["«library»<br/>sqlalchemy v2 / pyodbc (aioodbc)"]:::lib
        HTTPX_LIB["«library»<br/>google-genai / httpx"]:::lib
        PYJWT_LIB["«library»<br/>python-jose / passlib"]:::lib

        ASGI_APP -.-> PYDANTIC_LIB
        ASGI_APP -.-> SQLALCHEMY_LIB
        ASGI_APP -.-> HTTPX_LIB
        ASGI_APP -.-> PYJWT_LIB
    end

    subgraph PERSISTENCE_ARTIFACT["Persistence & Storage Artifacts"]
        SQLSERVER_DB[("«database»<br/><b>Microsoft SQL Server</b><br/>(Managed via SSMS / Port 1433)")]:::store
        R2_BUCKET[("«cloud storage»<br/><b>Cloudflare R2 Bucket</b><br/>(Attachments & Exports)")]:::store
    end

    SPA_BUNDLE ==>|HTTP/2 REST - Bearer JWT| ASGI_APP
    SQLALCHEMY_LIB -->|ODBC Driver 18 - TCP Port 1433| SQLSERVER_DB
    HTTPX_LIB -->|S3 REST API| R2_BUCKET
```

---

#### 3.3.3. Package Specification & Build Structure

The mapping below outlines the functional allocation of the monorepo codebase across development subsystems:

| Subsystem / Package | Technology & Toolchain | Architectural Role & Build Output |
| :--- | :--- | :--- |
| **`frontend/`** | React 18, Vite, TypeScript, Tailwind CSS | Single Page Application (SPA). Compiles via `vite build` into static assets (`index.html`, minified JS/CSS chunks). Distributed via CDN. |
| **`backend/app/api/`** | FastAPI, Pydantic v2 | Presentation routers, request serialization, JWT authorization dependency guards. |
| **`backend/app/services/`** | Python 3.11 (Asyncio) | Pure application business logic (`TaskService`, `MessageSyncService`, `AuthService`). Never directly imports concrete infrastructure drivers. |
| **`backend/app/ports/`** | Python `abc.ABC` / `typing.Protocol` | Abstract boundary specifications defining contracts for database repositories, LLM engines, and chat sources. |
| **`backend/app/adapters/`** | SQLAlchemy (pyodbc/aioodbc), discord.py, google-genai, Telethon | Concrete driver implementations fulfilling port contracts. Swap-ready at runtime via the composition root (`main.py`). |
| **`backend/app/schemas/`** | Pydantic Models | Canonical request/response contracts ensuring end-to-end data integrity across network boundaries. |

---

### 3.4. PROCESS VIEW

The Process View captures the dynamic interactions and concurrency patterns between system components across primary use-case scenarios.

#### Scenario 1: Standard User Login (Username & Password Authentication)

This scenario captures the standard authentication flow where an existing user logs into the UniFlow system by providing their username and password. The flow highlights presentation-layer DTO schema validation, domain-level credential verification against stored password hashes, and stateless JWT token issuance.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Enter username & password, click "Sign In"
    ReactUI->>API: POST /api/auth/login { username, password }
    API->>API: Validate payload with LoginRequestDTO
    API->>AuthSvc: login_user(username, password)
    AuthSvc->>UserRepo: get_by_username(username)
    UserRepo->>DB: SELECT * FROM users WHERE username = ?
    DB-->>UserRepo: Return user record (or null)
    UserRepo-->>AuthSvc: UserEntity or None

    alt User not found OR Password verification fails
        AuthSvc->>AuthSvc: verify_password(password, hashed_password) -> Fail
        AuthSvc-->>API: Raise AuthenticationError("Invalid username or password")
        API-->>ReactUI: HTTP 401 Unauthorized { detail: "Invalid username or password" }
        ReactUI-->>User: Display error toast: "Invalid credentials. Please try again."
    else Credentials valid
        AuthSvc->>AuthSvc: verify_password(password, hashed_password) -> Success
        AuthSvc->>AuthSvc: generate_jwt_token(user_id, role)
        AuthSvc-->>API: TokenResponseDTO { access_token, token_type: "bearer", user_profile }
        API-->>ReactUI: HTTP 200 OK (JWT Token + Profile)
        ReactUI->>ReactUI: Store JWT in Zustand & Navigate to Kanban Workspace
    end
```

---

#### Scenario 2: User Registration (UC: Create a new account)

This scenario formalizes the user onboarding flow according to the use-case specification **UC: Create a new account (`uc:create_new_account`)**. It details input validation, password complexity verification, username uniqueness enforcement, cryptographic password hashing, and persistent storage.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Fill in username & password, click "Register"
    ReactUI->>API: POST /api/auth/register { username, password }
    API->>API: Validate payload with RegisterRequestDTO
    API->>AuthSvc: register_user(username, password)

    AuthSvc->>AuthSvc: validate_password_strength(password)
    alt Alternative 1: Password does not meet requirement
        AuthSvc-->>API: Raise WeakPasswordException("Password too weak")
        API-->>ReactUI: HTTP 400 Bad Request { detail: "Password does not meet complexity rules" }
        ReactUI-->>User: Notify error: "Password does not meet requirement" & Prompt to re-enter
    else Password meets requirement
        AuthSvc->>UserRepo: check_username_exists(username)
        UserRepo->>DB: SELECT 1 FROM users WHERE username = ?
        DB-->>UserRepo: Existing record found / null
        UserRepo-->>AuthSvc: bool exists

        alt Alternative 2: Username is already taken
            AuthSvc-->>API: Raise UserAlreadyExistsException("Username taken")
            API-->>ReactUI: HTTP 409 Conflict { detail: "Username is already taken" }
            ReactUI-->>User: Notify error: "Username is already taken" & Prompt to re-enter
        else Basic Flow: Username is available
            AuthSvc->>AuthSvc: hash_password(password) (bcrypt/argon2)
            AuthSvc->>UserRepo: create_user(username, hashed_password, role="MEMBER")
            UserRepo->>DB: INSERT INTO users (username, hashed_password, role) VALUES (...)
            DB-->>UserRepo: OK (user_id generated)
            UserRepo-->>AuthSvc: UserEntity (created)
            AuthSvc-->>API: UserResponseDTO { user_id, username, role, created_at }
            API-->>ReactUI: HTTP 201 Created { message: "Account created successfully" }
            ReactUI-->>User: Display registration success & Navigate to Login page
        end
    end
```

---

#### Scenario 3: Account Recovery & Password Reset (UC: Forget Password)

This scenario formalizes the account recovery and password reset workflow according to **UC: Forget password**. Existing users who have forgotten their credentials can securely reset their password by verifying account existence, satisfying password strength requirements, and updating their cryptographic hash in SQL Server:
1. **Account Identification & Verification:** The user submits their registered username. The FastAPI AuthRouter invokes `AuthService.verify_user_exists(username)`, which queries `SQLServerUserRepository` in SQL Server. If the user account does not exist (Alternative 1), the API responds with `HTTP 404 Not Found` (`"Account does not exist in database"`), prompting the user to re-enter a valid username.
2. **Password Validation & Update:** Upon successful account verification, the user inputs a new password. `AuthService` evaluates the password against strength requirements. If the password fails to meet complexity rules (Alternative 2), the API returns `HTTP 400 Bad Request` (`"Password does not meet requirement"`), and the user re-enters a compliant password.
3. **Hashing & Persistent Update (Basic Flow):** Once validated, `AuthService` hashes the new password with bcrypt/argon2 and instructs `SQLServerUserRepository` to execute an `UPDATE` on the `users` table in SQL Server. The system returns `HTTP 200 OK`, prompting the user to sign in with their new credentials.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1: User enters username to initiate recovery
    User->>ReactUI: Enter username in "Forgot Password" form & submit
    ReactUI->>API: POST /api/auth/forgot-password/verify-user { username }
    API->>AuthSvc: verify_user_exists(username)
    AuthSvc->>UserRepo: get_by_username(username)
    UserRepo->>DB: SELECT * FROM users WHERE username = ?
    DB-->>UserRepo: Return user record (or null)
    UserRepo-->>AuthSvc: UserEntity or None

    alt Alternative 1: Account does not exist in database
        AuthSvc-->>API: Raise UserNotFoundException("Account does not exist")
        API-->>ReactUI: HTTP 404 Not Found { detail: "Account does not exist in database" }
        ReactUI-->>User: Display error: "Account does not exist. Please re-enter username."
    else Basic Flow: Account exists in database
        AuthSvc-->>API: VerifyUserResponseDTO { exists: true, username }
        API-->>ReactUI: HTTP 200 OK (User Verified)
        ReactUI-->>User: Display "Set New Password" form
        
        %% Step 2: User provides new password
        User->>ReactUI: Enter new password & click "Reset Password"
        ReactUI->>API: POST /api/auth/reset-password { username, new_password }
        API->>AuthSvc: reset_password(username, new_password)
        
        AuthSvc->>AuthSvc: validate_password_strength(new_password)
        alt Alternative 2: New password does not meet requirement
            AuthSvc-->>API: Raise WeakPasswordException("Password does not meet requirement")
            API-->>ReactUI: HTTP 400 Bad Request { detail: "Password does not meet complexity rules" }
            ReactUI-->>User: Display error: "Password does not meet requirement. Please re-enter."
        else Password meets requirement
            AuthSvc->>AuthSvc: hash_password(new_password) (bcrypt/argon2)
            AuthSvc->>UserRepo: update_password(username, hashed_password)
            UserRepo->>DB: UPDATE users SET hashed_password = ? WHERE username = ?
            DB-->>UserRepo: OK (1 row updated)
            UserRepo-->>AuthSvc: True
            AuthSvc-->>API: ResetPasswordResponseDTO { message: "Password updated successfully" }
            API-->>ReactUI: HTTP 200 OK
            ReactUI-->>User: Display toast: "Password successfully changed" & Navigate to Login
        end
    end
```

---

#### Scenario 4: Project Creation & Channel Linking (UC: Add a Project)

This scenario formalizes the project provisioning and channel-binding workflow across Discord and Telegram platforms according to **UC: Add a Project**. To deliver a seamless and unified user experience across disparate messaging ecosystems (avoiding ad-hoc client-detection queries for Telegram Web vs. Desktop), the architecture employs a **Two-Way Pairing Code Handshake**:
1. **Web Initiation & Deep-Link Dispatch:** The Project Manager defines the project name and selects the target platform (Discord or Telegram). The backend pre-provisions the project with a `PENDING_LINK` status and generates a secure short-lived pairing code (e.g., `UF-8821`, TTL 15 minutes) alongside the platform-specific bot invite link:
   - **Discord:** Direct OAuth2 Bot Installation URL (`https://discord.com/oauth2/authorize?client_id=...&permissions=...&scope=bot%20applications.commands`).
   - **Telegram:** Universal Bot Invite Deep-Link (`https://t.me/uniflow1_bot?startgroup=true`), accompanied by fallback instructions to manually add `@uniflow1_bot` into the group.
2. **Channel Pairing Handshake:** Once the bot is invited into the target Discord channel or Telegram group, the manager dispatches the command `/link <pairing_code>` directly into the conversation. The bot captures the incoming message event, securely transmits the channel identity and pairing token to the UniFlow API, links the conversation context to the database, and automatically activates the project workspace on the manager's browser.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI ProjectRouter
    participant ProjectSvc as ProjectService
    participant BotAdapter as IChatSource (Discord/Telegram)
    participant Chat as Discord Server / Telegram Group
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1: Project Initialization on Web
    Manager->>ReactUI: Click "Add Project", input Name & select Platform (Discord/Telegram)
    ReactUI->>API: POST /api/projects/init { name, platform, manager_id }
    API->>ProjectSvc: initialize_project(name, platform, manager_id)
    
    ProjectSvc->>ProjectSvc: generate_pairing_code() (e.g., "UF-8821", TTL 15m)
    ProjectSvc->>ProjectSvc: build_invite_url(platform)
    Note over ProjectSvc: Discord: OAuth2 Bot URL<br/>Telegram: https://t.me/uniflow1_bot?startgroup=true

    ProjectSvc->>Repo: save_pending_project(name, platform, pairing_code, 'PENDING_LINK')
    Repo->>DB: INSERT INTO projects (name, platform, pairing_code, status) VALUES (...)
    DB-->>Repo: OK
    ProjectSvc-->>API: InitProjectResponseDTO { project_id, pairing_code, invite_url }
    API-->>ReactUI: HTTP 201 Created

    %% Step 2: User invites bot & enters pairing code
    ReactUI-->>Manager: Display Modal: [Invite Bot Button] + Command "/link UF-8821"
    Manager->>ReactUI: Click "Invite Bot" (Opens Discord OAuth or Telegram t.me link)
    Note over Manager,Chat: Manager authorizes bot into Discord Server<br/>or adds @uniflow1_bot into Telegram Group
    
    ReactUI->>API: GET /api/projects/{id}/status (Polling / WebSocket listener)
    
    Manager->>Chat: Send message: "/link UF-8821"
    Chat->>BotAdapter: on_message event (command: "/link UF-8821", channel_id, channel_name)
    
    %% Step 3: Bot Handshake with UniFlow Backend
    BotAdapter->>API: POST /api/projects/pair { pairing_code: "UF-8821", channel_id, channel_name, platform }
    API->>ProjectSvc: link_channel_to_project(pairing_code, channel_id, channel_name)
    
    ProjectSvc->>Repo: find_by_pairing_code("UF-8821")
    Repo->>DB: SELECT * FROM projects WHERE pairing_code = ? AND status = 'PENDING_LINK'
    DB-->>Repo: Return pending project (or None / expired)
    
    alt Valid Pairing Code & Within TTL
        ProjectSvc->>Repo: activate_project(project_id, channel_id, channel_name)
        Repo->>DB: UPDATE projects SET status='ACTIVE', channel_id=?, channel_name=?
        DB-->>Repo: OK
        ProjectSvc-->>API: PairingResultDTO(status='ACTIVE')
        API-->>BotAdapter: HTTP 200 OK (Project Linked)
        BotAdapter-->>Chat: Bot sends: "✅ Group successfully linked with project [Project Name] on UniFlow!"
        
        API-->>ReactUI: Push event / Polling returns { status: "ACTIVE", project_id }
        ReactUI-->>Manager: Alert: "Project connected successfully!"
        ReactUI->>ReactUI: Navigate to newly provisioned Kanban workspace
    else Invalid or Expired Pairing Code
        ProjectSvc-->>API: Raise InvalidPairingCodeException
        API-->>BotAdapter: HTTP 400 Bad Request
        BotAdapter-->>Chat: Bot sends: "❌ Invalid or expired pairing code. Please regenerate on UniFlow."
    end
```

---

#### Scenario 5: Intelligent Chat Summarization (UC: Intelligent Chat Summarization)

This scenario formalizes the conversational summarization workflow according to **UC: Intelligent Chat Summarization** and the data model defined in the Entity-Relationship Diagram (`ERD.png`). To eliminate redundant LLM token consumption and maintain chronological continuity, the system executes **Incremental Summarization**:
1. **Delta Window Resolution:** Instead of re-processing historical messages from scratch, the system inspects the `PROJECT` record in SQL Server to retrieve `latest_summarization_time` and `latest_summary`. It fetches only new messages posted after `latest_summarization_time` (or from project inception if no prior summary exists).
2. **Context-Aware Synthesis & Persistence:** If new messages exist, the LLM processes the message delta alongside the existing `latest_summary` context to synthesize an updated, cohesive summary. The system then persists the resulting summary and updates `latest_summarization_time = CURRENT_TIMESTAMP` and `latest_summary = new_summary` directly on the `PROJECT` record in SQL Server. If no new messages have arrived since the latest summary, the system immediately returns the cached `latest_summary` without incurring unnecessary LLM API calls.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Member
    participant ReactUI as React Frontend
    participant API as FastAPI ExtractionRouter
    participant Svc as AIExtractionService
    participant MsgSync as MessageSyncService
    participant ChatAdapter as IChatSource
    participant LLMAdapter as ILLMService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Click "Summarize Conversation" (or "Update Summary")
    ReactUI->>API: POST /api/projects/{project_id}/summarize
    API->>Svc: summarize_project_conversation(project_id)
    
    %% Step 1: Read Project State from DB (ERD: latest_summarization_time & latest_summary)
    Svc->>Repo: get_project_by_id(project_id)
    Repo->>DB: SELECT server_id, platform, latest_summarization_time, latest_summary FROM projects WHERE id = ?
    DB-->>Repo: Return project record
    Repo-->>Svc: ProjectEntity (with latest_summarization_time, latest_summary)

    %% Step 2: Fetch only incremental messages since latest_summarization_time
    Svc->>MsgSync: fetch_delta_messages(server_id, since=latest_summarization_time)
    MsgSync->>ChatAdapter: fetch_channel_messages(server_id, since=latest_summarization_time)
    ChatAdapter-->>MsgSync: Raw message history posted after checkpoint
    MsgSync-->>Svc: Cleaned & deduplicated new message delta

    alt No new messages found since latest_summarization_time
        Svc-->>API: SummaryResponseDTO { summary: project.latest_summary, is_new: false, last_synced: latest_summarization_time }
        API-->>ReactUI: HTTP 200 OK (Up-to-date)
        ReactUI-->>User: Display notification: "Conversation is up to date" & render current latest summary
    else New messages present (Delta > 0)
        %% Step 3: LLM Incremental Summarization
        Svc->>LLMAdapter: summarize_incremental(existing_summary=project.latest_summary, delta_messages=cleaned_corpus)
        alt LLM primary invocation succeeds (Gemini Flash)
            LLMAdapter-->>Svc: Updated Structured Summary (Key Decisions, Unresolved, Action Points)
        else LLM Rate Limit / Timeout
            Svc->>LLMAdapter: Fallback to local secondary model (Qwen 7B)
            LLMAdapter-->>Svc: Updated Structured Summary
        end

        %% Step 4: Update PROJECT record in SQL Server DB (ERD attributes)
        Svc->>Repo: update_project_summary(project_id, new_summary, updated_time=now())
        Repo->>DB: UPDATE projects SET latest_summary = ?, latest_summarization_time = CURRENT_TIMESTAMP WHERE id = ?
        DB-->>Repo: OK
        Svc-->>API: SummaryResponseDTO { summary: new_summary, is_new: true, latest_summarization_time: now() }
        API-->>ReactUI: HTTP 200 OK (Render updated Markdown Summary)
        ReactUI-->>User: Display refreshed structured summary card with updated timestamp
    end
```

---

#### Scenario 6: Automated Task Extraction & Two-Tier Approval (UC: Automatic Task & Deadline Extraction)

This scenario formalizes the automated task extraction and two-tier human-in-the-loop validation process according to **UC: Automatic Task & Deadline Extraction (UC 2.6)**. To prevent database pollution and unneeded write overhead from AI hallucinations, raw extracted candidates are held in **ephemeral client-side staging memory** rather than being prematurely written to the database:

1. **Message Retrieval & AI Task Extraction (Steps 1–3):** When the Project Manager clicks *"Fetch Messages & Extract Tasks"*, the backend (`MessageSyncService`) fetches recent unprocessed conversation messages from the connected platform (Discord/Telegram). The AI service (`AIExtractionService`) invokes `ILLMService` to extract candidate tasks, responsible assignees, contextual descriptions, due dates, and document references (if any). The resulting `CandidateTaskListDTO` is delivered directly to the frontend without database persistence and cached in ephemeral client-side state (Zustand store / `sessionStorage`).
2. **Manager Review & Tier 1 Approval (Steps 4–5):** The system presents the extracted candidates to the Project Manager within an interactive Staging Modal. The manager reviews, prunes hallucinated or irrelevant tasks, resolves any ambiguous assignments or deadlines, and clicks *"Approve & Dispatch"*. The frontend transmits the curated tasks via `POST /api/tasks/batch-dispatch`. The backend performs an atomic batch insert into SQL Server with `status = 'PENDING_MEMBER_ACCEPT'`.
3. **Member Review & Tier 2 Acceptance (Steps 6–8):** The system pushes an assignment notification and prompt to the assigned member. The member inspects the task details and clicks *"Accept Task"*. Upon member approval (`PATCH /api/tasks/{task_id}/accept`), the backend transitions the task status to `TODO`, and the confirmed task card formally surfaces on the interactive Kanban task board.

##### Alternative Flows (UC 2.6 Specification Sync):
- **Alternative 1 (Missing or ambiguous deadline/assignee in message):** At Step 3, if the LLM detects an actionable task but flags the due date or assignee as missing or ambiguous, the system annotates the candidate with ambiguity flags. The frontend highlights the missing/ambiguous fields with visual alert badges. The Project Manager manually designates the assignee from the member dropdown or selects a due date using the calendar picker, then proceeds to Step 5 (Approval & Dispatch).
- **Alternative 2 (No actionable tasks detected in message stream):** At Step 3, if the LLM pipeline identifies no actionable tasks or work items in the selected chat history, the backend returns an empty list (`tasks: []`). The frontend displays an informational message indicating that no tasks were found in the selected range, and the flow terminates cleanly without database persistence.
- **Alternative 3 (Manager does not approve task extraction):** At Step 4, if the Project Manager does not approve the extracted candidate tasks (e.g., poor extraction fidelity or inappropriate task proposals), the manager can either: (a) click the refresh button to re-trigger extraction with an adjusted timeframe or prompt parameters, or (b) discard the staged candidates entirely from client memory and manually create tasks via Manual Task Assignment (UC 2.7 / Scenario 7). In either case, unapproved candidates are never persisted to the database.
- **Alternative 4 (Member does not approve task assignment):** At Step 6, if the assigned member declines the task assignment (e.g., due to workload overload or scope mismatch), the member clicks *"Decline Task"* with an optional explanation. The frontend calls `PATCH /api/tasks/{task_id}/reject`. The system updates the task status to `'REJECTED'`, notifies the Project Manager with the member's feedback, and prompts the manager to review and reassign or adjust the task (continuing Step 6 in the basic flow).

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    actor Member as Assigned Member
    participant ReactUI as React Frontend (Zustand Store)
    participant API as FastAPI Router (Extraction / Task)
    participant Svc as AIExtractionService / TaskService
    participant MsgSync as MessageSyncService
    participant LLM as ILLMService
    participant TaskRepo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1 & 2: Trigger & Message Retrieval
    Manager->>ReactUI: Click "Fetch Messages & Extract Tasks"
    ReactUI->>API: POST /api/extract { channel_id }
    API->>Svc: extract_actionable_tasks(channel_id, manager_id)
    Svc->>MsgSync: get_unprocessed_messages(channel_id)
    MsgSync-->>Svc: Valid conversation messages

    %% Step 3: LLM Task Extraction & Alternative 2 Handling
    Svc->>LLM: extract_tasks(messages_text)
    
    alt Alternative 2: No actionable tasks detected in message stream
        LLM-->>Svc: No actionable tasks found (empty candidate list)
        Svc-->>API: CandidateTaskListDTO (tasks: [])
        API-->>ReactUI: HTTP 200 OK (tasks: [])
        ReactUI-->>Manager: Display informational alert: "No tasks were found"
        Note over Manager,ReactUI: Flow terminates cleanly without DB persistence
    else Tasks extracted (Candidate tasks available)
        LLM-->>Svc: Candidate tasks (Title, Description, Due Date, Assignee, Ambiguity Flags)
        Svc-->>API: CandidateTaskListDTO
        API-->>ReactUI: HTTP 200 OK (Extracted Candidates)
        ReactUI->>ReactUI: Store candidates in Zustand / sessionStorage
        ReactUI-->>Manager: Render Staging Modal with candidate tasks
    end

    %% Alternative 1: Missing or ambiguous deadline/assignee
    opt Alternative 1: Missing or ambiguous deadline or assignee detected
        ReactUI-->>Manager: Highlight missing/ambiguous fields with visual indicators
        Manager->>ReactUI: Manually select assignee from dropdown / pick date via calendar picker
        ReactUI->>ReactUI: Update candidate state in local staging store
    end

    %% Step 4 & 5: Tier 1 Approval (Manager Review)
    alt Alternative 3: Manager does not approve task extraction
        Manager->>ReactUI: Click "Refresh / Re-extract" OR "Discard Staged Tasks"
        ReactUI->>ReactUI: Clear client-side candidate cache
        Note over Manager,ReactUI: No batch dispatch sent and zero DB write overhead. Manager can switch to Scenario 7
    else Basic Flow Step 5: Manager approves assignment & dispatches
        Manager->>ReactUI: Click "Approve & Dispatch"
        ReactUI->>API: POST /api/tasks/batch-dispatch { approved_tasks }
        API->>Svc: dispatch_approved_tasks(approved_tasks)
        Svc->>TaskRepo: save_tasks(approved_tasks, status='PENDING_MEMBER_ACCEPT')
        TaskRepo->>DB: INSERT INTO tasks (title, due_date, assignee_id, status='PENDING_MEMBER_ACCEPT')
        DB-->>TaskRepo: OK
        Svc-->>API: BatchTaskResponseDTO
        API-->>ReactUI: HTTP 201 Created (Tasks Persisted)
        ReactUI->>ReactUI: Clear client-side candidate cache
    end

    %% Step 6, 7 & 8: Tier 2 Approval (Member Review & Acceptance)
    API-->>ReactUI: Push task assignment notification to assigned member
    ReactUI-->>Member: Display assignment prompt & task details (Step 6)

    alt Alternative 4: Member does not approve task assignment
        Member->>ReactUI: Click "Decline Task" (provide rejection reason)
        ReactUI->>API: PATCH /api/tasks/{task_id}/reject { reason }
        API->>Svc: member_reject_task(task_id, member_id, reason)
        Svc->>TaskRepo: update_task_status(task_id, 'REJECTED')
        TaskRepo->>DB: UPDATE tasks SET status='REJECTED' WHERE id=task_id
        DB-->>TaskRepo: OK
        API-->>ReactUI: HTTP 200 OK
        ReactUI-->>Manager: Notify Manager: Member declined task assignment
        Manager->>ReactUI: Review feedback & reassign task / adjust parameters (Re-enters Step 6)
    else Basic Flow Steps 7 and 8: Member approves task assignment
        Member->>ReactUI: Click "Accept Task" (Step 7: Member approve the task)
        ReactUI->>API: PATCH /api/tasks/{task_id}/accept
        API->>Svc: member_accept_task(task_id, member_id)
        Svc->>TaskRepo: update_task_status(task_id, 'TODO')
        TaskRepo->>DB: UPDATE tasks SET status='TODO' WHERE id=task_id
        DB-->>TaskRepo: OK
        API-->>ReactUI: HTTP 200 OK
        ReactUI->>ReactUI: Confirmed task card formally lands on Kanban "To Do" column
    end
```

---

#### Scenario 7: Manual Task Creation & Assignment (UC: Manual Task Assignment)

This scenario formalizes the direct task authoring and delegation process according to **UC: Manual Task Assignment** and the official relational database schema (`Documents/database`). Unlike automated extraction from chat corpora, this workflow allows the Project Manager to directly create project-level deliverables, configure deadlines, assign tasks to specific team members, and attach initial resources:
1. **Manager Authoring & Assignment (Basic Flow):** The Project Manager opens the task creation modal, enters the task details (description, due date, optional parent task link for subtasks, sprint or purpose alignment), designates the assigned member (`user_id`), and attaches initial resources (`Resource.link`). Note that according to the official database schema, `Task` records have a single comprehensive `description` attribute (no separate title or priority columns), with execution deadlines tracked via `due_date`, and assignment timestamps recorded via `assigned_time`.
2. **Project Management Role Authorization & Automated DB Triggers:** The backend verifies that the acting user holds the manager role for the targeted project by checking `Project.manager_id`. Upon verification, the task is persisted into the `Task` table in SQL Server (`personal = 0`, `status = 'to-do'`, `assigned_time = CURRENT_TIMESTAMP`, `user_id`, `project_id`, optional `parent_task_id`, `sprint_id`, `purpose_id`). Initial reference links are saved into the `Resource` table (`link`, `task_id`). After inserting a record into the `Task` table, a database trigger automatically triggers a following insertion into `Notification` (`project_id`, `task_id`, `content`, `date`). Subsequently, after inserting a record into `Notification`, another database trigger triggers an insertion into `Notification_User` (`notification_id`, `user_id`, `status = 'unread'`).
3. **Dual Execution Paths (Task Update Path vs. Notification Path):**
   - **Task Update Path (Manager / Creator):** The repository returns the persisted `TaskEntity` (with generated ID and resources) to `TaskService`. The API responds with `HTTP 201 Created` (`TaskResponseDTO`), and the Manager's frontend displays a success toast and updates the project Kanban board.
   - **Notification Path (Assigned Member):** The repository fetches the triggered notification record (`status = 'unread'`), and the backend dispatches a real-time assignment notification event to the assigned member. The member's interface displays an assignment toast and updates the unread badge in the Notification Drawer. When the member inspects the notification, the system calls `PATCH /api/notifications/{notification_id}/read` to update `Notification_User.status = 'read'` in SQL Server, and navigates to the assigned task card on the Kanban board.
4. **Member Delivery & Resource Management:** The assigned member views the new task card on the project Kanban board ('to-do' column) and can upload or modify attached reference resources (`Resource`) as work progresses.
- **Alternative 1 (Member attempts to edit core task metadata):** If an assigned member attempts to modify the task's core metadata (`description`, `due_date`, or assigned `user_id`), the system checks user permissions against `Project.manager_id`, enforces a read-only policy for core fields, and returns `HTTP 403 Forbidden` (`"Only managers can modify core task details"`).
- **Alternative 2 (Non-manager attempts to assign task - Immediate Frontend Block):** If a non-manager team member attempts to manually create a project-level deliverable (by selecting the "Project Deliverable" mode in the task modal), the flow is blocked immediately at the frontend. The UI checks user permissions against `Project.manager_id` (`isManagerOfTarget == false`), displays an announcement that this feature is only available to manager members, and deletes/hides all Project Deliverable form elements and submission controls. No API request is dispatched to the backend, and the flow exits immediately at the frontend.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager / Non-Manager Actor
    actor Member as Assigned Member
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    alt Alternative 2: Non-Manager attempts to access Project Deliverable (Immediate Frontend Block)
        Manager->>ReactUI: Non-manager member selects "Project Deliverable" mode
        ReactUI->>ReactUI: Check user role for target project (isManagerOfTarget == false)
        ReactUI-->>Manager: Display announcement: "This feature is only available to manager members" & remove all form elements
        Note over Manager,ReactUI: Flow is blocked immediately at the frontend and exits here (no backend request dispatched)
    else Basic Flow: Authorized Project Manager creates and assigns task
        Manager->>ReactUI: Fill in task details (description, due_date, user_id, resources, optional parent_task_id/sprint_id/purpose_id)
        Manager->>ReactUI: Click "Create & Assign Task"
        ReactUI->>API: POST /api/projects/{project_id}/tasks { description, due_date, user_id, resources, parent_task_id, sprint_id, purpose_id }
        API->>TaskSvc: create_manual_task(project_id, manager_id, task_dto)
        TaskSvc->>Repo: get_project(project_id)
        Repo->>DB: SELECT manager_id FROM Project WHERE id = ?
        DB-->>Repo: ProjectEntity (manager_id == manager_id)
        TaskSvc->>TaskSvc: verify_project_manager_role(project_id, manager_id) -> True
        
        %% Persist Task record conforming to official schema
        TaskSvc->>Repo: save_manual_task(project_id, task_dto, status='to-do', personal=0)
        Repo->>DB: INSERT INTO Task (project_id, user_id, description, due_date, assigned_time, status, personal, parent_task_id, sprint_id, purpose_id) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 'to-do', 0, ?, ?, ?)
        DB-->>Repo: OK (id generated)
        
        %% Persist associated Resource records (link, task_id)
        opt Initial resources attached
            Repo->>DB: INSERT INTO Resource (task_id, link) VALUES (id, link)
            DB-->>Repo: OK (resource_id generated)
        end

        %% Automated DB Triggers for Assignment Notification (Steps 24-27)
        DB->>DB: Trigger (AFTER INSERT on Task): Trigger following INSERT INTO Notification (project_id, task_id, content, date) VALUES (project_id, id, ?, CURRENT_TIMESTAMP)
        DB-->>DB: Notification record created (notification_id generated)
        DB->>DB: Trigger (AFTER INSERT on Notification): Trigger INSERT INTO Notification_User (notification_id, user_id, status) VALUES (notification_id, user_id, 'unread')
        DB-->>DB: Notification_User record created (status = 'unread')
        
        %% ========================================================
        %% PATH 1: Task Update Path (Response to Manager)
        %% ========================================================
        Repo-->>TaskSvc: TaskEntity (persisted with generated id & resources)
        TaskSvc-->>API: TaskResponseDTO
        API-->>ReactUI: HTTP 201 Created (Task Persisted)
        ReactUI-->>Manager: Display success toast & render new task on Kanban board
        
        %% ========================================================
        %% PATH 2: Notification Path (Delivery to Assigned Member)
        %% ========================================================
        Repo->>DB: SELECT n.id, n.content, n.date, nu.status FROM Notification n JOIN Notification_User nu ON n.id = nu.notification_id WHERE n.task_id = id AND nu.user_id = user_id
        DB-->>Repo: Return triggered notification record (status = 'unread')
        Repo-->>TaskSvc: NotificationEntity
        TaskSvc-->>API: Emit NotificationEvent(user_id, content)
        API-->>ReactUI: Push real-time assignment event to assigned member
        ReactUI-->>Member: Display assignment notification & update unread badge in Notification Drawer
        
        opt Member reads notification & inspects task
            Member->>ReactUI: Click notification / Open Notification Drawer
            ReactUI->>API: PATCH /api/notifications/{notification_id}/read
            API->>TaskSvc: mark_notification_as_read(notification_id, member_id)
            TaskSvc->>Repo: update_notification_status(notification_id, member_id, 'read')
            Repo->>DB: UPDATE Notification_User SET status = 'read' WHERE notification_id = ? AND user_id = ?
            DB-->>Repo: OK
            API-->>ReactUI: HTTP 200 OK (status = 'read')
            ReactUI-->>Member: Clear unread badge & focus assigned task card in "To Do" column
        end
        
        %% Step 5 / Alternative 1: Resource modification vs Core Metadata restriction
        alt Member manages attached resources (Allowed)
            Member->>ReactUI: Attach reference resource link
            ReactUI->>API: POST /api/tasks/{task_id}/resources { link }
            API->>TaskSvc: add_task_resource(task_id, member_id, resource_dto)
            TaskSvc->>Repo: save_resource(task_id, link)
            Repo->>DB: INSERT INTO Resource (task_id, link) VALUES (?, ?)
            DB-->>Repo: OK (id generated)
            API-->>ReactUI: HTTP 201 Created (Resource added)
            ReactUI-->>Member: Updated resources rendered on task modal
        else Alternative 1: Member attempts to edit core task metadata (Restricted)
            Member->>ReactUI: Attempt to modify task description or due date
            ReactUI->>API: PATCH /api/tasks/{task_id} { description: "New Description" }
            API->>TaskSvc: update_task_metadata(task_id, member_id, metadata_dto)
            TaskSvc->>TaskSvc: verify_project_manager_role(project_id, member_id) -> False
            TaskSvc-->>API: Raise PermissionDeniedException("Only managers can modify core task details")
            API-->>ReactUI: HTTP 403 Forbidden { detail: "Only managers can modify core task details" }
            ReactUI-->>Member: Enforce read-only state & display notice: "Only manager can modify core task details"
        end
    end
```

---

#### Scenario 8: Personal Task Creation (UC: Personal Task Creation)

This scenario formalizes the private task creation workflow according to **UC: Personal Task Creation** and clarified domain requirements. All authenticated users—both Project Managers and Team Members—have full authorization to create private personal tasks to organize their individual workload, sub-items, and private checklists:
1. **Private Task Initialization:** An authenticated user (whether manager or non-manager member) navigates to their personal task section and inputs the task title, description, due date, and private notes.
2. **Isolated Database Persistence (`is_personal = 1`):** The backend assigns ownership strictly to the creating user (`assignee_id = user_id`, `created_by = user_id`, `is_personal = 1`, `status = 'TODO'`) and persists the record into the `tasks` table in SQL Server.
3. **Zero Broadcast & Evaluation Metric Exclusion:** To preserve individual privacy and team metric integrity:
   - **Zero Notification Broadcast:** The system explicitly suppresses any real-time WebSocket or chat webhook broadcasts. Other team members receive no alerts or updates.
   - **Metric Exclusion:** Personal tasks are strictly excluded from team-wide project metrics, sprint velocity calculations, and automated progress evaluation reports via a mandatory query predicate (`WHERE is_personal = 0`). The task appears exclusively on the author's private personal tasks dashboard.

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Manager or Member)
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Navigate to Personal Workspace & click "Add Personal Task"
    User->>ReactUI: Fill in task details (title, description, due_date, private_notes)
    ReactUI->>API: POST /api/tasks/personal { project_id, title, description, due_date, notes }
    API->>TaskSvc: create_personal_task(user_id=jwt.sub, project_id, dto)
    
    %% Domain logic: assign to user and enforce privacy flags
    TaskSvc->>TaskSvc: construct_personal_task_entity(user_id, dto, is_personal=True)
    TaskSvc->>Repo: save_personal_task(task_entity)
    Repo->>DB: INSERT INTO tasks (project_id, title, description, due_date, assignee_id, created_by, is_personal, status) VALUES (?, ?, ?, ?, user_id, user_id, 1, 'TODO')
    DB-->>Repo: OK (task_id generated)
    Repo-->>TaskSvc: TaskEntity (saved)
    
    %% Explicit Zero-Broadcast Rule: No external webhooks or team notifications emitted
    Note over TaskSvc: Explicit Policy: Suppress team notifications.<br/>Excluded from project metrics (is_personal = 1).
    
    TaskSvc-->>API: PersonalTaskResponseDTO { id, title, due_date, is_personal: true }
    API-->>ReactUI: HTTP 201 Created
    ReactUI->>ReactUI: Render personal task card in user's private view
    ReactUI-->>User: Display success toast: "Personal task added to your private workspace"
    
    %% Metric verification note
    Note over DB,ReactUI: All sprint velocity & project evaluation queries<br/>strictly filter: WHERE is_personal = 0
```

---

#### Scenario 9: Interactive Task Board & Rework Management (UC: Interactive Task Board & Rework Management)

```mermaid
sequenceDiagram
    autonumber
    actor Member as Assigned Member
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Member submits for review
    Member->>ReactUI: Drag card from "On Going" to "In Review"
    ReactUI->>API: PATCH /api/tasks/{id}/status { status: 'IN_REVIEW' }
    API->>TaskSvc: move_task_status(task_id, 'IN_REVIEW', member_id)
    TaskSvc->>Repo: update_task_status(task_id, 'IN_REVIEW')
    Repo->>DB: UPDATE tasks SET status='IN_REVIEW'
    DB-->>Repo: OK
    TaskSvc-->>API: TaskEntity
    API-->>ReactUI: HTTP 200 OK
    ReactUI-->>Manager: Trigger review notification: "Deliverable Ready for Review"

    %% Manager evaluation
    Manager->>ReactUI: Open task detail in "In Review" column to inspect deliverable
    alt Outcome A: Deliverable Approved
        Manager->>ReactUI: Click "Approve Completion"
        ReactUI->>API: PATCH /api/tasks/{id}/status { status: 'DONE' }
        API->>TaskSvc: complete_task(task_id, manager_id)
        TaskSvc->>Repo: update_task_status(task_id, 'DONE')
        TaskSvc->>TaskSvc: recalculate_project_velocity(project_id)
        Repo->>DB: UPDATE tasks SET status='DONE'
        DB-->>Repo: OK
        API-->>ReactUI: HTTP 200 OK (Updated Velocity)
        ReactUI->>ReactUI: Task card moves to "Done", project progress increments
    else Outcome B: Deliverable Rejected (Rework Requested via Parent-Child)
        Manager->>ReactUI: Enter feedback notes & Click "Request Rework"
        ReactUI->>API: POST /api/tasks/{id}/rework { feedback, rework_deadline }
        API->>TaskSvc: request_rework(parent_task_id, feedback, rework_deadline)
        TaskSvc->>Repo: create_child_rework_task(parent_task_id, feedback)
        Repo->>DB: INSERT INTO tasks (parent_id=old_id, status='TODO', title='[Rework] ...')
        Repo->>DB: UPDATE tasks SET status='ON_GOING' WHERE id=parent_task_id
        DB-->>Repo: OK
        API-->>ReactUI: HTTP 201 Created (Child Task)
        ReactUI-->>Member: Alert: "Task returned with requested modifications"
        ReactUI->>ReactUI: Child rework task appears in "To Do" tied to parent
    end
```

---

#### Scenario 10: Auto-Sprint Division (UC: Auto-Sprint Division)

This scenario formalizes the automated sprint allocation workflow according to **UC: Auto-Sprint Division**. When a project backlog contains unassigned tasks, the Project Manager can leverage the integrated LLM to automatically divide and schedule tasks into coherent sprints based on estimated workloads, dependencies, and project timeline parameters:
1. **Backlog Inspection:** The manager requests automated sprint division via the web workspace. The backend queries SQL Server for all project tasks that have not yet been assigned to any sprint (`sprint_id IS NULL`).
2. **AI-Driven Partitioning & Assignment:** The backend passes the unassigned backlog corpus and timeline constraints into `ILLMService`. The model groups tasks into sensible sprint increments. The backend writes the sprint allocations atomically into SQL Server (`INSERT INTO sprints` and `UPDATE tasks SET sprint_id = ...`) and returns the partitioned structure directly to the Kanban board without triggering report generation.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI ProjectRouter
    participant Svc as ProjectService
    participant LLM as ILLMService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    Manager->>ReactUI: Click "Auto-Divide Tasks into Sprints"
    ReactUI->>API: POST /api/projects/{project_id}/auto-sprint
    API->>Svc: auto_partition_sprints(project_id)
    
    %% Step 1: Fetch unassigned backlog tasks
    Svc->>Repo: get_backlog_tasks(project_id)
    Repo->>DB: SELECT * FROM tasks WHERE project_id = ? AND sprint_id IS NULL
    DB-->>Repo: Return unassigned backlog tasks
    Repo-->>Svc: Backlog task list
    
    alt No backlog tasks available
        Svc-->>API: EmptyBacklogException
        API-->>ReactUI: HTTP 400 Bad Request { detail: "No unassigned backlog tasks found" }
        ReactUI-->>Manager: Display notification: "All tasks are already allocated to sprints"
    else Backlog tasks present
        %% Step 2: AI Partitioning
        Svc->>LLM: partition_sprints(backlog_tasks, timeline_constraints)
        LLM-->>Svc: Proposed partitions (Sprint 1: [Task A, B], Sprint 2: [Task C, D])
        
        %% Step 3: Batch persist sprints and update tasks
        Svc->>Repo: batch_assign_sprints(project_id, sprint_allocations)
        Repo->>DB: INSERT INTO sprints (...) & UPDATE tasks SET sprint_id = ...
        DB-->>Repo: OK
        Svc-->>API: SprintPartitionResponseDTO { sprints, assigned_task_count }
        API-->>ReactUI: HTTP 200 OK (Render partitioned sprints on Kanban)
        ReactUI-->>Manager: Display success notification and refresh sprint columns on Kanban board
    end
```

---

#### Scenario 11: Automated Report Generation & Export (UC: Automated Report Generation)

This scenario formalizes the progress report generation and export workflow according to **UC: Automated Report Generation**. Users can configure customized project progress reports across multiple analytical modules and export them into industry-standard document formats without altering live workspace state:
1. **Module & Parameter Selection:** The user navigates to the Report Generation section and selects desired analytical modules (such as **Sprint Velocity**, **Quality & Rework Audit**, **Team Capability**, and **Inactivity & Risk**) along with the target file format (`.tex` LaTeX, `.md` Markdown, or `.csv`).
2. **Aggregation & File Compilation:** The backend queries SQL Server to aggregate task completion rates, rework history, and sprint velocity metrics. If sufficient activity data exists, the backend compiles the formatted report document and uploads it to Cloudflare R2 object storage, returning a pre-signed download URL that triggers an automatic browser download.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Member
    participant ReactUI as React Frontend
    participant API as FastAPI ReportRouter
    participant Svc as ProjectService
    participant Storage as IStorageService (Cloudflare R2)
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Select report modules (Velocity, Rework, Capability) & Format (.tex / .md / .csv)
    User->>ReactUI: Click "Generate & Export Report"
    ReactUI->>API: POST /api/reports/generate { project_id, modules, format }
    API->>Svc: generate_progress_report(project_id, modules, format)
    
    %% Step 1: Metric Aggregation from Database
    Svc->>Repo: aggregate_project_metrics(project_id, modules)
    Repo->>DB: SELECT tasks, rework_history, sprint_velocity FROM tasks WHERE project_id = ?
    DB-->>Repo: Return activity metrics
    Repo-->>Svc: Aggregated metrics data
    
    alt Insufficient activity data for selected scope
        Svc-->>API: InsufficientDataException
        API-->>ReactUI: HTTP 400 Bad Request { detail: "Insufficient project data for selected scope" }
        ReactUI-->>User: Prompt to adjust timeframe or sprint parameters
    else Sufficient data present
        %% Step 2: Document Compilation & Storage Upload
        Svc->>Svc: compile_report_file(metrics, format)
        Svc->>Storage: upload_file(report_bytes, filename)
        Storage-->>Svc: Return pre-signed download URL (Cloudflare R2)
        Svc-->>API: ReportResponseDTO { download_url, filename, generated_at }
        API-->>ReactUI: HTTP 200 OK (Trigger browser download)
        ReactUI-->>User: Automatically trigger file download & display report summary card
    end
```

---

### 3.5. LOGICAL VIEW

The Logical View represents the conceptual foundation of the software system, formalizing object-oriented domain models, entity state representations, and clean architectural boundaries. By applying the **Hexagonal Lite (Ports & Adapters)** architectural pattern, this view illustrates how core application business logic is rigorously isolated from external databases, messaging platforms, and third-party AI APIs through abstract interfaces and dependency inversion.

#### 3.5.1. Logical Layered Architecture (Hexagonal Lite)

```mermaid
flowchart TB
    %% STYLING
    classDef client fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0F172A;
    classDef pres fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#0F172A;
    classDef app fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#0F172A;
    classDef ports fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,stroke-dasharray: 5 5,color:#0F172A;
    classDef infra fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#0F172A;
    classDef ext fill:#F1F5F9,stroke:#64748B,stroke-width:2px,color:#334155;

    %% CLIENT LAYER
    subgraph CLIENT["1. CLIENT-SIDE LAYER (React Web SPA)"]
        direction LR
        UI_VIEWS["React Views & Components<br/>- KanbanBoardView<br/>- TaskDetailModal<br/>- MessageExtractionView<br/>- AISettingsModal (BYO-LLM)<br/>- DiscordLoginButton<br/>- TelegramLoginWidget"]:::client
        STATE_STORE["State Store<br/>- Zustand (Auth Token, User, UI State)<br/>- TanStack Query (Server Cache)"]:::client
        API_CLIENT["API Client<br/>- Axios HTTP Service (JWT Bearer)"]:::client
        
        UI_VIEWS <-->|State Bindings| STATE_STORE
        STATE_STORE <-->|Async Requests| API_CLIENT
    end

    API_CLIENT ==>|RESTful JSON Requests| PRESENTATION

    %% SERVER LAYER
    subgraph SERVER["SERVER-SIDE LAYER (FastAPI Core)"]
        
        %% PRESENTATION LAYER
        subgraph PRESENTATION["2. PRESENTATION LAYER (Web API Routers)"]
            ROUTERS["FastAPI API Routers<br/>- AuthRouter (/api/auth/login, /api/auth/register, /api/auth/forgot-password, /api/auth/reset-password)<br/>- ProjectRouter (/api/projects, /api/projects/{id}/summarize, /api/projects/{id}/auto-sprint)<br/>- TaskRouter (/api/tasks, /api/projects/{id}/tasks, /api/tasks/personal, /api/tasks/{id}/status, /api/tasks/{id}/rework)<br/>- ExtractionRouter (/api/extract)<br/>- ReportRouter (/api/reports/generate)<br/>- SettingsRouter (/api/settings)"]:::pres
        end

        %% APPLICATION / SERVICE LAYER
        subgraph APPLICATION["3. APPLICATION & SERVICE LAYER (Core Business Domain)"]
            direction TB
            SERVICES["Domain Services<br/>- AuthService<br/>- ProjectService<br/>- TaskService<br/>- AIExtractionService<br/>- MessageSyncService<br/>- LLMFactory"]:::app
            
            subgraph PORTS["Ports (Abstract Interfaces - Python ABC)"]
                PORT_AUTH["<< Port >> IAuthService"]:::ports
                PORT_REPO["<< Port >> ITaskRepository"]:::ports
                PORT_USER["<< Port >> IUserRepository"]:::ports
                PORT_CHAT["<< Port >> IChatSource"]:::ports
                PORT_AI["<< Port >> ILLMService"]:::ports
                PORT_STORAGE["<< Port >> IStorageService"]:::ports
            end

            SERVICES -->|Depends on| PORT_AUTH
            SERVICES -->|Depends on| PORT_REPO
            SERVICES -->|Depends on| PORT_USER
            SERVICES -->|Depends on| PORT_CHAT
            SERVICES -->|Depends on| PORT_AI
            SERVICES -->|Depends on| PORT_STORAGE
        end

        ROUTERS -->|Calls| SERVICES

        %% INFRASTRUCTURE & ADAPTERS
        subgraph INFRASTRUCTURE["4. INFRASTRUCTURE & ADAPTERS LAYER (External Drivers)"]
            direction TB
            
            subgraph AUTH_ADAPTERS["Auth Adapters (Multi-Provider)"]
                ADAPT_DISCORD_AUTH["DiscordOAuth2Adapter"]:::infra
                ADAPT_TELEGRAM_AUTH["TelegramAuthAdapter"]:::infra
            end

            subgraph DB_ADAPTERS["Persistence Adapters"]
                ADAPT_SQLSERVER["SQLServerTaskRepository"]:::infra
                ADAPT_SQLSERVER_USER["SQLServerUserRepository"]:::infra
            end

            subgraph CHAT_ADAPTERS["Chat Adapters"]
                ADAPT_DISCORD["DiscordBotAdapter (PA3 Active)"]:::infra
                ADAPT_TELEGRAM["TelegramAdapter (PA4 Stub)"]:::infra
            end

            subgraph AI_ADAPTERS["AI & LLM Adapters"]
                ADAPT_GEMINI["GeminiAPIAdapter (Primary)"]:::infra
                ADAPT_QWEN["QwenLocalAdapter (Offline)"]:::infra
                ADAPT_AIFIT["AIFITHCMUSAdapter (Waiting)"]:::infra
                ADAPT_CUSTOM["CustomOpenAIAdapter (BYO-LLM)"]:::infra
            end

            subgraph STORAGE_ADAPTERS["Storage Adapters"]
                ADAPT_R2["CloudflareR2Adapter"]:::infra
            end
        end

        %% DEPENDENCY INVERSION (DIP)
        ADAPT_DISCORD_AUTH -.->|implements| PORT_AUTH
        ADAPT_TELEGRAM_AUTH -.->|implements| PORT_AUTH
        ADAPT_SQLSERVER -.->|implements| PORT_REPO
        ADAPT_SQLSERVER_USER -.->|implements| PORT_USER
        ADAPT_DISCORD -.->|implements| PORT_CHAT
        ADAPT_TELEGRAM -.->|implements| PORT_CHAT
        ADAPT_GEMINI -.->|implements| PORT_AI
        ADAPT_QWEN -.->|implements| PORT_AI
        ADAPT_AIFIT -.->|implements| PORT_AI
        ADAPT_CUSTOM -.->|implements| PORT_AI
        ADAPT_R2 -.->|implements| PORT_STORAGE
    end

    %% EXTERNAL SYSTEMS
    subgraph EXTERNAL["EXTERNAL SERVICES"]
        EXT_DISCORD_AUTH["Discord OAuth2 Server"]:::ext
        EXT_TELEGRAM_AUTH["Telegram Login Gateway / Bot"]:::ext
        EXT_SQLSERVER[("Microsoft SQL Server<br/>(Managed via SSMS)")]:::ext
        EXT_DISCORD["Discord API / Gateway"]:::ext
        EXT_GEMINI["Google Gemini API Cloud"]:::ext
        EXT_OLLAMA["Local Ollama Service"]:::ext
        EXT_R2[("Cloudflare R2 Bucket")]:::ext
    end

    ADAPT_DISCORD_AUTH <--> EXT_DISCORD_AUTH
    ADAPT_TELEGRAM_AUTH <--> EXT_TELEGRAM_AUTH
    ADAPT_SQLSERVER <--> EXT_SQLSERVER
    ADAPT_SQLSERVER_USER <--> EXT_SQLSERVER
    ADAPT_DISCORD <--> EXT_DISCORD
    ADAPT_GEMINI <--> EXT_GEMINI
    ADAPT_CUSTOM <--> EXT_OLLAMA
    ADAPT_R2 <--> EXT_R2
```

---

#### 3.5.2. Core Domain Class Diagram (UML Representation)

```mermaid
classDiagram
    %% ================= PORTS (INTERFACES) =================
    class IAuthService {
        <<interface>>
        +get_authorization_url() str
        +authenticate_user(payload: dict) UserProfileDTO
    }

    class ITaskRepository {
        <<interface>>
        +save_task(task: TaskEntity) TaskEntity
        +save_personal_task(task: TaskEntity) TaskEntity
        +get_tasks_by_project(project_id: str) List~TaskEntity~
        +get_personal_tasks(user_id: str, project_id: str) List~TaskEntity~
        +update_task_status(task_id: str, new_status: str) TaskEntity
        +delete_task(task_id: str) bool
    }

    class IUserRepository {
        <<interface>>
        +get_by_username(username: str) Optional~UserEntity~
        +create_user(user: UserEntity) UserEntity
        +get_by_id(user_id: str) Optional~UserEntity~
        +update_password(username: str, hashed_password: str) bool
    }

    class IChatSource {
        <<interface>>
        +fetch_channel_messages(channel_id: str, limit: int) List~MessageDTO~
        +verify_channel_access(channel_id: str) bool
    }

    class ILLMService {
        <<interface>>
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +test_connection() bool
    }

    class IStorageService {
        <<interface>>
        +upload_file(file_bytes: bytes, file_name: str) str
        +get_file_url(file_key: str) str
    }

    %% ================= ADAPTERS (IMPLEMENTATIONS) =================
    class DiscordOAuth2Adapter {
        -client_id: str
        -client_secret: str
        -redirect_uri: str
        +get_authorization_url() str
        +authenticate_user(payload: dict) UserProfileDTO
        -exchange_code_for_token(code: str) str
    }

    class TelegramAuthAdapter {
        -bot_token: str
        +get_authorization_url() str
        +authenticate_user(payload: dict) UserProfileDTO
        -verify_telegram_hash(auth_data: dict) bool
    }

    class SQLServerTaskRepository {
        -db_session: Session
        +save_task(task: TaskEntity) TaskEntity
        +save_personal_task(task: TaskEntity) TaskEntity
        +get_tasks_by_project(project_id: str) List~TaskEntity~
        +get_personal_tasks(user_id: str, project_id: str) List~TaskEntity~
        +update_task_status(task_id: str, new_status: str) TaskEntity
        +delete_task(task_id: str) bool
    }

    class SQLServerUserRepository {
        -db_session: Session
        +get_by_username(username: str) Optional~UserEntity~
        +create_user(user: UserEntity) UserEntity
        +get_by_id(user_id: str) Optional~UserEntity~
        +update_password(username: str, hashed_password: str) bool
    }

    class DiscordBotAdapter {
        -bot_token: str
        +fetch_channel_messages(channel_id: str, limit: int) List~MessageDTO~
        +verify_channel_access(channel_id: str) bool
    }

    class GeminiAPIAdapter {
        -api_key: str
        -model_name: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +test_connection() bool
    }

    class CustomOpenAIAdapter {
        -base_url: str
        -api_key: str
        -model_name: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +test_connection() bool
    }

    class QwenLocalAdapter {
        -ollama_endpoint: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +test_connection() bool
    }

    %% Realization (Adapters implement Ports)
    IAuthService <|.. DiscordOAuth2Adapter
    IAuthService <|.. TelegramAuthAdapter
    ITaskRepository <|.. SQLServerTaskRepository
    IUserRepository <|.. SQLServerUserRepository
    IChatSource <|.. DiscordBotAdapter
    ILLMService <|.. GeminiAPIAdapter
    ILLMService <|.. CustomOpenAIAdapter
    ILLMService <|.. QwenLocalAdapter
    IStorageService <|.. CloudflareR2Adapter

    %% ================= DOMAIN SERVICES =================
    class AuthService {
        -discord_auth: IAuthService
        -telegram_auth: IAuthService
        -user_repo: IUserRepository
        +register_user(username: str, password: str) UserEntity
        +login_user(username: str, password: str) TokenResponseDTO
        +verify_user_exists(username: str) bool
        +reset_password(username: str, new_password: str) bool
        +login_with_discord(code: str) AuthTokenDTO
        +login_with_telegram(auth_data: dict) AuthTokenDTO
        +generate_jwt(user_id: str) str
    }

    class TaskService {
        -task_repo: ITaskRepository
        +create_task(dto: CreateTaskDTO) TaskEntity
        +create_manual_task(project_id: str, manager_id: str, dto: CreateManualTaskDTO) TaskEntity
        +create_personal_task(user_id: str, project_id: str, dto: CreatePersonalTaskDTO) TaskEntity
        +dispatch_approved_tasks(tasks: List~CreateTaskDTO~) List~TaskEntity~
        +move_task(task_id: str, status: str) TaskEntity
        +get_board_tasks(project_id: str) BoardDTO
    }

    class ProjectService {
        -task_repo: ITaskRepository
        +initialize_project(name: str, platform: str, manager_id: str) ProjectDTO
        +link_channel_to_project(pairing_code: str, channel_id: str, channel_name: str) ProjectDTO
        +auto_partition_sprints(project_id: str) List~SprintDTO~
        +generate_progress_report(project_id: str, format: str) ReportDTO
    }

    class MessageSyncService {
        -chat_sources: List~IChatSource~
        +sync_messages(source_type: str, channel_id: str, limit: int) List~MessageDTO~
        +filter_noise_and_deduplicate(messages: List~MessageDTO~) List~MessageDTO~
    }

    class AIExtractionService {
        -chat_source: IChatSource
        -llm_factory: LLMFactory
        -task_repo: ITaskRepository
        +extract_from_channel(channel_id: str, user_id: str) List~TaskEntity~
    }

    class LLMFactory {
        +get_adapter(user_settings: UserSettings) ILLMService
    }

    %% Service Dependencies on Ports
    AuthService --> IAuthService
    AuthService --> IUserRepository
    TaskService --> ITaskRepository
    ProjectService --> ITaskRepository
    ProjectService --> ILLMService
    ProjectService --> IStorageService
    MessageSyncService --> IChatSource
    AIExtractionService --> IChatSource
    AIExtractionService --> ILLMService
    AIExtractionService --> ITaskRepository
    AIExtractionService --> LLMFactory
    LLMFactory ..> ILLMService

    %% ================= DOMAIN ENTITIES =================
    class TaskEntity {
        +id: str
        +project_id: str
        +parent_id: Optional~str~
        +title: str
        +description: str
        +status: str
        +priority: str
        +due_date: datetime
        +assignee_id: str
        +created_by: str
        +is_personal: bool
        +source_message_id: Optional~str~
    }

    class UserEntity {
        +id: str
        +discord_id: Optional~str~
        +telegram_id: Optional~str~
        +username: str
        +avatar_url: str
    }

    class ProjectEntity {
        +id: str
        +name: str
        +manager_id: str
        +server_id: str
        +platform: str
        +latest_summarization_time: Optional~datetime~
        +latest_summary: Optional~str~
    }

    TaskService ..> TaskEntity
    ProjectService ..> ProjectEntity
    AIExtractionService ..> ProjectEntity
    SQLServerTaskRepository ..> TaskEntity
    SQLServerTaskRepository ..> ProjectEntity
    SQLServerUserRepository ..> UserEntity
    AuthService ..> UserEntity
```

=======
# SOFTWARE ARCHITECTURE DOCUMENT (SAD)
## PROJECT: UNIFLOW – INTEGRATED TASK & CONVERSATION MANAGEMENT PLATFORM

**Course:** CS300 – Introduction to Software Engineering  
**Institution:** Faculty of Information Technology, University of Science, VNU-HCM (HCMUS)  
**Class:** 24A01 | **Team:** 03  
**Primary Architecture Pattern:** Pragmatic Layered Architecture with Ports & Adapters (Hexagonal Lite)  
**Document Version:** 2.0 (English Edition – Standardized for Milestone PA2 & PA3)  

---

## 1. ARCHITECTURAL OVERVIEW & QUALITY ATTRIBUTES

### 1.1. Executive Summary & Context
UniFlow is an integrated conversation and project task management platform designed to eliminate communication fragmentation across messaging channels (specifically Discord and Telegram). In modern development workflows, essential task allocations, deadlines, and project agreements frequently become buried in lengthy chat histories. 

UniFlow bridges this gap by automatically gathering conversational data via authorized webhooks and bot integrations, applying Large Language Models (LLMs) to extract actionable tasks, and synchronizing them into an interactive four-column Kanban workflow board.

### 1.2. Key Quality Attributes & Architectural Drivers
1. **Maintainability & High Cohesion:**
   - Strict separation of concerns across the Client (React SPA), Presentation (FastAPI REST Controllers), Core Application/Domain Services, and Infrastructure Drivers.
   - Elimination of circular dependencies and fat controllers.
2. **Extensibility & Decoupling via Dependency Inversion (Ports & Adapters):**
   - **Database Independence & Enterprise Persistence:** Encapsulation of database interactions via repository adapters conforming to `ITaskRepository` and `IUserRepository`, backed by Microsoft SQL Server (managed via SQL Server Management Studio - SSMS) using SQLAlchemy ORM and ODBC drivers without coupling domain logic to SQL Server specifics.
   - **Multi-Provider Messaging:** Unified `IChatSource` port allows integrating Discord as the primary active driver for PA3, with Telegram ready as an adapter stub for PA4.
   - **AI Provider Agnosticism:** Unified `ILLMService` port supports Google Gemini Flash as the primary online engine, local Qwen2.5-7B as an offline fallback, and an on-premise port for the HCMUS AI-FIT lab server.
3. **Data Privacy & Zero-Data Retention (BYO-LLM):**
   - First-class support for **Bring Your Own LLM (BYO-LLM)**: Users can configure private local endpoints (e.g., Ollama or LM Studio at `http://localhost:11434/v1`) via an OpenAI-compatible adapter. Sensitive workplace conversations are processed entirely on-device without reaching external third-party cloud servers.
4. **Multi-Channel Authentication:**
   - Dual identity federation supporting **Discord OAuth2** (Authorization Code Grant) and the **Telegram Login Widget** (HMAC-SHA256 signature verification), standardizing credentials into secure JSON Web Tokens (JWT).

---

## 2. OFFICIAL TECHNOLOGY STACK

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        UNIFLOW TECHNOLOGY STACK                        │
├────────────────────────────────────────────────────────────────────────┤
│ • Frontend Framework   : React 18+ (Vite, TypeScript)                  │
│ • UI & Styling         : Tailwind CSS, Shadcn/ui (Radix), Lucide Icons │
│ • Kanban Drag & Drop   : @hello-pangea/dnd (Cross-column DnD Engine)   │
│ • Client State & Cache : Zustand (Client Store) + TanStack Query       │
│ • Backend Framework    : Python 3.11+ with FastAPI (Uvicorn ASGI)      │
│ • Data Validation      : Pydantic v2 (Strict Schema DTOs)              │
│ • Authentication       : Discord OAuth2 + Telegram Widget + Bearer JWT │
│ • Database (DBMS)      : Microsoft SQL Server (Managed via SSMS)       │
│ • Database Driver / ORM: SQLAlchemy v2 + pyodbc / aioodbc (ODBC 18)    │
│ • Object Storage       : Cloudflare R2 (S3-compatible, Zero-Egress)    │
│ • Messaging Adapters   : Discord Bot API (discord.py), Telegram Port   │
│ • AI Extraction Engine :                                               │
│     - Primary Engine   : Google Gemini 1.5/2.0 Flash API (Cloud)       │
│     - Offline Fallback : Qwen2.5-7B (Local Ollama Engine)              │
│     - Lab On-Premise   : AI-FIT Server (HCMUS Campus Network)          │
│     - BYO-LLM Adapter  : Custom OpenAI-compatible Local Endpoint       │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. RUP 4+1 ARCHITECTURAL VIEW MODEL

To help developers, stakeholders, and evaluators progressively understand the UniFlow system architecture—from the simplest, most concrete views to the deepest internal domain abstractions—this document organizes the RUP 4+1 Architectural Views in order of **increasing complexity**:

```mermaid
flowchart LR
    V1["3.1. Use-Case View (+1)<br/>(User Goals & Scenarios)"] 
    --> V2["3.2. Physical View<br/>(Infrastructure & Deployment)"]
    --> V3["3.3. Development View<br/>(Packages & Code Modules)"]
    --> V4["3.4. Process View<br/>(Dynamic Interaction Flows)"]
    --> V5["3.5. Logical View<br/>(Core Domain & Ports/Adapters)"]

    style V1 fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#14532D
    style V2 fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0C4A6E
    style V3 fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F
    style V4 fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,color:#581C87
    style V5 fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#7F1D1D
```

1. **Use-Case View (+1):** Introduces primary actors and essential functional capabilities without implementation overhead.
2. **Physical / Deployment View:** Grounds the architecture in concrete hardware nodes, server processes, and network topologies.
3. **Development View:** Maps the codebase organization, monorepo directory hierarchy, third-party libraries, and build artifacts.
4. **Process View:** Details runtime message sequencing, concurrency, and request lifecycles across primary scenarios.
5. **Logical View:** Formalizes internal object-oriented abstractions, domain services, and Hexagonal Lite (Ports & Adapters) boundaries.

---

### 3.1. USE-CASE VIEW (+1 SCENARIOS)

The Use-Case View serves as the central unifying anchor for the RUP 4+1 architectural model. It identifies the primary actors who interact with UniFlow and formalizes the core functional capabilities provided by the platform, establishing traceability for all subsequent technical views.

#### 3.1.1. System Use-Case Model Diagram

```mermaid
flowchart LR
    %% Actors
    ActorManager["👤 Project Manager"]
    ActorMember["👤 Team Member"]

    %% System Boundary
    subgraph SYSTEM["UniFlow Platform Scope"]
        direction TB
        
        subgraph SCOPE_AUTH["1. Account & Identity"]
            UC_REGISTER(["Create a New Account"])
            UC_LOGIN(["User Login Authentication"])
            UC_FORGET(["Forget Password"])
        end

        subgraph SCOPE_PROJ["2. Project & Workspace"]
            UC_ADD_PROJ(["Add Project & Link Channel"])
            UC_SUMMARIZE(["Intelligent Chat Summarization"])
        end

        subgraph SCOPE_TASK["3. Task Board & Extraction"]
            UC_EXTRACT(["Automatic Task & Deadline Extraction"])
            UC_MANUAL(["Manual Task Assignment"])
            UC_PERSONAL(["Personal Task Creation"])
            UC_BOARD(["Interactive Task Board & Rework"])
            UC_SPRINT(["Auto-Sprint Division"])
        end

        subgraph SCOPE_REPORT["4. Analytics & Governance"]
            UC_REPORT(["Automated Report Generation"])
        end
    end

    %% Member Associations
    ActorMember --> UC_REGISTER
    ActorMember --> UC_LOGIN
    ActorMember --> UC_FORGET
    ActorMember --> UC_SUMMARIZE
    ActorMember --> UC_PERSONAL
    ActorMember --> UC_BOARD
    ActorMember --> UC_REPORT

    %% Manager Associations
    ActorManager --> UC_REGISTER
    ActorManager --> UC_LOGIN
    ActorManager --> UC_FORGET
    ActorManager --> UC_ADD_PROJ
    ActorManager --> UC_SUMMARIZE
    ActorManager --> UC_EXTRACT
    ActorManager --> UC_MANUAL
    ActorManager --> UC_PERSONAL
    ActorManager --> UC_BOARD
    ActorManager --> UC_SPRINT
    ActorManager --> UC_REPORT
```

#### 3.1.2. Primary Actors & Functional Scopes

| Actor | Description & Responsibilities | Key Associated Capabilities |
| :--- | :--- | :--- |
| **Team Member** | Regular team participant collaborating on workspace tasks, monitoring conversations, and completing delegated assignments. | Account registration, Login, Password recovery, Viewing and activating chat summaries, Creating private personal tasks, Reviewing & accepting assigned tasks, Managing task attachments, Dragging Kanban cards (to-do, on-going, in-review), Exporting reports. |
| **Project Manager** | Team leader responsible for workspace administration, Discord/Telegram channel binding, task delegation, and progress governance. | All Member capabilities plus: Channel linking via pairing codes, Triggering AI task extraction, Staging/approving candidate tasks, Creating & manually assigning project tasks, Requesting rework, Auto-sprint partitioning. |

---

### 3.2. PHYSICAL / DEPLOYMENT VIEW

The Physical View maps software elements onto hardware nodes and cloud infrastructure across development and production environments.

#### 3.2.1. Environment 1: Local Evaluation & Academic Defense (PA3 Prototype)

The entire application operates self-contained on a developer or evaluator workstation, supporting both connected and air-gapped evaluation scenarios:

```mermaid

flowchart TB
    classDef app fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A;
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F;
    classDef cloud fill:#F1F5F9,stroke:#64748B,color:#334155;
    classDef ai fill:#F3E8FF,stroke:#9333EA,color:#581C87;

    subgraph APP["UniFlow Application - Local or Deployed"]
        direction TB
        FE["Frontend<br/>React 18<br/>localhost:5173 / Server Host"]:::app
        BE["Backend<br/>FastAPI + Uvicorn<br/>localhost:8000 / Server Host"]:::app
        FE <-->|"HTTP(S) REST / JSON"| BE
    end

    subgraph DATA["Data and File Storage"]
        DB[("Microsoft SQL Server<br/>Relational Data")]:::data
        R2["Cloudflare R2<br/>Object and File Storage"]:::data
    end

    subgraph AI["AI Services"]
        GEMINI["Google Gemini API<br/>Primary AI"]:::ai
        QWEN["Qwen2.5 7B<br/>Google Colab + ngrok<br/>Fallback AI Endpoint"]:::ai
    end

    subgraph INTEGRATIONS["External Collaboration Services"]
        DO["Discord OAuth2<br/>Bot Installation"]:::cloud
        DG["Discord Gateway<br/>Bot Message Events"]:::cloud
        DR["Discord REST API<br/>Historical Message Retrieval"]:::cloud
        TG["Telegram Bot API<br/>Group Messages and Updates"]:::cloud
    end

    BE <-->|"SQL connection<br/>Tailscale VPN during local evaluation"| DB
    BE <-->|"S3-compatible API over HTTPS"| R2
    BE -->|"HTTPS API requests"| GEMINI
    BE -.->|"Fallback inference requests"| QWEN

    FE -->|"Open authorization URL"| DO
    DO -.->|"Bot installation completed"| DG
    BE <-->|"Bot token + Gateway connection"| DG
    BE <-->|"HTTPS requests, when needed"| DR
    BE <-->|"HTTPS Bot API requests / polling"| TG

```

* **Frontend Node:** Node development server serving the React SPA on `http://localhost:5173`.
* **Backend Node:** FastAPI application hosted by Uvicorn on `http://localhost:8000`.
* **Persistence Node:** Microsoft SQL Server instance running locally or on network, administered and managed via SQL Server Management Studio (SSMS), connected via SQLAlchemy + pyodbc on TCP port 1433.
* **Authentication:** Direct network calls to Discord OAuth2 / Telegram Login widget.
* **AI Extraction:** Google Gemini Flash API via public internet, or local Ollama engine (`http://localhost:11434`) when disconnected.

#### 3.2.2. Environment 2: Production Cloud Architecture (PA5 Release)

```mermaid
flowchart LR
    Browser["Client Web Browser<br/>(Desktop / Mobile)"] -->|HTTPS| CloudflareCDN["Cloudflare Edge Network<br/>(DNS / SSL / DDoS Protection)"]
    
    CloudflareCDN -->|Static Assets| Vercel["Frontend Host<br/>(Vercel / Cloudflare Pages)"]
    CloudflareCDN -->|API Requests - /api/*| BackendHost["Backend Container (Render / Fly.io / VPS)<br/>FastAPI + Uvicorn"]
    
    BackendHost -->|OAuth2| DiscordOAuth["Discord OAuth2 Server"]
    BackendHost -->|HMAC Verify| TelegramAuth["Telegram Auth Gateway"]
    BackendHost -->|TCP Port 1433| SQLServerCloud[("Microsoft SQL Server Database<br/>(Managed via SSMS)")]
    BackendHost -->|S3 API| R2Storage[("Cloudflare R2 Bucket<br/>(Zero Egress Storage)")]
    BackendHost -->|Bot Gateway| DiscordAPI["Discord Channel API"]
    BackendHost -->|HTTPS REST| GeminiCloud["Google Gemini Cloud API"]
    
    Browser -.->|Direct Private HTTP| LocalOllama["User Private Local Ollama<br/>(BYO-LLM localhost:11434)"]
```
---

### 3.3. DEVELOPMENT VIEW

The Development View describes the static organization of software modules, source code packages, build artifacts, and dependency governance rules within the development environment.

#### 3.3.1. Package Diagram (Source Code Hierarchy & Dependency Inversion)

The Package Diagram captures the internal package layout of both the Frontend and Backend codebases. The Frontend adopts a **Feature-Driven (Vertical Slice) Architecture** that encapsulates cohesive business domain logic into modular feature packages, while the Backend adheres to the **Dependency Inversion Principle (DIP)** via Hexagonal Lite (Ports & Adapters) where application services and infrastructure adapters both depend on abstract boundary interfaces rather than on concrete driver implementations.

```mermaid
flowchart TB
    %% STYLING
    classDef pkg fill:#F8FAFC,stroke:#334155,stroke-width:2px,color:#0F172A;
    classDef shellpkg fill:#EFF6FF,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A;
    classDef featpkg fill:#FEF3C7,stroke:#D97706,stroke-width:1.5px,color:#78350F;
    classDef sharedpkg fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,color:#1E293B;
    classDef subpkg fill:#EFF6FF,stroke:#2563EB,stroke-width:1.5px,color:#1E3A8A;
    classDef portpkg fill:#FAF5FF,stroke:#9333EA,stroke-width:1.5px,stroke-dasharray: 4 4,color:#581C87;
    classDef adaptpkg fill:#FEF2F2,stroke:#DC2626,stroke-width:1.5px,color:#7F1D1D;

    subgraph FRONTEND["Package: src/frontend (Feature-Driven Architecture)"]
        direction TB

        subgraph F_SHELL["1. Application Shell & Routing"]
            direction TB
            F_APP["app/<br/>(main.tsx, AppShell, Router, Providers)"]:::shellpkg
            F_PAGES["pages/<br/>(Auth, Dashboard, Tasks, Extraction, Reports)"]:::shellpkg
        end

        subgraph F_FEATURES["2. Feature-Driven Slices (features/*)"]
            direction TB
            FEAT_AUTH["auth<br/>(Login, Register, Demo Roles)"]:::featpkg
            FEAT_PROJ["projects<br/>(Project Switcher, Integrations)"]:::featpkg
            FEAT_TASK["tasks<br/>(Kanban Board, Sprints, Rework)"]:::featpkg
            FEAT_EXTR["extraction<br/>(Chat Ingest, AI Task Division)"]:::featpkg
            FEAT_CAL["calendar<br/>(Deadlines, Day Details)"]:::featpkg
            FEAT_REP["reports<br/>(Analytics, Velocity, Salary, Export)"]:::featpkg
            FEAT_NOTIF["notifications<br/>(Drawer, Check-in, Monitor)"]:::featpkg
        end

        subgraph F_SHARED["3. Shared Foundation & Infrastructure"]
            direction TB
            F_COMP["components/<br/>(ui, layout, modals)"]:::sharedpkg
            F_SERVICES["services/api/<br/>(TanStack Query, HTTP Client)"]:::shellpkg
            F_HOOKS["hooks/<br/>(useRole, useSession, useModals)"]:::sharedpkg
            F_TYPES["types/ & utils/ & styles/<br/>(Contracts, Pure Helpers, Tokens)"]:::sharedpkg
        end

        F_APP --> F_PAGES
        F_PAGES --> F_FEATURES
        F_FEATURES --> F_COMP
        F_FEATURES --> F_SERVICES
        F_FEATURES --> F_HOOKS
        F_FEATURES --> F_TYPES
        F_COMP --> F_TYPES
        F_SERVICES --> F_TYPES
        F_HOOKS --> F_TYPES
    end

    subgraph BACKEND["Package: backend.app (FastAPI Core)"]
        direction TB
        B_MAIN["app.main<br/>(Composition Root & App Factory)"]:::subpkg
        B_API["app.api.v1<br/>(FastAPI Routers & Deps)"]:::subpkg
        B_SERVICES["app.services<br/>(Domain Business Logic)"]:::subpkg
        B_PORTS["app.ports<br/>(Abstract ABC Interfaces)"]:::portpkg
        B_ADAPTERS["app.adapters<br/>(Infrastructure Drivers)"]:::adaptpkg
        B_SCHEMAS["app.schemas<br/>(Pydantic DTOs & Validation)"]:::subpkg

        B_MAIN --> B_API
        B_MAIN --> B_SERVICES
        B_MAIN --> B_ADAPTERS
        
        B_API --> B_SERVICES
        B_API --> B_SCHEMAS

        B_SERVICES --> B_PORTS
        B_SERVICES --> B_SCHEMAS

        B_ADAPTERS -.->|«implements»| B_PORTS
        B_ADAPTERS --> B_SCHEMAS
    end

    F_SERVICES -.->|HTTP REST JSON - Bearer JWT| B_API
```

##### Feature-Driven Package Architecture (`src/frontend`)

The frontend application (`src/frontend`) is organized using a **Feature-Driven (Vertical Slice) Package Hierarchy** that groups user workflows, view components, local state, and business domain logic by distinct capabilities rather than technical roles:

1. **Application Shell & Routing Layer (`src/app/`, `src/pages/`, `src/main.tsx`):**
   - **`main.tsx` & `app/App.tsx`:** Vite application bootstrapping, stylesheet inclusion (`styles/tokens.css`, `styles/tailwind.css`, `styles/global.css`), and root provider mounting.
   - **`app/router/` (`routes.tsx`, `RequireAuth.tsx`):** Client-side route declarations and authorization route guards verifying authentication state before displaying private routes.
   - **`app/providers/`:** Cross-cutting React Context providers managing authentication session (`SessionProvider`), active project scope (`ProjectScopeProvider`), notification toasts (`ToastProvider`), and application-wide modal dialogs (`ModalsProvider`).
   - **`app/layouts/` (`AppShell.tsx`):** Unified responsive layout shell featuring the top navigation bar, collapsible sidebar navigation, role indicator, and content outlet.
   - **`pages/` (`Auth`, `Dashboard`, `Extraction`, `Tasks`, `Reports`):** Thin routable page components that serve as layout orchestrators, assembling one or more feature modules into coherent route views.

2. **Feature-Driven Domain Slices (`src/features/*`):**
   Each vertical feature package operates as a self-contained module exposing its public contract through an explicit `index.ts` barrier:
   - **`features/auth/`:** User authentication screens, demo role quick-switching (`Manager` vs. `Member`), and token persistence.
   - **`features/projects/`:** Project switcher dropdown, multi-tenant workspace context, project creation dialogs, and external chat workspace linking (Discord bot token / Telegram group integration).
   - **`features/tasks/`:** Kanban task board with drag-and-drop column states (`To do`, `In progress`, `In review`, `Done`), sprint selector, task cards, rework cycle tracking, and task detail creation/editing dialogs.
   - **`features/extraction/`:** Raw chat transcript ingestion from Discord/Telegram, automated AI message summarization, candidate task proposal review, and interactive AI task division modals.
   - **`features/calendar/`:** Interactive deadline and milestone calendar with monthly/weekly views and day-detail schedule drawers.
   - **`features/reports/`:** Analytics dashboard visualizing velocity charts, rework ratios, workload distribution, risk indicators, salary review audits, and multi-format exports (Markdown, CSV, LaTeX).
   - **`features/notifications/`:** Side drawer notification center, activity check-in prompts, and sidebar monitor status badges.

3. **Shared Foundation & Infrastructure Layer:**
   - **`components/` (`ui/`, `layout/`, `modals/`):** Reusable design system atoms and layout shells (Button with CVA & Radix Slot, Dialog, DropdownMenu, Avatar, Tag, Panel, StatTile, Segmented, StepTabs, Icon powered by Lucide, Toast, Modal, Drawer) styled via Tailwind CSS utility classes, Radix UI accessibility primitives, and clay theme tokens.
   - **`services/api/` (`client.ts`, `queryKeys.ts`, domain endpoints):** Centralized HTTP REST data client and TanStack Query hooks. Acts as the **sole authorized gateway** for frontend-to-backend communication. Supported by `services/mock/` for standalone local evaluation.
   - **`hooks/`:** Shared custom React hooks (`useRole`, `useSession`, `useProjectScope`, `useModals`, `useToast`, `useWorkspace`).
   - **`types/`:** Global TypeScript data transfer objects (DTOs), database entity representations, and enum definitions.
   - **`utils/`:** Pure algorithmic helpers for date manipulations (`date.ts`), task filtering and status mapping (`task.ts`), format converters, class merging (`cn.ts` via `clsx` + `tailwind-merge`), and download generation (`download.ts`).
   - **`styles/`:** Global CSS custom property definitions (`tokens.css`) defining the UniFlow Clay theme, the Tailwind CSS entrypoint (`tailwind.css`), and base element rules (`global.css`), seamlessly bridged into `tailwind.config.ts`.

##### Package Dependency & Boundary Governance Rules

To preserve loose coupling and avoid architectural erosion, the frontend package hierarchy enforces four architectural invariants (guarded by ESLint):
- **Strict Feature Encapsulation:** A feature package is never permitted to import internal implementation files from another feature package (`@/features/<feature>/*`). Any cross-feature interaction must route through the feature's public `index.ts` or be hoisted to shared providers / pages.
- **Data Access Boundary:** UI components and features must never execute direct network calls or import sample/mock database state (`@/services/mock`). All data fetching and cache invalidations are routed through `@/services/api` using query key factory conventions.
- **Thin Route Pages:** Pages contain minimal logic; they exclusively compose features, supply layout scaffolding, and route parameters.
- **Strict Directionality:** Dependencies flow strictly downward from Application Shell -> Pages -> Features -> Shared Components / Services -> Foundation Types & Utilities.

---

#### 3.3.2. Implementation Component Diagram (Runtime & Build Artifacts)

The Implementation Component Diagram illustrates the physical and compiled software artifacts produced by build toolchains, their embedded third-party runtime dependencies, and their connections to persistence storage drivers.

```mermaid
flowchart TB
    %% STYLING
    classDef comp fill:#E0F2FE,stroke:#0369A1,stroke-width:2px,color:#0F172A;
    classDef lib fill:#F1F5F9,stroke:#475569,stroke-width:1.5px,color:#1E293B;
    classDef store fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#78350F;

    subgraph CLIENT_ARTIFACT["Client-Side Artifacts (Browser Engine)"]
        SPA_BUNDLE["«artifact»<br/><b>uniflow-web-spa.bundle.js</b><br/>(Compiled React 18 + Vite Dist)"]:::comp
        ZUSTAND_LIB["«library»<br/>zustand v4.5"]:::lib
        TANSTACK_LIB["«library»<br/>@tanstack/react-query v5"]:::lib
        DND_LIB["«library»<br/>@hello-pangea/dnd v16"]:::lib
        AXIOS_LIB["«library»<br/>axios v1.7"]:::lib

        SPA_BUNDLE -.-> ZUSTAND_LIB
        SPA_BUNDLE -.-> TANSTACK_LIB
        SPA_BUNDLE -.-> DND_LIB
        SPA_BUNDLE -.-> AXIOS_LIB
    end

    subgraph SERVER_ARTIFACT["Server-Side Artifacts (Python 3.11 Runtime)"]
        ASGI_APP["«component»<br/><b>FastAPI Core ASGI Application</b><br/>(Uvicorn Worker Process)"]:::comp
        
        PYDANTIC_LIB["«library»<br/>pydantic v2 (Validation)"]:::lib
        SQLALCHEMY_LIB["«library»<br/>sqlalchemy v2 / pyodbc (aioodbc)"]:::lib
        HTTPX_LIB["«library»<br/>google-genai / httpx"]:::lib
        PYJWT_LIB["«library»<br/>python-jose / passlib"]:::lib

        ASGI_APP -.-> PYDANTIC_LIB
        ASGI_APP -.-> SQLALCHEMY_LIB
        ASGI_APP -.-> HTTPX_LIB
        ASGI_APP -.-> PYJWT_LIB
    end

    subgraph PERSISTENCE_ARTIFACT["Persistence & Storage Artifacts"]
        SQLSERVER_DB[("«database»<br/><b>Microsoft SQL Server</b><br/>(Managed via SSMS / Port 1433)")]:::store
        R2_BUCKET[("«cloud storage»<br/><b>Cloudflare R2 Bucket</b><br/>(Attachments & Exports)")]:::store
    end

    SPA_BUNDLE ==>|HTTP/2 REST - Bearer JWT| ASGI_APP
    SQLALCHEMY_LIB -->|ODBC Driver 18 - TCP Port 1433| SQLSERVER_DB
    HTTPX_LIB -->|S3 REST API| R2_BUCKET
```

---

#### 3.3.3. Package Specification & Build Structure

The mapping below outlines the functional allocation of the monorepo codebase across development subsystems:

| Subsystem / Package | Technology & Toolchain | Architectural Role & Build Output |
| :--- | :--- | :--- |
| **`frontend/`** | React 18, Vite, TypeScript, Tailwind CSS | Single Page Application (SPA). Compiles via `vite build` into static assets (`index.html`, minified JS/CSS chunks). Distributed via CDN. |
| **`backend/app/api/`** | FastAPI, Pydantic v2 | Presentation routers, request serialization, JWT authorization dependency guards. |
| **`backend/app/services/`** | Python 3.11 (Asyncio) | Pure application business logic (`TaskService`, `MessageSyncService`, `AuthService`). Never directly imports concrete infrastructure drivers. |
| **`backend/app/ports/`** | Python `abc.ABC` / `typing.Protocol` | Abstract boundary specifications defining contracts for database repositories, LLM engines, and chat sources. |
| **`backend/app/adapters/`** | SQLAlchemy (pyodbc/aioodbc), discord.py, google-genai, Telethon | Concrete driver implementations fulfilling port contracts. Swap-ready at runtime via the composition root (`main.py`). |
| **`backend/app/schemas/`** | Pydantic Models | Canonical request/response contracts ensuring end-to-end data integrity across network boundaries. |

---

### 3.4. PROCESS VIEW

The Process View captures the dynamic interactions and concurrency patterns between system components across primary use-case scenarios.

#### Scenario 1: Standard User Login (Username & Password Authentication)

This scenario captures the standard authentication flow where an existing user logs into the UniFlow system by providing their username and password. The flow highlights presentation-layer DTO schema validation, domain-level credential verification against stored password hashes, and stateless JWT token issuance.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Enter username & password, click "Sign In"
    ReactUI->>API: POST /api/auth/login { username, password }
    API->>API: Validate payload with LoginRequestDTO
    API->>AuthSvc: login_user(username, password)
    AuthSvc->>UserRepo: get_by_username(username)
    UserRepo->>DB: SELECT * FROM users WHERE username = ?
    DB-->>UserRepo: Return user record (or null)
    UserRepo-->>AuthSvc: UserEntity or None

    alt User not found OR Password verification fails
        AuthSvc->>AuthSvc: verify_password(password, hashed_password) -> Fail
        AuthSvc-->>API: Raise AuthenticationError("Invalid username or password")
        API-->>ReactUI: HTTP 401 Unauthorized { detail: "Invalid username or password" }
        ReactUI-->>User: Display error toast: "Invalid credentials. Please try again."
    else Credentials valid
        AuthSvc->>AuthSvc: verify_password(password, hashed_password) -> Success
        AuthSvc->>AuthSvc: generate_jwt_token(user_id, role)
        AuthSvc-->>API: TokenResponseDTO { access_token, token_type: "bearer", user_profile }
        API-->>ReactUI: HTTP 200 OK (JWT Token + Profile)
        ReactUI->>ReactUI: Store JWT in Zustand & Navigate to Kanban Workspace
    end
```

---

#### Scenario 2: User Registration (UC: Create a new account)

This scenario formalizes the user onboarding flow according to the use-case specification **UC: Create a new account (`uc:create_new_account`)**. It details input validation, password complexity verification, username uniqueness enforcement, cryptographic password hashing, and persistent storage.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Fill in username & password, click "Register"
    ReactUI->>API: POST /api/auth/register { username, password }
    API->>API: Validate payload with RegisterRequestDTO
    API->>AuthSvc: register_user(username, password)

    AuthSvc->>AuthSvc: validate_password_strength(password)
    alt Alternative 1: Password does not meet requirement
        AuthSvc-->>API: Raise WeakPasswordException("Password too weak")
        API-->>ReactUI: HTTP 400 Bad Request { detail: "Password does not meet complexity rules" }
        ReactUI-->>User: Notify error: "Password does not meet requirement" & Prompt to re-enter
    else Password meets requirement
        AuthSvc->>UserRepo: check_username_exists(username)
        UserRepo->>DB: SELECT 1 FROM users WHERE username = ?
        DB-->>UserRepo: Existing record found / null
        UserRepo-->>AuthSvc: bool exists

        alt Alternative 2: Username is already taken
            AuthSvc-->>API: Raise UserAlreadyExistsException("Username taken")
            API-->>ReactUI: HTTP 409 Conflict { detail: "Username is already taken" }
            ReactUI-->>User: Notify error: "Username is already taken" & Prompt to re-enter
        else Basic Flow: Username is available
            AuthSvc->>AuthSvc: hash_password(password) (bcrypt/argon2)
            AuthSvc->>UserRepo: create_user(username, hashed_password, role="MEMBER")
            UserRepo->>DB: INSERT INTO users (username, hashed_password, role) VALUES (...)
            DB-->>UserRepo: OK (user_id generated)
            UserRepo-->>AuthSvc: UserEntity (created)
            AuthSvc-->>API: UserResponseDTO { user_id, username, role, created_at }
            API-->>ReactUI: HTTP 201 Created { message: "Account created successfully" }
            ReactUI-->>User: Display registration success & Navigate to Login page
        end
    end
```

---

#### Scenario 3: Account Recovery & Password Reset (UC: Forget Password)

This scenario formalizes the account recovery and password reset workflow according to **UC: Forget password**. Existing users who have forgotten their credentials can securely reset their password by verifying account existence, satisfying password strength requirements, and updating their cryptographic hash in SQL Server:
1. **Account Identification & Verification:** The user submits their registered username. The FastAPI AuthRouter invokes `AuthService.verify_user_exists(username)`, which queries `SQLServerUserRepository` in SQL Server. If the user account does not exist (Alternative 1), the API responds with `HTTP 404 Not Found` (`"Account does not exist in database"`), prompting the user to re-enter a valid username.
2. **Password Validation & Update:** Upon successful account verification, the user inputs a new password. `AuthService` evaluates the password against strength requirements. If the password fails to meet complexity rules (Alternative 2), the API returns `HTTP 400 Bad Request` (`"Password does not meet requirement"`), and the user re-enters a compliant password.
3. **Hashing & Persistent Update (Basic Flow):** Once validated, `AuthService` hashes the new password with bcrypt/argon2 and instructs `SQLServerUserRepository` to execute an `UPDATE` on the `users` table in SQL Server. The system returns `HTTP 200 OK`, prompting the user to sign in with their new credentials.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Client
    participant ReactUI as React Frontend
    participant API as FastAPI AuthRouter
    participant AuthSvc as AuthService
    participant UserRepo as SQLServerUserRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1: User enters username to initiate recovery
    User->>ReactUI: Enter username in "Forgot Password" form & submit
    ReactUI->>API: POST /api/auth/forgot-password/verify-user { username }
    API->>AuthSvc: verify_user_exists(username)
    AuthSvc->>UserRepo: get_by_username(username)
    UserRepo->>DB: SELECT * FROM users WHERE username = ?
    DB-->>UserRepo: Return user record (or null)
    UserRepo-->>AuthSvc: UserEntity or None

    alt Alternative 1: Account does not exist in database
        AuthSvc-->>API: Raise UserNotFoundException("Account does not exist")
        API-->>ReactUI: HTTP 404 Not Found { detail: "Account does not exist in database" }
        ReactUI-->>User: Display error: "Account does not exist. Please re-enter username."
    else Basic Flow: Account exists in database
        AuthSvc-->>API: VerifyUserResponseDTO { exists: true, username }
        API-->>ReactUI: HTTP 200 OK (User Verified)
        ReactUI-->>User: Display "Set New Password" form
        
        %% Step 2: User provides new password
        User->>ReactUI: Enter new password & click "Reset Password"
        ReactUI->>API: POST /api/auth/reset-password { username, new_password }
        API->>AuthSvc: reset_password(username, new_password)
        
        AuthSvc->>AuthSvc: validate_password_strength(new_password)
        alt Alternative 2: New password does not meet requirement
            AuthSvc-->>API: Raise WeakPasswordException("Password does not meet requirement")
            API-->>ReactUI: HTTP 400 Bad Request { detail: "Password does not meet complexity rules" }
            ReactUI-->>User: Display error: "Password does not meet requirement. Please re-enter."
        else Password meets requirement
            AuthSvc->>AuthSvc: hash_password(new_password) (bcrypt/argon2)
            AuthSvc->>UserRepo: update_password(username, hashed_password)
            UserRepo->>DB: UPDATE users SET hashed_password = ? WHERE username = ?
            DB-->>UserRepo: OK (1 row updated)
            UserRepo-->>AuthSvc: True
            AuthSvc-->>API: ResetPasswordResponseDTO { message: "Password updated successfully" }
            API-->>ReactUI: HTTP 200 OK
            ReactUI-->>User: Display toast: "Password successfully changed" & Navigate to Login
        end
    end
```

---

#### Scenario 4: Project Creation & Channel Linking (UC: Add a Project)

This scenario formalizes the project provisioning and channel-binding workflow across Discord and Telegram platforms according to **UC: Add a Project**. To deliver a seamless and unified user experience across disparate messaging ecosystems (avoiding ad-hoc client-detection queries for Telegram Web vs. Desktop), the architecture employs a **Two-Way Pairing Code Handshake**:
1. **Web Initiation & Deep-Link Dispatch:** The Project Manager defines the project name and selects the target platform (Discord or Telegram). The backend pre-provisions the project with a `PENDING_LINK` status and generates a secure short-lived pairing code (e.g., `UF-8821`, TTL 15 minutes) alongside the platform-specific bot invite link:
   - **Discord:** Direct OAuth2 Bot Installation URL (`https://discord.com/oauth2/authorize?client_id=...&permissions=...&scope=bot%20applications.commands`).
   - **Telegram:** Universal Bot Invite Deep-Link (`https://t.me/uniflow1_bot?startgroup=true`), accompanied by fallback instructions to manually add `@uniflow1_bot` into the group.
2. **Channel Pairing Handshake:** Once the bot is invited into the target Discord channel or Telegram group, the manager dispatches the command `/link <pairing_code>` directly into the conversation. The bot captures the incoming message event, securely transmits the channel identity and pairing token to the UniFlow API, links the conversation context to the database, and automatically activates the project workspace on the manager's browser.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI ProjectRouter
    participant ProjectSvc as ProjectService
    participant BotAdapter as IChatSource (Discord/Telegram)
    participant Chat as Discord Server / Telegram Group
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1: Project Initialization on Web
    Manager->>ReactUI: Click "Add Project", input Name & select Platform (Discord/Telegram)
    ReactUI->>API: POST /api/projects/init { name, platform, manager_id }
    API->>ProjectSvc: initialize_project(name, platform, manager_id)
    
    ProjectSvc->>ProjectSvc: generate_pairing_code() (e.g., "UF-8821", TTL 15m)
    ProjectSvc->>ProjectSvc: build_invite_url(platform)
    Note over ProjectSvc: Discord: OAuth2 Bot URL<br/>Telegram: https://t.me/uniflow1_bot?startgroup=true

    ProjectSvc->>Repo: save_pending_project(name, platform, pairing_code, 'PENDING_LINK')
    Repo->>DB: INSERT INTO projects (name, platform, pairing_code, status) VALUES (...)
    DB-->>Repo: OK
    ProjectSvc-->>API: InitProjectResponseDTO { project_id, pairing_code, invite_url }
    API-->>ReactUI: HTTP 201 Created

    %% Step 2: User invites bot & enters pairing code
    ReactUI-->>Manager: Display Modal: [Invite Bot Button] + Command "/link UF-8821"
    Manager->>ReactUI: Click "Invite Bot" (Opens Discord OAuth or Telegram t.me link)
    Note over Manager,Chat: Manager authorizes bot into Discord Server<br/>or adds @uniflow1_bot into Telegram Group
    
    ReactUI->>API: GET /api/projects/{id}/status (Polling / WebSocket listener)
    
    Manager->>Chat: Send message: "/link UF-8821"
    Chat->>BotAdapter: on_message event (command: "/link UF-8821", channel_id, channel_name)
    
    %% Step 3: Bot Handshake with UniFlow Backend
    BotAdapter->>API: POST /api/projects/pair { pairing_code: "UF-8821", channel_id, channel_name, platform }
    API->>ProjectSvc: link_channel_to_project(pairing_code, channel_id, channel_name)
    
    ProjectSvc->>Repo: find_by_pairing_code("UF-8821")
    Repo->>DB: SELECT * FROM projects WHERE pairing_code = ? AND status = 'PENDING_LINK'
    DB-->>Repo: Return pending project (or None / expired)
    
    alt Valid Pairing Code & Within TTL
        ProjectSvc->>Repo: activate_project(project_id, channel_id, channel_name)
        Repo->>DB: UPDATE projects SET status='ACTIVE', channel_id=?, channel_name=?
        DB-->>Repo: OK
        ProjectSvc-->>API: PairingResultDTO(status='ACTIVE')
        API-->>BotAdapter: HTTP 200 OK (Project Linked)
        BotAdapter-->>Chat: Bot sends: "✅ Group successfully linked with project [Project Name] on UniFlow!"
        
        API-->>ReactUI: Push event / Polling returns { status: "ACTIVE", project_id }
        ReactUI-->>Manager: Alert: "Project connected successfully!"
        ReactUI->>ReactUI: Navigate to newly provisioned Kanban workspace
    else Invalid or Expired Pairing Code
        ProjectSvc-->>API: Raise InvalidPairingCodeException
        API-->>BotAdapter: HTTP 400 Bad Request
        BotAdapter-->>Chat: Bot sends: "❌ Invalid or expired pairing code. Please regenerate on UniFlow."
    end
```

---

#### Scenario 5: Intelligent Chat Summarization (UC: Intelligent Chat Summarization)

This scenario formalizes the conversational summarization workflow according to **UC: Intelligent Chat Summarization** and the data model defined in the Entity-Relationship Diagram (`ERD.png`). To eliminate redundant LLM token consumption and maintain chronological continuity, the system executes **Incremental Summarization**:
1. **Delta Window Resolution:** Instead of re-processing historical messages from scratch, the system inspects the `PROJECT` record in SQL Server to retrieve `latest_summarization_time` and `latest_summary`. It fetches only new messages posted after `latest_summarization_time` (or from project inception if no prior summary exists).
2. **Context-Aware Synthesis & Persistence:** If new messages exist, the LLM processes the message delta alongside the existing `latest_summary` context to synthesize an updated, cohesive summary. The system then persists the resulting summary and updates `latest_summarization_time = CURRENT_TIMESTAMP` and `latest_summary = new_summary` directly on the `PROJECT` record in SQL Server. If no new messages have arrived since the latest summary, the system immediately returns the cached `latest_summary` without incurring unnecessary LLM API calls.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Member
    participant ReactUI as React Frontend
    participant API as FastAPI ExtractionRouter
    participant Svc as AIExtractionService
    participant MsgSync as MessageSyncService
    participant ChatAdapter as IChatSource
    participant LLMAdapter as ILLMService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Click "Summarize Conversation" (or "Update Summary")
    ReactUI->>API: POST /api/projects/{project_id}/summarize
    API->>Svc: summarize_project_conversation(project_id)
    
    %% Step 1: Read Project State from DB (ERD: latest_summarization_time & latest_summary)
    Svc->>Repo: get_project_by_id(project_id)
    Repo->>DB: SELECT server_id, platform, latest_summarization_time, latest_summary FROM projects WHERE id = ?
    DB-->>Repo: Return project record
    Repo-->>Svc: ProjectEntity (with latest_summarization_time, latest_summary)

    %% Step 2: Fetch only incremental messages since latest_summarization_time
    Svc->>MsgSync: fetch_delta_messages(server_id, since=latest_summarization_time)
    MsgSync->>ChatAdapter: fetch_channel_messages(server_id, since=latest_summarization_time)
    ChatAdapter-->>MsgSync: Raw message history posted after checkpoint
    MsgSync-->>Svc: Cleaned & deduplicated new message delta

    alt No new messages found since latest_summarization_time
        Svc-->>API: SummaryResponseDTO { summary: project.latest_summary, is_new: false, last_synced: latest_summarization_time }
        API-->>ReactUI: HTTP 200 OK (Up-to-date)
        ReactUI-->>User: Display notification: "Conversation is up to date" & render current latest summary
    else New messages present (Delta > 0)
        %% Step 3: LLM Incremental Summarization
        Svc->>LLMAdapter: summarize_incremental(existing_summary=project.latest_summary, delta_messages=cleaned_corpus)
        alt LLM primary invocation succeeds (Gemini Flash)
            LLMAdapter-->>Svc: Updated Structured Summary (Key Decisions, Unresolved, Action Points)
        else LLM Rate Limit / Timeout
            Svc->>LLMAdapter: Fallback to local secondary model (Qwen 7B)
            LLMAdapter-->>Svc: Updated Structured Summary
        end

        %% Step 4: Update PROJECT record in SQL Server DB (ERD attributes)
        Svc->>Repo: update_project_summary(project_id, new_summary, updated_time=now())
        Repo->>DB: UPDATE projects SET latest_summary = ?, latest_summarization_time = CURRENT_TIMESTAMP WHERE id = ?
        DB-->>Repo: OK
        Svc-->>API: SummaryResponseDTO { summary: new_summary, is_new: true, latest_summarization_time: now() }
        API-->>ReactUI: HTTP 200 OK (Render updated Markdown Summary)
        ReactUI-->>User: Display refreshed structured summary card with updated timestamp
    end
```

---

#### Scenario 6: Automated Task Extraction & Two-Tier Approval (UC: Automatic Task & Deadline Extraction)

This scenario formalizes the automated task extraction and two-tier human-in-the-loop validation process according to **UC: Automatic Task & Deadline Extraction (UC 2.6)**. To prevent database pollution and unneeded write overhead from AI hallucinations, raw extracted candidates are held in **ephemeral client-side staging memory** rather than being prematurely written to the database:

1. **Message Retrieval & AI Task Extraction (Steps 1–3):** When the Project Manager clicks *"Fetch Messages & Extract Tasks"*, the backend (`MessageSyncService`) fetches recent unprocessed conversation messages from the connected platform (Discord/Telegram). The AI service (`AIExtractionService`) invokes `ILLMService` to extract candidate tasks, responsible assignees, contextual descriptions, due dates, and document references (if any). The resulting `CandidateTaskListDTO` is delivered directly to the frontend without database persistence and cached in ephemeral client-side state (Zustand store / `sessionStorage`).
2. **Manager Review & Tier 1 Approval (Steps 4–5):** The system presents the extracted candidates to the Project Manager within an interactive Staging Modal. The manager reviews, prunes hallucinated or irrelevant tasks, resolves any ambiguous assignments or deadlines, and clicks *"Approve & Dispatch"*. The frontend transmits the curated tasks via `POST /api/tasks/batch-dispatch`. The backend performs an atomic batch insert into SQL Server with `status = 'PENDING_MEMBER_ACCEPT'`.
3. **Member Review & Tier 2 Acceptance (Steps 6–8):** The system pushes an assignment notification and prompt to the assigned member. The member inspects the task details and clicks *"Accept Task"*. Upon member approval (`PATCH /api/tasks/{task_id}/accept`), the backend transitions the task status to `TODO`, and the confirmed task card formally surfaces on the interactive Kanban task board.

##### Alternative Flows (UC 2.6 Specification Sync):
- **Alternative 1 (Missing or ambiguous deadline/assignee in message):** At Step 3, if the LLM detects an actionable task but flags the due date or assignee as missing or ambiguous, the system annotates the candidate with ambiguity flags. The frontend highlights the missing/ambiguous fields with visual alert badges. The Project Manager manually designates the assignee from the member dropdown or selects a due date using the calendar picker, then proceeds to Step 5 (Approval & Dispatch).
- **Alternative 2 (No actionable tasks detected in message stream):** At Step 3, if the LLM pipeline identifies no actionable tasks or work items in the selected chat history, the backend returns an empty list (`tasks: []`). The frontend displays an informational message indicating that no tasks were found in the selected range, and the flow terminates cleanly without database persistence.
- **Alternative 3 (Manager does not approve task extraction):** At Step 4, if the Project Manager does not approve the extracted candidate tasks (e.g., poor extraction fidelity or inappropriate task proposals), the manager can either: (a) click the refresh button to re-trigger extraction with an adjusted timeframe or prompt parameters, or (b) discard the staged candidates entirely from client memory and manually create tasks via Manual Task Assignment (UC 2.7 / Scenario 7). In either case, unapproved candidates are never persisted to the database.
- **Alternative 4 (Member does not approve task assignment):** At Step 6, if the assigned member declines the task assignment (e.g., due to workload overload or scope mismatch), the member clicks *"Decline Task"* with an optional explanation. The frontend calls `PATCH /api/tasks/{task_id}/reject`. The system updates the task status to `'REJECTED'`, notifies the Project Manager with the member's feedback, and prompts the manager to review and reassign or adjust the task (continuing Step 6 in the basic flow).

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    actor Member as Assigned Member
    participant ReactUI as React Frontend (Zustand Store)
    participant API as FastAPI Router (Extraction / Task)
    participant Svc as AIExtractionService / TaskService
    participant MsgSync as MessageSyncService
    participant LLM as ILLMService
    participant TaskRepo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Step 1 & 2: Trigger & Message Retrieval
    Manager->>ReactUI: Click "Fetch Messages & Extract Tasks"
    ReactUI->>API: POST /api/extract { channel_id }
    API->>Svc: extract_actionable_tasks(channel_id, manager_id)
    Svc->>MsgSync: get_unprocessed_messages(channel_id)
    MsgSync-->>Svc: Valid conversation messages

    %% Step 3: LLM Task Extraction & Alternative 2 Handling
    Svc->>LLM: extract_tasks(messages_text)
    
    alt Alternative 2: No actionable tasks detected in message stream
        LLM-->>Svc: No actionable tasks found (empty candidate list)
        Svc-->>API: CandidateTaskListDTO (tasks: [])
        API-->>ReactUI: HTTP 200 OK (tasks: [])
        ReactUI-->>Manager: Display informational alert: "No tasks were found"
        Note over Manager,ReactUI: Flow terminates cleanly without DB persistence
    else Tasks extracted (Candidate tasks available)
        LLM-->>Svc: Candidate tasks (Title, Description, Due Date, Assignee, Ambiguity Flags)
        Svc-->>API: CandidateTaskListDTO
        API-->>ReactUI: HTTP 200 OK (Extracted Candidates)
        ReactUI->>ReactUI: Store candidates in Zustand / sessionStorage
        ReactUI-->>Manager: Render Staging Modal with candidate tasks
    end

    %% Alternative 1: Missing or ambiguous deadline/assignee
    opt Alternative 1: Missing or ambiguous deadline or assignee detected
        ReactUI-->>Manager: Highlight missing/ambiguous fields with visual indicators
        Manager->>ReactUI: Manually select assignee from dropdown / pick date via calendar picker
        ReactUI->>ReactUI: Update candidate state in local staging store
    end

    %% Step 4 & 5: Tier 1 Approval (Manager Review)
    alt Alternative 3: Manager does not approve task extraction
        Manager->>ReactUI: Click "Refresh / Re-extract" OR "Discard Staged Tasks"
        ReactUI->>ReactUI: Clear client-side candidate cache
        Note over Manager,ReactUI: No batch dispatch sent and zero DB write overhead. Manager can switch to Scenario 7
    else Basic Flow Step 5: Manager approves assignment & dispatches
        Manager->>ReactUI: Click "Approve & Dispatch"
        ReactUI->>API: POST /api/tasks/batch-dispatch { approved_tasks }
        API->>Svc: dispatch_approved_tasks(approved_tasks)
        Svc->>TaskRepo: save_tasks(approved_tasks, status='PENDING_MEMBER_ACCEPT')
        TaskRepo->>DB: INSERT INTO tasks (title, due_date, assignee_id, status='PENDING_MEMBER_ACCEPT')
        DB-->>TaskRepo: OK
        Svc-->>API: BatchTaskResponseDTO
        API-->>ReactUI: HTTP 201 Created (Tasks Persisted)
        ReactUI->>ReactUI: Clear client-side candidate cache
    end

    %% Step 6, 7 & 8: Tier 2 Approval (Member Review & Acceptance)
    API-->>ReactUI: Push task assignment notification to assigned member
    ReactUI-->>Member: Display assignment prompt & task details (Step 6)

    alt Alternative 4: Member does not approve task assignment
        Member->>ReactUI: Click "Decline Task" (provide rejection reason)
        ReactUI->>API: PATCH /api/tasks/{task_id}/reject { reason }
        API->>Svc: member_reject_task(task_id, member_id, reason)
        Svc->>TaskRepo: update_task_status(task_id, 'REJECTED')
        TaskRepo->>DB: UPDATE tasks SET status='REJECTED' WHERE id=task_id
        DB-->>TaskRepo: OK
        API-->>ReactUI: HTTP 200 OK
        ReactUI-->>Manager: Notify Manager: Member declined task assignment
        Manager->>ReactUI: Review feedback & reassign task / adjust parameters (Re-enters Step 6)
    else Basic Flow Steps 7 and 8: Member approves task assignment
        Member->>ReactUI: Click "Accept Task" (Step 7: Member approve the task)
        ReactUI->>API: PATCH /api/tasks/{task_id}/accept
        API->>Svc: member_accept_task(task_id, member_id)
        Svc->>TaskRepo: update_task_status(task_id, 'TODO')
        TaskRepo->>DB: UPDATE tasks SET status='TODO' WHERE id=task_id
        DB-->>TaskRepo: OK
        API-->>ReactUI: HTTP 200 OK
        ReactUI->>ReactUI: Confirmed task card formally lands on Kanban "To Do" column
    end
```

---

#### Scenario 7: Manual Task Creation & Assignment (UC: Manual Task Assignment)

This scenario formalizes the direct task authoring and delegation process according to **UC: Manual Task Assignment** and the official relational database schema (`Documents/database`). Unlike automated extraction from chat corpora, this workflow allows the Project Manager to directly create project-level deliverables, configure deadlines, assign tasks to specific team members, and attach initial resources:
1. **Manager Authoring & Assignment (Basic Flow):** The Project Manager opens the task creation modal, enters the task details (description, due date, optional parent task link for subtasks, sprint or purpose alignment), designates the assigned member (`user_id`), and attaches initial resources (`Resource.link`). Note that according to the official database schema, `Task` records have a single comprehensive `description` attribute (no separate title or priority columns), with execution deadlines tracked via `due_date`, and assignment timestamps recorded via `assigned_time`.
2. **Project Management Role Authorization & Automated DB Triggers:** The backend verifies that the acting user holds the manager role for the targeted project by checking `Project.manager_id`. Upon verification, the task is persisted into the `Task` table in SQL Server (`personal = 0`, `status = 'to-do'`, `assigned_time = CURRENT_TIMESTAMP`, `user_id`, `project_id`, optional `parent_task_id`, `sprint_id`, `purpose_id`). Initial reference links are saved into the `Resource` table (`link`, `task_id`). After inserting a record into the `Task` table, a database trigger automatically triggers a following insertion into `Notification` (`project_id`, `task_id`, `content`, `date`). Subsequently, after inserting a record into `Notification`, another database trigger triggers an insertion into `Notification_User` (`notification_id`, `user_id`, `status = 'unread'`).
3. **Dual Execution Paths (Task Update Path vs. Notification Path):**
   - **Task Update Path (Manager / Creator):** The repository returns the persisted `TaskEntity` (with generated ID and resources) to `TaskService`. The API responds with `HTTP 201 Created` (`TaskResponseDTO`), and the Manager's frontend displays a success toast and updates the project Kanban board.
   - **Notification Path (Assigned Member):** The repository fetches the triggered notification record (`status = 'unread'`), and the backend dispatches a real-time assignment notification event to the assigned member. The member's interface displays an assignment toast and updates the unread badge in the Notification Drawer. When the member inspects the notification, the system calls `PATCH /api/notifications/{notification_id}/read` to update `Notification_User.status = 'read'` in SQL Server, and navigates to the assigned task card on the Kanban board.
4. **Member Delivery & Resource Management:** The assigned member views the new task card on the project Kanban board ('to-do' column) and can upload or modify attached reference resources (`Resource`) as work progresses.
- **Alternative 1 (Member attempts to edit core task metadata):** If an assigned member attempts to modify the task's core metadata (`description`, `due_date`, or assigned `user_id`), the system checks user permissions against `Project.manager_id`, enforces a read-only policy for core fields, and returns `HTTP 403 Forbidden` (`"Only managers can modify core task details"`).
- **Alternative 2 (Non-manager attempts to assign task - Immediate Frontend Block):** If a non-manager team member attempts to manually create a project-level deliverable (by selecting the "Project Deliverable" mode in the task modal), the flow is blocked immediately at the frontend. The UI checks user permissions against `Project.manager_id` (`isManagerOfTarget == false`), displays an announcement that this feature is only available to manager members, and deletes/hides all Project Deliverable form elements and submission controls. No API request is dispatched to the backend, and the flow exits immediately at the frontend.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager / Non-Manager Actor
    actor Member as Assigned Member
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    alt Alternative 2: Non-Manager attempts to access Project Deliverable (Immediate Frontend Block)
        Manager->>ReactUI: Non-manager member selects "Project Deliverable" mode
        ReactUI->>ReactUI: Check user role for target project (isManagerOfTarget == false)
        ReactUI-->>Manager: Display announcement: "This feature is only available to manager members" & remove all form elements
        Note over Manager,ReactUI: Flow is blocked immediately at the frontend and exits here (no backend request dispatched)
    else Basic Flow: Authorized Project Manager creates and assigns task
        Manager->>ReactUI: Fill in task details (description, due_date, user_id, resources, optional parent_task_id/sprint_id/purpose_id)
        Manager->>ReactUI: Click "Create & Assign Task"
        ReactUI->>API: POST /api/projects/{project_id}/tasks { description, due_date, user_id, resources, parent_task_id, sprint_id, purpose_id }
        API->>TaskSvc: create_manual_task(project_id, manager_id, task_dto)
        TaskSvc->>Repo: get_project(project_id)
        Repo->>DB: SELECT manager_id FROM Project WHERE id = ?
        DB-->>Repo: ProjectEntity (manager_id == manager_id)
        TaskSvc->>TaskSvc: verify_project_manager_role(project_id, manager_id) -> True
        
        %% Persist Task record conforming to official schema
        TaskSvc->>Repo: save_manual_task(project_id, task_dto, status='to-do', personal=0)
        Repo->>DB: INSERT INTO Task (project_id, user_id, description, due_date, assigned_time, status, personal, parent_task_id, sprint_id, purpose_id) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 'to-do', 0, ?, ?, ?)
        DB-->>Repo: OK (id generated)
        
        %% Persist associated Resource records (link, task_id)
        opt Initial resources attached
            Repo->>DB: INSERT INTO Resource (task_id, link) VALUES (id, link)
            DB-->>Repo: OK (resource_id generated)
        end

        %% Automated DB Triggers for Assignment Notification (Steps 24-27)
        DB->>DB: Trigger (AFTER INSERT on Task): Trigger following INSERT INTO Notification (project_id, task_id, content, date) VALUES (project_id, id, ?, CURRENT_TIMESTAMP)
        DB-->>DB: Notification record created (notification_id generated)
        DB->>DB: Trigger (AFTER INSERT on Notification): Trigger INSERT INTO Notification_User (notification_id, user_id, status) VALUES (notification_id, user_id, 'unread')
        DB-->>DB: Notification_User record created (status = 'unread')
        
        %% ========================================================
        %% PATH 1: Task Update Path (Response to Manager)
        %% ========================================================
        Repo-->>TaskSvc: TaskEntity (persisted with generated id & resources)
        TaskSvc-->>API: TaskResponseDTO
        API-->>ReactUI: HTTP 201 Created (Task Persisted)
        ReactUI-->>Manager: Display success toast & render new task on Kanban board
        
        %% ========================================================
        %% PATH 2: Notification Path (Delivery to Assigned Member)
        %% ========================================================
        Repo->>DB: SELECT n.id, n.content, n.date, nu.status FROM Notification n JOIN Notification_User nu ON n.id = nu.notification_id WHERE n.task_id = id AND nu.user_id = user_id
        DB-->>Repo: Return triggered notification record (status = 'unread')
        Repo-->>TaskSvc: NotificationEntity
        TaskSvc-->>API: Emit NotificationEvent(user_id, content)
        API-->>ReactUI: Push real-time assignment event to assigned member
        ReactUI-->>Member: Display assignment notification & update unread badge in Notification Drawer
        
        opt Member reads notification & inspects task
            Member->>ReactUI: Click notification / Open Notification Drawer
            ReactUI->>API: PATCH /api/notifications/{notification_id}/read
            API->>TaskSvc: mark_notification_as_read(notification_id, member_id)
            TaskSvc->>Repo: update_notification_status(notification_id, member_id, 'read')
            Repo->>DB: UPDATE Notification_User SET status = 'read' WHERE notification_id = ? AND user_id = ?
            DB-->>Repo: OK
            API-->>ReactUI: HTTP 200 OK (status = 'read')
            ReactUI-->>Member: Clear unread badge & focus assigned task card in "To Do" column
        end
        
        %% Step 5 / Alternative 1: Resource modification vs Core Metadata restriction
        alt Member manages attached resources (Allowed)
            Member->>ReactUI: Attach reference resource link
            ReactUI->>API: POST /api/tasks/{task_id}/resources { link }
            API->>TaskSvc: add_task_resource(task_id, member_id, resource_dto)
            TaskSvc->>Repo: save_resource(task_id, link)
            Repo->>DB: INSERT INTO Resource (task_id, link) VALUES (?, ?)
            DB-->>Repo: OK (id generated)
            API-->>ReactUI: HTTP 201 Created (Resource added)
            ReactUI-->>Member: Updated resources rendered on task modal
        else Alternative 1: Member attempts to edit core task metadata (Restricted)
            Member->>ReactUI: Attempt to modify task description or due date
            ReactUI->>API: PATCH /api/tasks/{task_id} { description: "New Description" }
            API->>TaskSvc: update_task_metadata(task_id, member_id, metadata_dto)
            TaskSvc->>TaskSvc: verify_project_manager_role(project_id, member_id) -> False
            TaskSvc-->>API: Raise PermissionDeniedException("Only managers can modify core task details")
            API-->>ReactUI: HTTP 403 Forbidden { detail: "Only managers can modify core task details" }
            ReactUI-->>Member: Enforce read-only state & display notice: "Only manager can modify core task details"
        end
    end
```

---

#### Scenario 8: Personal Task Creation (UC: Personal Task Creation)

This scenario formalizes the private task creation workflow according to **UC: Personal Task Creation** and clarified domain requirements. All authenticated users—both Project Managers and Team Members—have full authorization to create private personal tasks to organize their individual workload, sub-items, and private checklists:
1. **Private Task Initialization:** An authenticated user (whether manager or non-manager member) navigates to their personal task section and inputs the task title, description, due date, and private notes.
2. **Isolated Database Persistence (`is_personal = 1`):** The backend assigns ownership strictly to the creating user (`assignee_id = user_id`, `created_by = user_id`, `is_personal = 1`, `status = 'TODO'`) and persists the record into the `tasks` table in SQL Server.
3. **Zero Broadcast & Evaluation Metric Exclusion:** To preserve individual privacy and team metric integrity:
   - **Zero Notification Broadcast:** The system explicitly suppresses any real-time WebSocket or chat webhook broadcasts. Other team members receive no alerts or updates.
   - **Metric Exclusion:** Personal tasks are strictly excluded from team-wide project metrics, sprint velocity calculations, and automated progress evaluation reports via a mandatory query predicate (`WHERE is_personal = 0`). The task appears exclusively on the author's private personal tasks dashboard.

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Manager or Member)
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Navigate to Personal Workspace & click "Add Personal Task"
    User->>ReactUI: Fill in task details (title, description, due_date, private_notes)
    ReactUI->>API: POST /api/tasks/personal { project_id, title, description, due_date, notes }
    API->>TaskSvc: create_personal_task(user_id=jwt.sub, project_id, dto)
    
    %% Domain logic: assign to user and enforce privacy flags
    TaskSvc->>TaskSvc: construct_personal_task_entity(user_id, dto, is_personal=True)
    TaskSvc->>Repo: save_personal_task(task_entity)
    Repo->>DB: INSERT INTO tasks (project_id, title, description, due_date, assignee_id, created_by, is_personal, status) VALUES (?, ?, ?, ?, user_id, user_id, 1, 'TODO')
    DB-->>Repo: OK (task_id generated)
    Repo-->>TaskSvc: TaskEntity (saved)
    
    %% Explicit Zero-Broadcast Rule: No external webhooks or team notifications emitted
    Note over TaskSvc: Explicit Policy: Suppress team notifications.<br/>Excluded from project metrics (is_personal = 1).
    
    TaskSvc-->>API: PersonalTaskResponseDTO { id, title, due_date, is_personal: true }
    API-->>ReactUI: HTTP 201 Created
    ReactUI->>ReactUI: Render personal task card in user's private view
    ReactUI-->>User: Display success toast: "Personal task added to your private workspace"
    
    %% Metric verification note
    Note over DB,ReactUI: All sprint velocity & project evaluation queries<br/>strictly filter: WHERE is_personal = 0
```

---

#### Scenario 9: Interactive Task Board & Rework Management (UC: Interactive Task Board & Rework Management)

```mermaid
sequenceDiagram
    autonumber
    actor Member as Assigned Member
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI TaskRouter
    participant TaskSvc as TaskService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    %% Member submits for review
    Member->>ReactUI: Drag card from "On Going" to "In Review"
    ReactUI->>API: PATCH /api/tasks/{id}/status { status: 'IN_REVIEW' }
    API->>TaskSvc: move_task_status(task_id, 'IN_REVIEW', member_id)
    TaskSvc->>Repo: update_task_status(task_id, 'IN_REVIEW')
    Repo->>DB: UPDATE tasks SET status='IN_REVIEW'
    DB-->>Repo: OK
    TaskSvc-->>API: TaskEntity
    API-->>ReactUI: HTTP 200 OK
    ReactUI-->>Manager: Trigger review notification: "Deliverable Ready for Review"

    %% Manager evaluation
    Manager->>ReactUI: Open task detail in "In Review" column to inspect deliverable
    alt Outcome A: Deliverable Approved
        Manager->>ReactUI: Click "Approve Completion"
        ReactUI->>API: PATCH /api/tasks/{id}/status { status: 'DONE' }
        API->>TaskSvc: complete_task(task_id, manager_id)
        TaskSvc->>Repo: update_task_status(task_id, 'DONE')
        TaskSvc->>TaskSvc: recalculate_project_velocity(project_id)
        Repo->>DB: UPDATE tasks SET status='DONE'
        DB-->>Repo: OK
        API-->>ReactUI: HTTP 200 OK (Updated Velocity)
        ReactUI->>ReactUI: Task card moves to "Done", project progress increments
    else Outcome B: Deliverable Rejected (Rework Requested via Parent-Child)
        Manager->>ReactUI: Enter feedback notes & Click "Request Rework"
        ReactUI->>API: POST /api/tasks/{id}/rework { feedback, rework_deadline }
        API->>TaskSvc: request_rework(parent_task_id, feedback, rework_deadline)
        TaskSvc->>Repo: create_child_rework_task(parent_task_id, feedback)
        Repo->>DB: INSERT INTO tasks (parent_id=old_id, status='TODO', title='[Rework] ...')
        Repo->>DB: UPDATE tasks SET status='ON_GOING' WHERE id=parent_task_id
        DB-->>Repo: OK
        API-->>ReactUI: HTTP 201 Created (Child Task)
        ReactUI-->>Member: Alert: "Task returned with requested modifications"
        ReactUI->>ReactUI: Child rework task appears in "To Do" tied to parent
    end
```

---

#### Scenario 10: Auto-Sprint Division (UC: Auto-Sprint Division)

This scenario formalizes the automated sprint allocation workflow according to **UC: Auto-Sprint Division**. When a project backlog contains unassigned tasks, the Project Manager can leverage the integrated LLM to automatically divide and schedule tasks into coherent sprints based on estimated workloads, dependencies, and project timeline parameters:
1. **Backlog Inspection:** The manager requests automated sprint division via the web workspace. The backend queries SQL Server for all project tasks that have not yet been assigned to any sprint (`sprint_id IS NULL`).
2. **AI-Driven Partitioning & Assignment:** The backend passes the unassigned backlog corpus and timeline constraints into `ILLMService`. The model groups tasks into sensible sprint increments. The backend writes the sprint allocations atomically into SQL Server (`INSERT INTO sprints` and `UPDATE tasks SET sprint_id = ...`) and returns the partitioned structure directly to the Kanban board without triggering report generation.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Project Manager
    participant ReactUI as React Frontend
    participant API as FastAPI ProjectRouter
    participant Svc as ProjectService
    participant LLM as ILLMService
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    Manager->>ReactUI: Click "Auto-Divide Tasks into Sprints"
    ReactUI->>API: POST /api/projects/{project_id}/auto-sprint
    API->>Svc: auto_partition_sprints(project_id)
    
    %% Step 1: Fetch unassigned backlog tasks
    Svc->>Repo: get_backlog_tasks(project_id)
    Repo->>DB: SELECT * FROM tasks WHERE project_id = ? AND sprint_id IS NULL
    DB-->>Repo: Return unassigned backlog tasks
    Repo-->>Svc: Backlog task list
    
    alt No backlog tasks available
        Svc-->>API: EmptyBacklogException
        API-->>ReactUI: HTTP 400 Bad Request { detail: "No unassigned backlog tasks found" }
        ReactUI-->>Manager: Display notification: "All tasks are already allocated to sprints"
    else Backlog tasks present
        %% Step 2: AI Partitioning
        Svc->>LLM: partition_sprints(backlog_tasks, timeline_constraints)
        LLM-->>Svc: Proposed partitions (Sprint 1: [Task A, B], Sprint 2: [Task C, D])
        
        %% Step 3: Batch persist sprints and update tasks
        Svc->>Repo: batch_assign_sprints(project_id, sprint_allocations)
        Repo->>DB: INSERT INTO sprints (...) & UPDATE tasks SET sprint_id = ...
        DB-->>Repo: OK
        Svc-->>API: SprintPartitionResponseDTO { sprints, assigned_task_count }
        API-->>ReactUI: HTTP 200 OK (Render partitioned sprints on Kanban)
        ReactUI-->>Manager: Display success notification and refresh sprint columns on Kanban board
    end
```

---

#### Scenario 11: Automated Report Generation & Export (UC: Automated Report Generation)

This scenario formalizes the progress report generation and export workflow according to **UC: Automated Report Generation**. Users can configure customized project progress reports across multiple analytical modules and export them into industry-standard document formats without altering live workspace state:
1. **Module & Parameter Selection:** The user navigates to the Report Generation section and selects desired analytical modules (such as **Sprint Velocity**, **Quality & Rework Audit**, **Team Capability**, and **Inactivity & Risk**) along with the target file format (`.tex` LaTeX, `.md` Markdown, or `.csv`).
2. **Aggregation & File Compilation:** The backend queries SQL Server to aggregate task completion rates, rework history, and sprint velocity metrics. If sufficient activity data exists, the backend compiles the formatted report document and uploads it to Cloudflare R2 object storage, returning a pre-signed download URL that triggers an automatic browser download.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Team Member
    participant ReactUI as React Frontend
    participant API as FastAPI ReportRouter
    participant Svc as ProjectService
    participant Storage as IStorageService (Cloudflare R2)
    participant Repo as SQLServerTaskRepository
    participant DB as SQL Server DB (SSMS)

    User->>ReactUI: Select report modules (Velocity, Rework, Capability) & Format (.tex / .md / .csv)
    User->>ReactUI: Click "Generate & Export Report"
    ReactUI->>API: POST /api/reports/generate { project_id, modules, format }
    API->>Svc: generate_progress_report(project_id, modules, format)
    
    %% Step 1: Metric Aggregation from Database
    Svc->>Repo: aggregate_project_metrics(project_id, modules)
    Repo->>DB: SELECT tasks, rework_history, sprint_velocity FROM tasks WHERE project_id = ?
    DB-->>Repo: Return activity metrics
    Repo-->>Svc: Aggregated metrics data
    
    alt Insufficient activity data for selected scope
        Svc-->>API: InsufficientDataException
        API-->>ReactUI: HTTP 400 Bad Request { detail: "Insufficient project data for selected scope" }
        ReactUI-->>User: Prompt to adjust timeframe or sprint parameters
    else Sufficient data present
        %% Step 2: Document Compilation & Storage Upload
        Svc->>Svc: compile_report_file(metrics, format)
        Svc->>Storage: upload_file(report_bytes, filename)
        Storage-->>Svc: Return pre-signed download URL (Cloudflare R2)
        Svc-->>API: ReportResponseDTO { download_url, filename, generated_at }
        API-->>ReactUI: HTTP 200 OK (Trigger browser download)
        ReactUI-->>User: Automatically trigger file download & display report summary card
    end
```

---

### 3.5. LOGICAL VIEW

The Logical View represents the conceptual foundation of the software system, formalizing object-oriented domain models, entity state representations, and clean architectural boundaries. By applying the **Hexagonal Lite (Ports & Adapters)** architectural pattern, this view illustrates how core application business logic is rigorously isolated from external databases, messaging platforms, and third-party AI APIs through abstract interfaces and dependency inversion.

#### 3.5.1. Logical Layered Architecture (Hexagonal Lite)

```mermaid
flowchart TB
    %% STYLING
    classDef client fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0F172A;
    classDef pres fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#0F172A;
    classDef app fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#0F172A;
    classDef ports fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,stroke-dasharray: 5 5,color:#0F172A;
    classDef infra fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#0F172A;
    classDef ext fill:#F1F5F9,stroke:#64748B,stroke-width:2px,color:#334155;

    %% CLIENT LAYER
    subgraph CLIENT["1. CLIENT-SIDE LAYER (React Web SPA)"]
        direction LR
        UI_VIEWS["React Views & Components<br/>- KanbanBoardView<br/>- TaskDetailModal<br/>- MessageExtractionView<br/>- AISettingsModal (BYO-LLM)<br/>- DiscordLoginButton<br/>- TelegramLoginWidget"]:::client
        STATE_STORE["State Store<br/>- Zustand (Auth Token, User, UI State)<br/>- TanStack Query (Server Cache)"]:::client
        API_CLIENT["API Client<br/>- Axios HTTP Service (JWT Bearer)"]:::client
        
        UI_VIEWS <-->|State Bindings| STATE_STORE
        STATE_STORE <-->|Async Requests| API_CLIENT
    end

    API_CLIENT ==>|RESTful JSON Requests| PRESENTATION

    %% SERVER LAYER
    subgraph SERVER["SERVER-SIDE LAYER (FastAPI Core)"]
        
        %% PRESENTATION LAYER
        subgraph PRESENTATION["2. PRESENTATION LAYER (Web API Routers)"]
            ROUTERS["FastAPI API Routers<br/>- AuthRouter (/api/auth/login, /api/auth/register, /api/auth/forgot-password, /api/auth/reset-password)<br/>- ProjectRouter (/api/projects, /api/projects/{id}/summarize, /api/projects/{id}/auto-sprint)<br/>- TaskRouter (/api/tasks, /api/projects/{id}/tasks, /api/tasks/personal, /api/tasks/{id}/status, /api/tasks/{id}/rework)<br/>- ExtractionRouter (/api/extract)<br/>- ReportRouter (/api/reports/generate)<br/>- SettingsRouter (/api/settings)"]:::pres
        end

        %% APPLICATION / SERVICE LAYER
        subgraph APPLICATION["3. APPLICATION & SERVICE LAYER (Core Business Domain)"]
            direction TB
            SERVICES["Domain Services<br/>- AuthService<br/>- ProjectService<br/>- TaskService<br/>- AIExtractionService<br/>- MessageSyncService<br/>- LLMFactory"]:::app
            
            subgraph PORTS["Ports (Abstract Interfaces - Python ABC)"]
                PORT_AUTH["<< Port >> IAuthService"]:::ports
                PORT_REPO["<< Port >> ITaskRepository"]:::ports
                PORT_USER["<< Port >> IUserRepository"]:::ports
                PORT_CHAT["<< Port >> IChatSource"]:::ports
                PORT_AI["<< Port >> ILLMService"]:::ports
                PORT_STORAGE["<< Port >> IStorageService"]:::ports
            end

            SERVICES -->|Depends on| PORT_AUTH
            SERVICES -->|Depends on| PORT_REPO
            SERVICES -->|Depends on| PORT_USER
            SERVICES -->|Depends on| PORT_CHAT
            SERVICES -->|Depends on| PORT_AI
            SERVICES -->|Depends on| PORT_STORAGE
        end

        ROUTERS -->|Calls| SERVICES

        %% INFRASTRUCTURE & ADAPTERS
        subgraph INFRASTRUCTURE["4. INFRASTRUCTURE & ADAPTERS LAYER (External Drivers)"]
            direction TB
            
            subgraph AUTH_ADAPTERS["Auth Adapters (Multi-Provider)"]
                ADAPT_DISCORD_AUTH["DiscordOAuth2Adapter"]:::infra
                ADAPT_TELEGRAM_AUTH["TelegramAuthAdapter"]:::infra
            end

            subgraph DB_ADAPTERS["Persistence Adapters"]
                ADAPT_SQLSERVER["SQLServerTaskRepository"]:::infra
                ADAPT_SQLSERVER_USER["SQLServerUserRepository"]:::infra
            end

            subgraph CHAT_ADAPTERS["Chat Adapters"]
                ADAPT_DISCORD["DiscordBotAdapter (PA3 Active)"]:::infra
                ADAPT_TELEGRAM["TelegramAdapter (PA4 Stub)"]:::infra
            end

            subgraph AI_ADAPTERS["AI & LLM Adapters"]
                ADAPT_GEMINI["GeminiAPIAdapter (Primary)"]:::infra
                ADAPT_QWEN["QwenLocalAdapter (Offline)"]:::infra
                ADAPT_AIFIT["AIFITHCMUSAdapter (Waiting)"]:::infra
                ADAPT_CUSTOM["CustomOpenAIAdapter (BYO-LLM)"]:::infra
            end

            subgraph STORAGE_ADAPTERS["Storage Adapters"]
                ADAPT_R2["CloudflareR2Adapter"]:::infra
            end
        end

        %% DEPENDENCY INVERSION (DIP)
        ADAPT_DISCORD_AUTH -.->|implements| PORT_AUTH
        ADAPT_TELEGRAM_AUTH -.->|implements| PORT_AUTH
        ADAPT_SQLSERVER -.->|implements| PORT_REPO
        ADAPT_SQLSERVER_USER -.->|implements| PORT_USER
        ADAPT_DISCORD -.->|implements| PORT_CHAT
        ADAPT_TELEGRAM -.->|implements| PORT_CHAT
        ADAPT_GEMINI -.->|implements| PORT_AI
        ADAPT_QWEN -.->|implements| PORT_AI
        ADAPT_AIFIT -.->|implements| PORT_AI
        ADAPT_CUSTOM -.->|implements| PORT_AI
        ADAPT_R2 -.->|implements| PORT_STORAGE
    end

    %% EXTERNAL SYSTEMS
    subgraph EXTERNAL["EXTERNAL SERVICES"]
        EXT_DISCORD_AUTH["Discord OAuth2 Server"]:::ext
        EXT_TELEGRAM_AUTH["Telegram Login Gateway / Bot"]:::ext
        EXT_SQLSERVER[("Microsoft SQL Server<br/>(Managed via SSMS)")]:::ext
        EXT_DISCORD["Discord API / Gateway"]:::ext
        EXT_GEMINI["Google Gemini API Cloud"]:::ext
        EXT_OLLAMA["Local Ollama Service"]:::ext
        EXT_R2[("Cloudflare R2 Bucket")]:::ext
    end

    ADAPT_DISCORD_AUTH <--> EXT_DISCORD_AUTH
    ADAPT_TELEGRAM_AUTH <--> EXT_TELEGRAM_AUTH
    ADAPT_SQLSERVER <--> EXT_SQLSERVER
    ADAPT_SQLSERVER_USER <--> EXT_SQLSERVER
    ADAPT_DISCORD <--> EXT_DISCORD
    ADAPT_GEMINI <--> EXT_GEMINI
    ADAPT_CUSTOM <--> EXT_OLLAMA
    ADAPT_R2 <--> EXT_R2
```

---

#### 3.5.2. Core Domain Class Diagram (UML Representation)

```mermaid
classDiagram
    %% ================= PORTS (INTERFACES) =================
    class ITaskRepository {
        <<interface>>
        +save_task(task: TaskEntity) TaskEntity
        +get_tasks_by_project(project_id: str) List~TaskEntity~
        +get_personal_tasks(user_id: str, project_id: str) List~TaskEntity~
        +update_task_status(task_id: str, new_status: str) TaskEntity
        +delete_task(task_id: str) bool
        +save_resource(task_id: str, link: str) ResourceEntity
        +get_project_by_id(project_id: str) Optional~ProjectEntity~
        +create_project(project: ProjectEntity) ProjectEntity
        +save_sprints(project_id: str, sprints: List~SprintEntity~) bool
    }

    class IUserRepository {
        <<interface>>
        +get_by_username(username: str) Optional~UserEntity~
        +create_user(user: UserEntity) UserEntity
        +get_by_id(user_id: str) Optional~UserEntity~
        +update_password(username: str, hashed_password: str) bool
        +get_project_members(project_id: str) List~ProjectMemberEntity~
        +add_project_member(member: ProjectMemberEntity) bool
    }

    class IChatSource {
        <<interface>>
        +fetch_channel_messages(channel_id: str, limit: int) List~MessageDTO~
        +verify_channel_access(channel_id: str) bool
    }

    class ILLMService {
        <<interface>>
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +summarize_conversation(messages_text: str, previous_summary: Optional~str~) str
        +partition_sprints(tasks: List~TaskEntity~, sprint_constraints: dict) List~SprintDTO~
        +test_connection() bool
    }

    class IStorageService {
        <<interface>>
        +upload_file(file_bytes: bytes, file_name: str, content_type: str) str
        +download_file(file_key: str) bytes
        +get_file_url(file_key: str) str
        +generate_presigned_download_url(file_key: str, expiration: int) str
        +generate_presigned_upload_url(file_key: str, expiration: int) str
        +delete_file(file_key: str) bool
    }

    %% ================= ADAPTERS (IMPLEMENTATIONS) =================
    class SQLServerTaskRepository {
        -db_session: Session
        +save_task(task: TaskEntity) TaskEntity
        +get_tasks_by_project(project_id: str) List~TaskEntity~
        +get_personal_tasks(user_id: str, project_id: str) List~TaskEntity~
        +update_task_status(task_id: str, new_status: str) TaskEntity
        +delete_task(task_id: str) bool
        +save_resource(task_id: str, link: str) ResourceEntity
        +get_project_by_id(project_id: str) Optional~ProjectEntity~
        +create_project(project: ProjectEntity) ProjectEntity
        +save_sprints(project_id: str, sprints: List~SprintEntity~) bool
    }

    class SQLServerUserRepository {
        -db_session: Session
        +get_by_username(username: str) Optional~UserEntity~
        +create_user(user: UserEntity) UserEntity
        +get_by_id(user_id: str) Optional~UserEntity~
        +update_password(username: str, hashed_password: str) bool
        +get_project_members(project_id: str) List~ProjectMemberEntity~
        +add_project_member(member: ProjectMemberEntity) bool
    }

    class DiscordBotAdapter {
        -bot_token: str
        +fetch_channel_messages(channel_id: str, limit: int) List~MessageDTO~
        +verify_channel_access(channel_id: str) bool
    }

    class TelegramAdapter {
        -bot_token: str
        +fetch_channel_messages(channel_id: str, limit: int) List~MessageDTO~
        +verify_channel_access(channel_id: str) bool
    }

    class GeminiAPIAdapter {
        -api_key: str
        -model_name: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +summarize_conversation(messages_text: str, previous_summary: Optional~str~) str
        +partition_sprints(tasks: List~TaskEntity~, sprint_constraints: dict) List~SprintDTO~
        +test_connection() bool
    }

    class CustomOpenAIAdapter {
        -base_url: str
        -api_key: str
        -model_name: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +summarize_conversation(messages_text: str, previous_summary: Optional~str~) str
        +partition_sprints(tasks: List~TaskEntity~, sprint_constraints: dict) List~SprintDTO~
        +test_connection() bool
    }

    class QwenLocalAdapter {
        -ollama_endpoint: str
        +extract_tasks(messages_text: str) List~ExtractedTaskDTO~
        +summarize_conversation(messages_text: str, previous_summary: Optional~str~) str
        +partition_sprints(tasks: List~TaskEntity~, sprint_constraints: dict) List~SprintDTO~
        +test_connection() bool
    }

    class CloudflareR2Adapter {
        -account_id: str
        -access_key_id: str
        -secret_access_key: str
        -bucket_name: str
        -s3_client: Any
        +upload_file(file_bytes: bytes, file_name: str, content_type: str) str
        +download_file(file_key: str) bytes
        +get_file_url(file_key: str) str
        +generate_presigned_download_url(file_key: str, expiration: int) str
        +generate_presigned_upload_url(file_key: str, expiration: int) str
        +delete_file(file_key: str) bool
        -get_s3_client() Client
    }

    %% Realization (Adapters implement Ports)
    ITaskRepository <|.. SQLServerTaskRepository
    IUserRepository <|.. SQLServerUserRepository
    IChatSource <|.. DiscordBotAdapter
    IChatSource <|.. TelegramAdapter
    ILLMService <|.. GeminiAPIAdapter
    ILLMService <|.. CustomOpenAIAdapter
    ILLMService <|.. QwenLocalAdapter
    IStorageService <|.. CloudflareR2Adapter

    %% ================= DOMAIN SERVICES =================
    class AuthService {
        -user_repo: IUserRepository
        +register_user(username: str, password: str) UserEntity
        +login_user(username: str, password: str) TokenResponseDTO
        +verify_user_exists(username: str) bool
        +reset_password(username: str, new_password: str) bool
        +generate_jwt(user_id: str) str
    }

    class TaskService {
        -task_repo: ITaskRepository
        +create_task(dto: CreateTaskDTO) TaskEntity
        +create_manual_task(project_id: str, manager_id: str, dto: CreateManualTaskDTO) TaskEntity
        +create_personal_task(user_id: str, project_id: str, dto: CreatePersonalTaskDTO) TaskEntity
        +dispatch_approved_tasks(tasks: List~CreateTaskDTO~) List~TaskEntity~
        +move_task(task_id: str, status: str) TaskEntity
        +get_board_tasks(project_id: str) BoardDTO
    }

    class ProjectService {
        -task_repo: ITaskRepository
        -llm_service: ILLMService
        -storage_service: IStorageService
        +create_project(name: str, platform: str, server_id: str, manager_id: str) ProjectDTO
        +auto_partition_sprints(project_id: str) List~SprintDTO~
        +generate_progress_report(project_id: str, format: str) ReportDTO
    }

    class MessageSyncService {
        -chat_sources: List~IChatSource~
        +sync_messages(source_type: str, channel_id: str, limit: int) List~MessageDTO~
        +filter_noise_and_deduplicate(messages: List~MessageDTO~) List~MessageDTO~
    }

    class AIExtractionService {
        -chat_source: IChatSource
        -llm_factory: LLMFactory
        -task_repo: ITaskRepository
        +extract_from_channel(channel_id: str, user_id: str) List~TaskEntity~
        +summarize_channel(channel_id: str, project_id: str) str
    }

    class LLMFactory {
        +get_adapter(user_settings: UserSettings) ILLMService
    }

    %% Service Dependencies on Ports
    AuthService --> IUserRepository
    TaskService --> ITaskRepository
    ProjectService --> ITaskRepository
    ProjectService --> ILLMService
    ProjectService --> IStorageService
    MessageSyncService --> IChatSource
    AIExtractionService --> IChatSource
    AIExtractionService --> ILLMService
    AIExtractionService --> ITaskRepository
    AIExtractionService --> LLMFactory
    LLMFactory ..> ILLMService

    %% ================= DOMAIN ENTITIES =================
    class TaskEntity {
        +id: str
        +project_id: str
        +user_id: Optional~str~
        +parent_task_id: Optional~str~
        +sprint_id: Optional~str~
        +purpose_id: Optional~str~
        +description: str
        +assigned_time: datetime
        +due_date: datetime
        +complete_time: Optional~datetime~
        +status: str
        +personal: int
    }

    class ResourceEntity {
        +id: str
        +task_id: str
        +link: str
    }

    class SprintEntity {
        +id: str
        +project_id: str
        +name: str
        +description: str
        +start_date: datetime
        +end_date: datetime
    }

    class PurposeEntity {
        +id: str
        +project_id: str
        +description: str
    }

    class UserEntity {
        +id: str
        +username: str
        +password_hash: str
        +avatar_url: Optional~str~
    }

    class ProjectMemberEntity {
        +project_id: str
        +user_id: str
        +messaging_account_id: str
        +role: Optional~str~
    }

    class ProjectEntity {
        +id: str
        +name: str
        +manager_id: str
        +server_id: str
        +platform: str
        +latest_summarization_time: Optional~datetime~
        +latest_summary: Optional~str~
    }

    %% Entity Relationships
    TaskEntity "1" -- "*" ResourceEntity : has resources
    TaskEntity "0..*" -- "0..1" TaskEntity : parent_task
    SprintEntity "1" -- "*" TaskEntity : contains
    PurposeEntity "1" -- "*" TaskEntity : aligns with
    ProjectEntity "1" -- "*" TaskEntity : tracks
    ProjectEntity "1" -- "*" ProjectMemberEntity : has members
    UserEntity "1" -- "*" ProjectMemberEntity : participates as
    ProjectEntity "1" -- "*" SprintEntity : divides into
    ProjectEntity "1" -- "*" PurposeEntity : defines

    TaskService ..> TaskEntity
    ProjectService ..> ProjectEntity
    AIExtractionService ..> ProjectEntity
    SQLServerTaskRepository ..> TaskEntity
    SQLServerTaskRepository ..> ProjectEntity
    SQLServerUserRepository ..> UserEntity
    SQLServerUserRepository ..> ProjectMemberEntity
    AuthService ..> UserEntity
```

>>>>>>> main
