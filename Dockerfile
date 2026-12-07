FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=7860 \
    MEDIA_STORAGE=db \
    MAX_UPLOAD_MB=50

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server ./server
COPY web ./web
COPY run.py .

RUN useradd -m -u 1000 user \
    && mkdir -p /app/data \
    && chown -R user:user /app

USER user

EXPOSE 7860

CMD ["sh", "-c", "uvicorn server.app:app --host 0.0.0.0 --port ${PORT:-7860} --ws-ping-interval 25 --ws-ping-timeout 25"]
