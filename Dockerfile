FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml README.md requirements.txt ./
COPY companion ./companion
COPY admin_server.py ./admin_server.py
COPY admin ./admin
COPY server.py ./
RUN pip install --no-cache-dir -r requirements.txt

ENV MCP_HOST=0.0.0.0
ENV MCP_PORT=8000
ENV COMPANION_DATA_FILE=/data/mock_db.json
VOLUME ["/data"]
EXPOSE 8000

CMD ["python", "server.py", "--transport", "streamable-http"]
