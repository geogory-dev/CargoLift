FROM python:3.12-slim
WORKDIR /repo
COPY pipeline /repo/pipeline
COPY data /repo/data
COPY fixtures /repo/fixtures
COPY db /repo/db
RUN pip install --no-cache-dir /repo/pipeline
ENV PYTHONUNBUFFERED=1
ENTRYPOINT ["python", "-m", "cargolift"]
