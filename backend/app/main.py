from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from uuid import UUID
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from fastapi import Request

from app.auth import AuthenticatedUser, get_current_user
from app.config import settings
from app.routers import chat, plan, progress, quiz, subjects, sources, tools
from app.security import limiter, log_security_event

app = FastAPI(title="NoteShala API")
app.state.limiter = limiter
def rate_limit_handler(request: Request, error: RateLimitExceeded):
    user_id = getattr(request.state, "authenticated_user_id", None)
    if user_id:
        try:
            log_security_event(
                UUID(user_id),
                "rate_limit",
                f"Study tool rate limit exceeded: {request.url.path}",
            )
        except Exception:
            pass
    return _rate_limit_exceeded_handler(request, error)


app.add_exception_handler(RateLimitExceeded, rate_limit_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(subjects.router)
app.include_router(sources.router)
app.include_router(chat.router)
app.include_router(quiz.router)
app.include_router(progress.router)
app.include_router(plan.router)
app.include_router(tools.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/me", response_model=AuthenticatedUser)
def me(current_user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    return current_user
