```mermaid
flowchart TB
    %% STYLING
    classDef client fill:#E0F2FE,stroke:#0284C7,stroke-width:2px,color:#0F172A;
    classDef pres fill:#FEF3C7,stroke:#D97706,stroke-width:2px,color:#0F172A;
    classDef app fill:#DCFCE7,stroke:#16A34A,stroke-width:2px,color:#0F172A;
    classDef ports fill:#F3E8FF,stroke:#9333EA,stroke-width:2px,stroke-dasharray: 4 4,color:#0F172A;
    classDef infra fill:#FEE2E2,stroke:#DC2626,stroke-width:2px,color:#0F172A;
    classDef ext fill:#F1F5F9,stroke:#64748B,stroke-width:2px,color:#334155;

    %% 1. CLIENT LAYER
    subgraph CLIENT["1. CLIENT-SIDE LAYER (React 18+)"]
        direction LR
        UI["UI Views & Components<br/>(Kanban Board, Task Detail, Message Extraction)"]:::client
        STATE["State Management<br/>(Zustand Store + TanStack Query)"]:::client
        HTTP["API Service Client<br/>(Axios HTTP with JWT Bearer)"]:::client
        
        UI <-->|State Bindings| STATE
        STATE <-->|Async Requests| HTTP
    end

    %% 2. PRESENTATION LAYER
    subgraph PRESENTATION["2. PRESENTATION LAYER (FastAPI Web API)"]
        direction LR
        ROUTERS["API Routers<br/>(Auth, Projects, Tasks, Extraction, Reports, Settings)"]:::pres
        DTO["Validation & Schemas<br/>(Pydantic v2 DTOs)"]:::pres
        ROUTERS --- DTO
    end

    HTTP ==>|"RESTful JSON (HTTPS)"| ROUTERS

    %% 3. APPLICATION & CORE DOMAIN
    subgraph CORE["3. APPLICATION & CORE DOMAIN (Hexagonal Core)"]
        direction TB
        SERVICES["Domain Application Services<br/>(AuthService, ProjectService, TaskService, AIExtractionService, MessageSyncService)"]:::app
        
        subgraph PORTS["Abstract Ports (Python ABC Interfaces)"]
            direction LR
            P_AUTH["[Port]<br/>IAuthService"]:::ports
            P_REPO["[Port]<br/>ITask / IUserRepository"]:::ports
            P_CHAT["[Port]<br/>IChatSource"]:::ports
            P_AI["[Port]<br/>ILLMService"]:::ports
            P_STORAGE["[Port]<br/>IStorageService"]:::ports
        end
        
        SERVICES -->|Orchestrates| PORTS
    end

    ROUTERS -->|Invokes| SERVICES

    %% 4. INFRASTRUCTURE & ADAPTERS
    subgraph INFRA["4. INFRASTRUCTURE & ADAPTERS LAYER (External Drivers)"]
        direction LR
        A_AUTH["Auth Adapters<br/>(Discord OAuth2 / Telegram Widget)"]:::infra
        A_REPO["Persistence Adapters<br/>(SQLAlchemy SQL Server Repos)"]:::infra
        A_CHAT["Chat Adapters<br/>(Discord Bot / Telegram API)"]:::infra
        A_AI["AI Adapters<br/>(Gemini Cloud / Ollama / BYO-LLM)"]:::infra
        A_STORAGE["Storage Adapter<br/>(Cloudflare R2 Client)"]:::infra
    end

    P_AUTH -.->|implements| A_AUTH
    P_REPO -.->|implements| A_REPO
    P_CHAT -.->|implements| A_CHAT
    P_AI -.->|implements| A_AI
    P_STORAGE -.->|implements| A_STORAGE

    %% 5. EXTERNAL SERVICES
    subgraph EXTERNAL["5. EXTERNAL SERVICES & INFRASTRUCTURE"]
        direction LR
        EXT_AUTH["Identity Providers<br/>(Discord OAuth2 / Telegram)"]:::ext
        EXT_DB[("Microsoft SQL Server<br/>(Managed via SSMS)")]:::ext
        EXT_CHAT["Messaging Platforms<br/>(Discord Gateway & Telegram API)"]:::ext
        EXT_AI["AI Inference Providers<br/>(Google Gemini Cloud / Local Ollama)"]:::ext
        EXT_STORAGE[("Cloudflare R2<br/>(Object Storage)")]:::ext
    end

    A_AUTH <--> EXT_AUTH
    A_REPO <--> EXT_DB
    A_CHAT <--> EXT_CHAT
    A_AI <--> EXT_AI
    A_STORAGE <--> EXT_STORAGE
```