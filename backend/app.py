from fastapi import FastAPI
from routes.health import router as health_router

app = FastAPI(title="EduForge API")

@app.get("/")
def root():
    return {"message": "EduForge backend is running"}

app.include_router(health_router)