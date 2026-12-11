"""Coordinate project LLM eligibility, key rotation, fallback, and checkpoints."""

import asyncio
import logging
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone

from ...utils.config import GEMINI_API_KEYS, GEMINI_MODELS
from ..extraction.repository import ExtractionRepository
from ..messaging.service import MessagingService
from ..projects.repository import ProjectRepository
from ..summaries.repository import SummaryRepository
from .key_crypto import KeyProtection, KeyProtectionError
from .provider import Failure, GeminiProvider
from .run_repository import RunRepository, utc_naive

logger = logging.getLogger(__name__)

BATCH_SIZE = 50
DEFAULT_QUOTA_RETRY = 300
MAX_KEY_REVISIONS = 3


@dataclass(frozen=True)
class RunResult:
    status: str
    message: str
    reason: str | None = None
    retry_at: datetime | None = None


@dataclass(frozen=True)
class BatchResult:
    value: object = None
    key_id: int | None = None
    quota: bool = False
    credentials: bool = False
    changed: bool = False
    retry_seconds: int | None = None


class ProjectRuns:
    def __init__(
        self, repository=None, provider=None, *, clock=None, message_source=None,
        key_protection=KeyProtection, models=None, shared_keys=None,
    ):
        self.repository = repository if repository is not None else RunRepository()
        self.provider = provider if provider is not None else GeminiProvider()
        self.clock = clock if clock is not None else lambda: datetime.now(timezone.utc)
        self.message_source = message_source if message_source is not None else MessagingService
        self.key_protection = key_protection
        self.models = tuple(GEMINI_MODELS if models is None else models)
        configured_keys = GEMINI_API_KEYS if shared_keys is None else shared_keys
        self.shared_keys = tuple(dict.fromkeys(configured_keys))

    def now(self):
        return utc_naive(self.clock())

    async def due_jobs(self, project_id):
        return await asyncio.to_thread(self.repository.due_jobs, project_id, self.now())

    async def _keep_lease(self, project_id, token):
        while True:
            await asyncio.sleep(20)
            await asyncio.to_thread(self.repository.heartbeat, project_id, token, self.now())

    async def _messages(self, project_id, kind, claim):
        source = self.message_source()
        args = (claim.server_id, claim.cursor_time, claim.cursor_id, claim.message_limit)
        if claim.platform == "Discord":
            messages = await source.get_discord_ai_messages(
                project_id, *args, with_attachments=(kind == "extract")
            )
        elif claim.platform == "Telegram":
            messages = await asyncio.to_thread(
                source.get_telegram_ai_messages, *args, with_attachments=(kind == "extract")
            )
        else:
            raise ValueError("Unsupported messaging platform.")
        return messages[:claim.message_limit]

    async def _project_batch(self, project_id, token, snapshot, kind, batch, purposes, sprints):
        saw_quota = False
        saw_non_quota = False
        saw_credentials = False
        protection = self.key_protection()
        now = self.now()
        for row in snapshot.keys:
            key = None
            key_hit_quota = False
            key_hit_non_quota = False
            key_rejected = False
            for model in self.models:
                if snapshot.retry_at.get((row.id, model), now) > now:
                    key_hit_quota = True
                    continue
                if key is None:
                    key = protection.reveal(row.ciphertext)
                if not await asyncio.to_thread(
                    self.repository.key_revision_matches, project_id, token, snapshot.revision, self.now()
                ):
                    return BatchResult(changed=True)
                result = await asyncio.to_thread(
                    self.provider.generate, key, model, kind, batch, purposes, sprints
                )
                if result.failure is None:
                    return BatchResult(value=result.value, key_id=row.id)
                logger.info("project_ai_attempt project=%s source=byo model=%s outcome=%s",
                            project_id, model, result.failure.value)
                if result.failure == Failure.CREDENTIAL:
                    saw_credentials = True
                    key_rejected = True
                    break
                if result.failure == Failure.QUOTA:
                    key_hit_quota = True
                    now = self.now()
                    retry = now + timedelta(seconds=result.retry_seconds or DEFAULT_QUOTA_RETRY)
                    await asyncio.to_thread(
                        self.repository.record_quota, project_id, token, row.id, model, retry, now
                    )
                elif result.failure != Failure.MODEL:
                    key_hit_non_quota = True
            if not key_rejected:
                saw_quota |= key_hit_quota
                saw_non_quota |= key_hit_non_quota
        return BatchResult(
            quota=saw_quota and not saw_non_quota,
            credentials=saw_credentials and not saw_quota and not saw_non_quota,
        )

    async def _shared_batch(self, project_id, kind, batch, purposes, sprints):
        outcomes = []
        for key in self.shared_keys:
            for model in self.models:
                result = await asyncio.to_thread(
                    self.provider.generate, key, model, kind, batch, purposes, sprints
                )
                if result.failure is None:
                    return BatchResult(value=result.value)
                logger.info("project_ai_attempt project=%s source=shared model=%s outcome=%s",
                            project_id, model, result.failure.value)
                if result.failure == Failure.CREDENTIAL:
                    break
                if result.failure == Failure.QUOTA:
                    outcomes.append(result.retry_seconds or DEFAULT_QUOTA_RETRY)
        return BatchResult(retry_seconds=min(outcomes, default=None))

    @staticmethod
    def _save_batch(cursor, project_id, kind, result, batch):
        if kind == "summary":
            stamp = max(utc_naive(message["timestamp"]) for message in batch)
            SummaryRepository.insert_summary(cursor, project_id, result.text, stamp)
        elif result.no_task_reason is None:
            repository = ExtractionRepository()
            for task in result.tasks or []:
                repository.insert_candidate(cursor, task, project_id)

    async def run(self, project_id, kind, *, user_id=None):
        claim = await asyncio.to_thread(
            self.repository.claim, project_id, kind, self.now(), user_id=user_id
        )
        if claim.token is None:
            messages = {
                "busy": "An AI request is already processing for this project.",
                "cooldown": "The project AI cooldown has not elapsed.",
                "disabled": "This automation is disabled.",
                "not_due": "This automation is not due yet.",
            }
            return RunResult(claim.status, messages[claim.reason], claim.reason, claim.retry_at)

        heartbeat = asyncio.create_task(self._keep_lease(project_id, claim.token))
        result = RunResult("failed", "The AI request did not complete.", "ai_run_failed")
        called_at = None
        try:
            async with asyncio.timeout(300):
                result, called_at = await self._process(project_id, kind, claim, heartbeat)
        except KeyProtectionError:
            result = RunResult("failed", "A saved project AI key could not be read.", "ai_key_storage")
        except Exception as exc:
            logger.warning("project_ai_run_failed project=%s operation=%s error_type=%s",
                           project_id, kind, type(exc).__name__)
        finally:
            heartbeat.cancel()
            await asyncio.gather(heartbeat, return_exceptions=True)
            retry_at = await asyncio.to_thread(
                self.repository.finish, project_id, kind, claim.token, result.status, self.now(),
                called_at=called_at,
                retry_at=result.retry_at,
            )
            if retry_at is not None:
                result = replace(result, retry_at=retry_at)

        logger.info("project_ai_run project=%s operation=%s status=%s reason=%s",
                    project_id, kind, result.status, result.reason)
        return result

    async def _process(self, project_id, kind, claim, heartbeat):
        messages = await self._messages(project_id, kind, claim)
        if not messages:
            return RunResult("completed", "No new messages to process.", "no_messages"), None

        purposes, sprints = [], []
        if kind == "extract":
            project = ProjectRepository()
            purposes = await asyncio.to_thread(project.get_project_purpose_descriptions, project_id)
            sprints = await asyncio.to_thread(project.get_project_sprint_names, project_id)
            if purposes is None or sprints is None:
                raise ValueError("Project organization data is unavailable.")

        shared_revision = None
        can_dispatch_shared = bool(self.shared_keys and self.models)
        called_at = None
        for start in range(0, len(messages), BATCH_SIZE):
            if heartbeat.done():
                heartbeat.result()
            batch = messages[start:start + BATCH_SIZE]
            for _ in range(MAX_KEY_REVISIONS):
                snapshot = await asyncio.to_thread(
                    self.repository.keys, project_id, claim.token, self.now()
                )
                if snapshot.keys and snapshot.revision != shared_revision:
                    output = await self._project_batch(
                        project_id, claim.token, snapshot, kind, batch, purposes, sprints
                    )
                    if output.changed:
                        continue
                    if output.value is not None:
                        called_at = self.now()
                        break
                    if not output.quota:
                        reason = "ai_key_rejected" if output.credentials else "ai_provider_failed"
                        message = (
                            "Google no longer accepts the project's AI keys."
                            if output.credentials else "Project keys could not complete the AI request."
                        )
                        return RunResult("failed", message, reason), called_at

                dispatch_at = self.now()
                current, retry_at = await asyncio.to_thread(
                    self.repository.shared_gate, project_id, claim.token, snapshot.revision,
                    dispatch_at, reserve_dispatch=can_dispatch_shared,
                )
                if not current:
                    continue
                if retry_at is not None:
                    logger.info("project_ai_wait project=%s operation=%s source=shared", project_id, kind)
                    return RunResult("idle", "Shared AI limits apply. Wait for the project cooldown.",
                                     "cooldown", retry_at), called_at
                shared_revision = snapshot.revision
                if can_dispatch_shared:
                    called_at = dispatch_at
                output = await self._shared_batch(project_id, kind, batch, purposes, sprints)
                if output.value is None:
                    retry_at = (
                        self.now() + timedelta(seconds=output.retry_seconds)
                        if output.retry_seconds is not None else None
                    )
                    return RunResult("failed", "Shared AI could not complete the request.",
                                     "shared_ai_unavailable", retry_at), called_at
                called_at = self.now()
                break
            else:
                return RunResult("failed", "Project AI keys changed during the request.",
                                 "ai_keys_changed"), called_at

            end = batch[-1]
            position = (utc_naive(end["timestamp"]), int(end.get("message_id", end.get("id"))))

            def save(cursor):
                self._save_batch(cursor, project_id, kind, output.value, batch)

            await asyncio.to_thread(
                self.repository.commit_batch, project_id, kind, claim.token, output.key_id,
                position, save, self.now(),
            )
        return RunResult("completed", "AI request completed successfully."), called_at
