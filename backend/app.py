from fastapi import FastAPI

app = FastAPI(title="EduForge API")

@app.get("/")
def home():
    return {"message": "EduForge backend is running"}

@app.get("/health")
def health():
    return {"status": "OK"}