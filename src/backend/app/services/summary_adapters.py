"""Concrete Discord/Telegram message source and Gemini LLM generator for AI Summary."""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime, timezone
from typing import Optional

from ..utils.config import GEMINI_API_KEYS
from .summary_provider import GeneratedSummary, SummaryMessage
from .summary_repository import ProjectSummary, SummaryError, utc

logger = logging.getLogger(__name__)


class PlatformSummaryMessageSource:
    """Fetches project messages strictly in (project.checkpoint, until] from Discord or Telegram."""

    def fetch(
        self, conn, project: ProjectSummary, until: datetime, limit: int
    ) -> list[SummaryMessage]:
        platform = (project.platform or "").strip().lower()
        if platform == "telegram":
            return self._fetch_telegram(conn, project.server_id, project.checkpoint, until, limit)
        if platform == "discord":
            return self._fetch_discord(project.server_id, project.checkpoint, until, limit)
        raise SummaryError(400, f"Unsupported project platform for summary: {project.platform}")

    @staticmethod
    def _fetch_telegram(
        conn,
        server_id: str,
        checkpoint: Optional[datetime],
        until: datetime,
        limit: int,
    ) -> list[SummaryMessage]:
        try:
            chat_id = int(str(server_id).strip())
        except ValueError as exc:
            raise SummaryError(400, f"Invalid Telegram chat ID: {server_id}") from exc

        where = ["[chat_id] = ?", "[timestamp] <= ?"]
        params: list = [chat_id, until.astimezone(timezone.utc).replace(tzinfo=None)]
        if checkpoint is not None:
            where.append("[timestamp] > ?")
            params.append(checkpoint.astimezone(timezone.utc).replace(tzinfo=None))

        rows = (
            conn.cursor()
            .execute(
                f"""SELECT [id], [content], [timestamp]
                FROM [Telegram_Message]
                WHERE {' AND '.join(where)}
                ORDER BY [timestamp] ASC, [id] ASC""",
                *params,
            )
            .fetchall()
        )
        return [
            {
                "id": str(row[0]),
                "content": row[1] or "",
                "timestamp": utc(row[2]).isoformat() if row[2] is not None else until.isoformat(),
            }
            for row in rows
        ]

    @staticmethod
    def _fetch_discord(
        server_id: str,
        checkpoint: Optional[datetime],
        until: datetime,
        limit: int,
    ) -> list[SummaryMessage]:
        from ..discord_bot.client import client

        if not client.is_ready():
            raise SummaryError(503, "Discord bot client is not ready yet.")
        try:
            guild_id = int(str(server_id).strip())
        except ValueError as exc:
            raise SummaryError(400, f"Invalid Discord server ID: {server_id}") from exc

        guild = client.get_guild(guild_id)
        if guild is None:
            raise SummaryError(503, f"Discord server {server_id} is not reachable by the bot.")

        async def _collect() -> list[SummaryMessage]:
            collected: list[SummaryMessage] = []
            after_dt = checkpoint.astimezone(timezone.utc) if checkpoint is not None else None
            before_dt = until.astimezone(timezone.utc)
            for channel in guild.text_channels:
                try:
                    async for msg in channel.history(
                        limit=None,
                        after=after_dt,
                        before=before_dt,
                        oldest_first=True,
                    ):
                        if getattr(msg.author, "bot", False):
                            continue
                        content = (msg.content or "").strip()
                        attachments = [a.url for a in getattr(msg, "attachments", [])]
                        if not content and not attachments:
                            continue
                        item: SummaryMessage = {
                            "id": str(msg.id),
                            "content": content or f"[Attachment: {', '.join(attachments)}]",
                            "timestamp": msg.created_at.astimezone(timezone.utc).isoformat(),
                        }
                        collected.append(item)
                except Exception as exc:
                    logger.warning("Skipping Discord channel %s: %s", getattr(channel, "id", "?"), exc)
            collected.sort(key=lambda m: m["timestamp"])
            return collected

        future = asyncio.run_coroutine_threadsafe(_collect(), client.loop)
        try:
            return future.result(timeout=20)
        except Exception as exc:
            logger.exception("Failed to fetch Discord messages for summary")
            raise SummaryError(502, "Failed to fetch messages from Discord.") from exc


class GeminiSummaryGenerator:
    """Generates incremental project summaries via Google Gemini."""

    def __init__(self, model: str = "gemini-3.5-flash-lite"):
        self.model = model

    def generate(
        self, previous: Optional[str], messages: list[SummaryMessage], depth: str
    ) -> GeneratedSummary:
        keys = [k for k in GEMINI_API_KEYS if k] or (
            [os.getenv("GEMINI_API_KEY")] if os.getenv("GEMINI_API_KEY") else []
        )
        if not keys:
            raise SummaryError(503, "GEMINI_API_KEY is not configured.")

        depth_guidance = {
            "concise": "Keep it concise (3-5 bullet points covering only key decisions and blockers).",
            "detailed": "Provide a thorough Markdown summary with Overview, Key Decisions, Task Updates, Open Questions, and Action Items.",
            "tasks_only": "Focus strictly on actionable tasks, owners, deadlines, and concrete next steps.",
        }.get(depth, "Provide a clear, structured Markdown summary.")

        transcript = "\n".join(
            f"- [{m.get('timestamp', '')}] {m.get('content', '').strip()}"
            for m in messages
        )
        previous_block = previous.strip() if previous and previous.strip() else "None (first summary)."
        prompt = (
            "You are UniFlow's project intelligence assistant.\n"
            f"Style instruction: {depth_guidance}\n"
            "Merge the new messages below into the previous summary, preserving still-relevant context "
            "and highlighting new decisions, progress, and blockers. Return only Markdown.\n\n"
            f"## Previous Summary\n{previous_block}\n\n"
            f"## New Messages ({len(messages)})\n{transcript}\n"
        )

        from google import genai

        last_exc: Optional[Exception] = None
        for api_key in keys:
            try:
                client = genai.Client(api_key=api_key)
                response = client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                )
                text = (getattr(response, "text", None) or "").strip()
                usage = getattr(response, "usage_metadata", None)
                tokens = int(getattr(usage, "total_token_count", 0) or 0) if usage else 0
                return GeneratedSummary(text=text, model=self.model, tokens_used=tokens)
            except Exception as exc:
                last_exc = exc
                logger.warning("Gemini summary attempt failed: %s", exc)

        raise SummaryError(502, f"AI summary generator failed: {last_exc}")
