# Architecture Version 4 Review
## 3.2
Overall system architecture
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

Compare localhost and server host
```mermaid

flowchart LR
    subgraph LOCAL["Configuration A: Local Evaluation"]
        LFE["React<br/>localhost:5173"]
        LBE["FastAPI<br/>localhost:8000"]
        LDB["SQL Server<br/>Remote via Tailscale"]
        LFE --> LBE
        LBE --> LDB
    end

    subgraph PROD["Configuration B: Future Deployment"]
        PFE["React<br/>Hosted Frontend"]
        PBE["FastAPI<br/>Hosted Backend"]
        PDB["SQL Server<br/>Configured Database Host"]
        PFE -->|"HTTPS / API"| PBE
        PBE --> PDB
    end

    SHARED["Shared External Services<br/>Cloudflare R2<br/>Gemini / Qwen endpoint<br/>Discord / Telegram"]

    LBE <-->|"Configured service endpoints"| SHARED
    PBE <-->|"Configured service endpoints"| SHARED

```