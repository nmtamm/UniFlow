# Stage 1: Build stage to compile pyodbc
FROM python:3.11-slim AS builder

WORKDIR /app

# Install compilation and ODBC development tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    unixodbc-dev \
    && rm -rf /var/lib/apt/lists/*

# Compile and build the pyodbc wheel package
RUN pip install --no-cache-dir wheel && \
    pip wheel --no-cache-dir --wheel-dir /app/wheels pyodbc

# Stage 2: Final lightweight image
FROM python:3.11-slim

WORKDIR /app

# Install standard runtime ODBC driver manager
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    unixodbc \
    gnupg \
    && . /etc/os-release \
    && curl -fsSL \
       "https://packages.microsoft.com/config/debian/${VERSION_ID%%.*}/packages-microsoft-prod.deb" \
       -o /tmp/packages-microsoft-prod.deb \
    && dpkg -i /tmp/packages-microsoft-prod.deb \
    && rm /tmp/packages-microsoft-prod.deb \
    && apt-get update \
    && ACCEPT_EULA=Y apt-get install -y --no-install-recommends \
       msodbcsql18 \
       libgssapi-krb5-2 \
       fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*


# Copy the pre-compiled pyodbc wheel from the builder stage
COPY --from=builder /app/wheels /app/wheels

# Install pyodbc cleanly without needing compilers in this final stage
RUN pip install --no-cache-dir /app/wheels/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
CMD ["python", "-m", "app.main"]