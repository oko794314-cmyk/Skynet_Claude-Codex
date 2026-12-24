# Only the account server: no agent, no access to anybody's computer.
FROM python:3.13-slim
WORKDIR /app
COPY deploy/accounts/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -r -u 10001 skynet && mkdir /data /backup && chown skynet /data /backup
COPY skynet_core/__init__.py skynet_core/
COPY skynet_core/accounts skynet_core/accounts
USER skynet
ENV PYTHONUNBUFFERED=1 SKYNET_ACCOUNTS_DIR=/data SKYNET_ACCOUNTS_BACKUP=/backup SKYNET_ACCOUNTS_HOST=0.0.0.0 SKYNET_ACCOUNTS_PROXY=1
CMD ["python", "-m", "skynet_core.accounts"]
HEALTHCHECK CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8790/v1/info', timeout=4)"
