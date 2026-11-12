# CS300_Project

To run this project, you have to run through these steps, one by one

## Set Up and Guidelines:

### Step 1: Run Telegram Bot Server
Read and follow guidelines in ```/src/telegram_server/README.md```

### Step 2: Run backend
Read and follow guidelines in  ```/src/backend/README.md```

### Step 3: Run frontend
Read and follow guidelines in ```/src/frontend/README.md```

## Database
Beside the already running schema, I add three new schema for **Telegram Message Tracking, Temporarily Stored Discord Servers** and **Temporarily Stored Telegram Group**

```bash
create table Telegram_Message (
    id bigint identity(1,1) primary key,
    chat_id bigint,
    sender_id bigint,
    content nvarchar(255),
    timestamp nvarchar(30)
)

create table Temp_Discord_Server (
    id int identity(1,1) primary key,
    user_id int,
    server_id nvarchar(30),
    server_name nvarchar(30)

    forein key (user_id) references [User](id)
)

create table Temp_Telegram_Group(
    id bigint identity(1,1) primary key,
    chat_id bigint,
    chat_name nvarchar(50),
    user_id bigint,
    user_name nvarchar(30),
    role nvarchar(30)
)

create table Telegram_Attachments(
    id int identity(1,1) primary key,
    message_id bigint,
    url nvarchar(255),
    foreign key (message_id) Telegram_Message(id)
)
```