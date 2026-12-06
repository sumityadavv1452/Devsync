import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any, TypeVar

from fastapi import status
from openai import AsyncOpenAI
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.http_client import get_http_client
from app.models.ai_review import AIReview
from app.models.enums import TaskPriority, TaskStatus, TaskType
from app.models.project import Project
from app.models.task import Task
from app.schemas.ai import (
    AIFinding,
    AIProgressLLMOutput,
    AIProgressReport,
    AIReviewLLMOutput,
    AIReviewOut,
    ProgressMetrics,
)
from app.services.github_service import GitHubAPIError, github_service

TModel = TypeVar("TModel", bound=BaseModel)

GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

IGNORED_LOCKFILES = {
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "uv.lock",
    "poetry.lock",
    "cargo.lock",
    "composer.lock",
    "gemfile.lock",
}
IGNORED_SUFFIXES = (".min.js", ".min.css", ".map", ".svg", ".png", ".jpg", ".woff2")


class AIServiceError(Exception):
    """Domain error for AI configuration or provider failures."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _extract_diff_file_path(section: str) -> str:
    first_line = section.splitlines()[0] if section else ""
    match = re.search(r" b/(.+)$", first_line)
    if match:
        return match.group(1).strip()
    return first_line.strip()


def _should_ignore_file(file_path: str) -> bool:
    lower_path = file_path.lower()
    basename = lower_path.rsplit("/", 1)[-1]
    if basename in IGNORED_LOCKFILES:
        return True
    return lower_path.endswith(IGNORED_SUFFIXES)


def prepare_diff_for_ai(
    raw_diff: str, max_chars: int = 15000
) -> tuple[str, list[str]]:
    """Filter lockfiles/generated assets and safely truncate a unified PR diff."""
    if not raw_diff or not raw_diff.strip():
        return "", []

    sections = re.split(r"(?=^diff --git )", raw_diff, flags=re.MULTILINE)
    kept_sections: list[str] = []
    skipped_files: list[str] = []

    for section in sections:
        if not section.strip():
            continue
        file_path = _extract_diff_file_path(section)
        if _should_ignore_file(file_path):
            skipped_files.append(file_path)
            continue
        kept_sections.append(section)

    combined = "".join(kept_sections).strip()
    if not combined:
        return "", skipped_files

    if len(combined) > max_chars:
        combined = (
            combined[:max_chars]
            + "\n\n... [diff truncated at 15,000 chars for AI context budget]"
        )

    return combined, skipped_files


def serialize_ai_review(
    review: AIReview,
    *,
    cached: bool = False,
    posted_to_github: bool = False,
) -> AIReviewOut:
    """Deserialize stored AIReview row safely into AIReviewOut."""
    payload = review.findings_json
    quality_score = review.security_score
    raw_findings: list[Any] = []

    if isinstance(payload, dict):
        quality_score = int(payload.get("quality_score", review.security_score))
        raw_findings = list(payload.get("findings") or [])
    elif isinstance(payload, list):
        raw_findings = payload

    findings = [AIFinding.model_validate(item) for item in raw_findings]

    return AIReviewOut(
        id=review.id,
        project_id=review.project_id,
        pr_number=review.pr_number,
        pr_title=review.pr_title,
        commit_sha=review.commit_sha,
        summary=review.summary,
        security_score=review.security_score,
        quality_score=max(0, min(100, quality_score)),
        findings=findings,
        created_at=review.created_at,
        cached=cached,
        posted_to_github=posted_to_github,
    )


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _format_pr_markdown_comment(review: AIReviewOut) -> str:
    lines = [
        f"## DevSync AI Code Review (PR #{review.pr_number})",
        "",
        f"**Commit:** `{review.commit_sha[:7]}` | **Security Score:** `{review.security_score}/100` | **Quality Score:** `{review.quality_score}/100`",
        "",
        f"### Summary\n{review.summary}",
    ]
    if review.findings:
        lines.append("\n### Findings")
        for idx, finding in enumerate(review.findings, start=1):
            loc = f"`{finding.file_path}`"
            if finding.line_hint:
                loc += f" ({finding.line_hint})"
            lines.append(
                f"{idx}. **[{finding.severity}] [{finding.category}]** {loc}: {finding.issue}\n   - **Suggested fix:** `{finding.suggested_fix}`"
            )
    else:
        lines.append("\nNo critical issues or warnings detected.")
    return "\n".join(lines)


class AIService:
    """Async AI engine supporting OpenAI-compatible and Google Gemini APIs."""

    @staticmethod
    def _build_client() -> tuple[AsyncOpenAI, str]:
        http_client = get_http_client()
        if settings.OPENAI_API_KEY:
            kwargs: dict[str, Any] = {
                "api_key": settings.OPENAI_API_KEY,
                "http_client": http_client,
            }
            if settings.OPENAI_BASE_URL:
                kwargs["base_url"] = settings.OPENAI_BASE_URL
            return AsyncOpenAI(**kwargs), settings.AI_MODEL

        if settings.GEMINI_API_KEY:
            base_url = settings.OPENAI_BASE_URL or GEMINI_OPENAI_BASE_URL
            return (
                AsyncOpenAI(
                    api_key=settings.GEMINI_API_KEY,
                    base_url=base_url,
                    http_client=http_client,
                ),
                settings.AI_MODEL,
            )

        raise AIServiceError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "AI provider is not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in backend/.env.",
        )

    async def _call_llm_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_cls: type[TModel],
    ) -> TModel:
        client, model = self._build_client()
        schema_json = json.dumps(schema_cls.model_json_schema(), indent=2)
        full_system = (
            f"{system_prompt}\n\n"
            "You MUST respond with valid JSON matching this exact JSON Schema (no markdown fences, no commentary):\n"
            f"{schema_json}"
        )
        try:
            completion = await client.chat.completions.create(
                model=model,
                temperature=0.2,
                response_format={"type": "json_object"},
                messages=[
                    {"role": "system", "content": full_system},
                    {"role": "user", "content": user_prompt},
                ],
            )
            content = completion.choices[0].message.content or "{}"
            cleaned = _strip_json_fences(content)
            return schema_cls.model_validate_json(cleaned)
        except AIServiceError:
            raise
        except Exception as exc:
            raise AIServiceError(
                status.HTTP_502_BAD_GATEWAY,
                f"AI analysis failed: {exc}",
            ) from exc

    async def analyze_pull_request(
        self,
        db: AsyncSession,
        project: Project,
        github_token: str,
        pr_number: int,
        *,
        force: bool = False,
        post_comment: bool = False,
    ) -> AIReviewOut:
        if not project.github_repo_full_name:
            raise AIServiceError(
                status.HTTP_400_BAD_REQUEST,
                "Link a GitHub repository to this project before running AI code reviews.",
            )

        pr_meta = await github_service.get_pull_request_details(
            github_token, project.github_repo_full_name, pr_number
        )
        commit_sha = pr_meta["head_sha"]

        if not force:
            cached_row = (
                await db.execute(
                    select(AIReview)
                    .where(
                        AIReview.project_id == project.id,
                        AIReview.pr_number == pr_number,
                        AIReview.commit_sha == commit_sha,
                    )
                    .order_by(AIReview.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if cached_row is not None:
                return serialize_ai_review(cached_row, cached=True)

        raw_diff = await github_service.get_pr_diff(
            github_token,
            project.github_repo_full_name,
            pr_number,
            max_chars=40000,
        )
        prepared_diff, skipped_files = prepare_diff_for_ai(raw_diff, max_chars=15000)

        if not prepared_diff:
            skipped_note = (
                f" Skipped non-code/lockfiles: {', '.join(skipped_files[:5])}."
                if skipped_files
                else ""
            )
            llm_result = AIReviewLLMOutput(
                summary=(
                    f"Pull Request #{pr_number} ({pr_meta['title']}) contains no reviewable source code diff."
                    + skipped_note
                ),
                security_score=100,
                quality_score=100,
                findings=[],
            )
        else:
            system_prompt = (
                "You are a Principal Security & Software Architect reviewing a GitHub Pull Request diff. "
                "Identify real bugs, edge cases, security vulnerabilities, performance bottlenecks, and maintainability issues. "
                "Keep suggested_fix concise and actionable."
            )
            user_prompt = (
                f"Repository: {project.github_repo_full_name}\n"
                f"PR #{pr_number}: {pr_meta['title']}\n"
                f"Author: {pr_meta['author_login']}\n"
                f"Commit SHA: {commit_sha}\n"
                f"Description:\n{pr_meta['body'][:1500]}\n\n"
                f"Unified Diff:\n{prepared_diff}"
            )
            llm_result = await self._call_llm_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                schema_cls=AIReviewLLMOutput,
            )

        review = AIReview(
            project_id=project.id,
            pr_number=pr_number,
            pr_title=pr_meta["title"][:300],
            commit_sha=commit_sha[:64],
            summary=llm_result.summary,
            security_score=llm_result.security_score,
            findings_json={
                "quality_score": llm_result.quality_score,
                "findings": [f.model_dump() for f in llm_result.findings],
            },
        )
        db.add(review)
        await db.commit()
        await db.refresh(review)

        out = serialize_ai_review(review, cached=False)
        if post_comment:
            posted = await github_service.post_pr_comment(
                github_token,
                project.github_repo_full_name,
                pr_number,
                _format_pr_markdown_comment(out),
            )
            out.posted_to_github = posted

        return out

    async def analyze_project_progress(
        self,
        db: AsyncSession,
        project: Project,
        github_token: str | None = None,
    ) -> AIProgressReport:
        tasks = (
            await db.execute(select(Task).where(Task.project_id == project.id))
        ).scalars().all()

        now = datetime.now(timezone.utc)
        stale_cutoff = now - timedelta(days=5)

        total_tasks = len(tasks)
        completed_tasks = sum(1 for t in tasks if t.status == TaskStatus.DONE)
        in_review_tasks = sum(1 for t in tasks if t.status == TaskStatus.IN_REVIEW)
        open_bugs = sum(
            1
            for t in tasks
            if t.type == TaskType.BUG and t.status != TaskStatus.DONE
        )
        critical_bugs = sum(
            1
            for t in tasks
            if t.type == TaskType.BUG
            and t.priority == TaskPriority.CRITICAL
            and t.status != TaskStatus.DONE
        )

        stale_items: list[str] = []
        for task in tasks:
            if task.status != TaskStatus.DONE and task.updated_at is not None:
                updated = (
                    task.updated_at
                    if task.updated_at.tzinfo is not None
                    else task.updated_at.replace(tzinfo=timezone.utc)
                )
                if updated < stale_cutoff:
                    stale_items.append(
                        f"{project.key}-{task.task_number} ({task.status.value}, {task.priority.value}): {task.title}"
                    )

        commits_last_7_days = 0
        recent_commit_lines: list[str] = []
        if project.github_repo_full_name and github_token:
            try:
                commits = await github_service.get_repo_commits(
                    github_token, project.github_repo_full_name, limit=30
                )
                seven_days_ago = now - timedelta(days=7)
                for commit in commits:
                    if commit.committed_at is not None:
                        c_time = (
                            commit.committed_at
                            if commit.committed_at.tzinfo is not None
                            else commit.committed_at.replace(tzinfo=timezone.utc)
                        )
                        if c_time >= seven_days_ago:
                            commits_last_7_days += 1
                            recent_commit_lines.append(
                                f"- {commit.short_sha}: {commit.message.splitlines()[0]}"
                            )
            except GitHubAPIError:
                commits_last_7_days = 0

        prs_reviewed_by_ai = int(
            (
                await db.execute(
                    select(func.count(AIReview.id)).where(
                        AIReview.project_id == project.id
                    )
                )
            ).scalar_one()
        )

        metrics = ProgressMetrics(
            total_tasks=total_tasks,
            completed_tasks=completed_tasks,
            open_bugs=open_bugs,
            critical_bugs=critical_bugs,
            in_review_tasks=in_review_tasks,
            commits_last_7_days=commits_last_7_days,
            prs_reviewed_by_ai=prs_reviewed_by_ai,
        )

        status_breakdown: dict[str, int] = {}
        for s in TaskStatus:
            status_breakdown[s.value] = sum(1 for t in tasks if t.status == s)

        system_prompt = (
            "You are an Engineering Manager & Agile Delivery Coach analyzing sprint velocity and bottlenecks. "
            "Assess whether the project is ON_TRACK, AT_RISK, or BEHIND based on task completion, open critical bugs, "
            "stale tasks, and 7-day commit activity."
        )
        user_prompt = (
            f"Project: {project.name} ({project.key})\n"
            f"Linked Repo: {project.github_repo_full_name or 'None'}\n"
            f"Task Status Breakdown: {json.dumps(status_breakdown)}\n"
            f"Metrics: {metrics.model_dump_json()}\n"
            f"Stale Open Tasks (>5 days): {stale_items[:10] or ['None']}\n"
            f"Commits (Last 7 Days):\n"
            + ("\n".join(recent_commit_lines[:15]) or "No recent commits available")
        )

        llm_report = await self._call_llm_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            schema_cls=AIProgressLLMOutput,
        )

        return AIProgressReport(
            project_id=project.id,
            project_name=project.name,
            generated_at=now,
            health_status=llm_report.health_status,
            velocity_summary=llm_report.velocity_summary,
            bottlenecks=llm_report.bottlenecks,
            recommended_actions=llm_report.recommended_actions,
            metrics=metrics,
        )


ai_service = AIService()
