"""CareerOops AI service.

Stateless: NestJS sends everything a task needs and stores what comes back.
The service never touches the database (docs/decisions/001-nestjs-python.md).
"""


def main() -> None:
    """Run the service with uvicorn on the configured host and port."""
    import uvicorn

    from careeroops_ai.settings import get_settings

    settings = get_settings()
    uvicorn.run(
        "careeroops_ai.app:app",
        host=settings.host,
        port=settings.port,
        reload=settings.reload,
    )
