FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
ENV GHOSTNET_DB=/data/ghostnet.db GHOSTNET_FILES=/data/files
EXPOSE 8000
# Les hébergeurs (Render, Railway, Fly.io…) indiquent le port dans $PORT ; 8000 sinon.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log --proxy-headers --forwarded-allow-ips=*"]
