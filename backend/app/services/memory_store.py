"""Memory storage abstraction with Firestore and in-memory fallback."""

import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Protocol

from google.cloud import firestore

from app.core.config import Settings
from app.schemas.account import UserSetup
from app.schemas.memory import (
    CheckInRecord,
    CheckInRequest,
    MemoryResponse,
    SevenDaySummary,
    SyncedProfile,
)

logger = logging.getLogger(__name__)

USER_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
STORAGE_KEY_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,128}$")

_store_instance: "MemoryStore | None" = None


class InvalidUserIdError(ValueError):
    """Raised when user_id fails strict format validation."""


def validate_user_id(user_id: str) -> str:
    """Validate an anonymous user_id against path-safe regex rules.

    Args:
        user_id: Candidate user identifier.

    Returns:
        The validated user_id string.

    Raises:
        InvalidUserIdError: If user_id does not match `^[a-zA-Z0-9_-]{8,64}$`.
    """
    if not USER_ID_PATTERN.fullmatch(user_id):
        raise InvalidUserIdError(
            "Invalid user_id: must be 8-64 characters of letters, digits, '-' or '_'."
        )
    return user_id


def validate_storage_key(storage_key: str) -> str:
    """Validate an internal storage key (Firebase UID or prefixed guest key)."""
    if not STORAGE_KEY_PATTERN.fullmatch(storage_key):
        raise InvalidUserIdError("Invalid storage key format.")
    return storage_key


def _build_seven_day_summary(records: list[CheckInRecord]) -> SevenDaySummary:
    """Compute 7-day exposure and symptom metrics from check-in records.

    Args:
        records: Stored check-in records for a user.

    Returns:
        SevenDaySummary filtered to the trailing 7 UTC calendar days.
    """
    cutoff = (datetime.now(UTC).date() - timedelta(days=6)).isoformat()
    recent = sorted(
        (rec for rec in records if rec.date_key >= cutoff),
        key=lambda rec: rec.date_key,
    )
    days_logged = len(recent)
    if days_logged == 0:
        return SevenDaySummary(
            days_logged=0,
            avg_naqi=None,
            severe_days=0,
            mask_adherence_pct=0,
            recent_symptoms=[],
            checkins=[],
        )

    avg_naqi = round(sum(rec.naqi for rec in recent) / days_logged, 1)
    severe_days = sum(1 for rec in recent if rec.naqi > 300)
    mask_adherence_pct = round(
        (sum(1 for rec in recent if rec.wore_n95) / days_logged) * 100
    )

    seen_symptoms: list[str] = []
    for rec in recent:
        for sym in rec.symptoms:
            if sym != "none" and sym not in seen_symptoms:
                seen_symptoms.append(sym)

    return SevenDaySummary(
        days_logged=days_logged,
        avg_naqi=avg_naqi,
        severe_days=severe_days,
        mask_adherence_pct=mask_adherence_pct,
        recent_symptoms=seen_symptoms,
        checkins=recent,
    )


class MemoryStore(Protocol):
    """Protocol for 7-day exposure and profile persistence backends."""

    async def get_memory(self, user_id: str) -> MemoryResponse:
        """Retrieve saved profile and 7-day summary for user_id."""
        ...

    async def save_profile(
        self,
        user_id: str,
        profile: SyncedProfile,
    ) -> MemoryResponse:
        """Upsert user profile and return updated MemoryResponse."""
        ...

    async def log_checkin(
        self,
        user_id: str,
        checkin: CheckInRequest,
    ) -> MemoryResponse:
        """Upsert today's check-in by date_key and return updated MemoryResponse."""
        ...

    async def get_setup(self, user_id: str) -> UserSetup | None:
        """Retrieve rich V1 UserSetup for user_id, if saved."""
        ...

    async def save_setup(self, user_id: str, setup: UserSetup) -> UserSetup:
        """Upsert rich V1 UserSetup for user_id."""
        ...

    async def migrate_guest_data(
        self,
        guest_user_id: str,
        auth_user_id: str,
    ) -> None:
        """Migrate setup and check-ins from guest_user_id to auth_user_id."""
        ...


class InMemoryStore:
    """Thread-safe process-local memory store used when Firestore is disabled."""

    def __init__(self) -> None:
        """Initialize empty in-memory profile, setup, and check-in maps."""
        self._profiles: dict[str, SyncedProfile] = {}
        self._setups: dict[str, UserSetup] = {}
        self._checkins: dict[str, dict[str, CheckInRecord]] = {}

    async def get_memory(self, user_id: str) -> MemoryResponse:
        """Return stored profile and 7-day summary from memory.

        Args:
            user_id: Validated user or storage identifier.

        Returns:
            MemoryResponse with storage_backend='in_memory'.
        """
        validate_storage_key(user_id)
        records = list(self._checkins.get(user_id, {}).values())
        return MemoryResponse(
            user_id=user_id,
            storage_backend="in_memory",
            profile=self._profiles.get(user_id),
            summary=_build_seven_day_summary(records),
        )

    async def save_profile(
        self,
        user_id: str,
        profile: SyncedProfile,
    ) -> MemoryResponse:
        """Save user profile in memory and return updated MemoryResponse.

        Args:
            user_id: Validated user identifier.
            profile: Profile payload to persist.

        Returns:
            Updated MemoryResponse.
        """
        validate_storage_key(user_id)
        self._profiles[user_id] = profile
        return await self.get_memory(user_id)

    async def log_checkin(
        self,
        user_id: str,
        checkin: CheckInRequest,
    ) -> MemoryResponse:
        """Upsert today's check-in in memory and return updated MemoryResponse.

        Args:
            user_id: Validated user identifier.
            checkin: Daily exposure and symptom check-in.

        Returns:
            Updated MemoryResponse.
        """
        validate_storage_key(user_id)
        now = datetime.now(UTC)
        date_key = now.date().isoformat()
        record = CheckInRecord(
            **checkin.model_dump(),
            date_key=date_key,
            logged_at=now.isoformat(),
        )
        user_checkins = self._checkins.setdefault(user_id, {})
        user_checkins[date_key] = record
        return await self.get_memory(user_id)

    async def get_setup(self, user_id: str) -> UserSetup | None:
        """Return rich V1 UserSetup from memory, if saved."""
        validate_storage_key(user_id)
        return self._setups.get(user_id)

    async def save_setup(self, user_id: str, setup: UserSetup) -> UserSetup:
        """Save rich V1 UserSetup in memory with updated UTC timestamp."""
        validate_storage_key(user_id)
        stored = setup.model_copy(update={"updated_at": datetime.now(UTC).isoformat()})
        self._setups[user_id] = stored
        return stored

    async def migrate_guest_data(
        self,
        guest_user_id: str,
        auth_user_id: str,
    ) -> None:
        """Copy guest setup and check-ins into the authenticated account."""
        validate_storage_key(guest_user_id)
        validate_storage_key(auth_user_id)
        guest_setup = self._setups.get(guest_user_id)
        auth_setup = self._setups.get(auth_user_id)
        if guest_setup is not None and (
            auth_setup is None
            or (guest_setup.updated_at or "") > (auth_setup.updated_at or "")
        ):
            self._setups[auth_user_id] = guest_setup

        guest_profile = self._profiles.get(guest_user_id)
        if guest_profile is not None and auth_user_id not in self._profiles:
            self._profiles[auth_user_id] = guest_profile

        guest_checkins = self._checkins.get(guest_user_id, {})
        if guest_checkins:
            auth_checkins = self._checkins.setdefault(auth_user_id, {})
            for date_key, record in guest_checkins.items():
                if date_key not in auth_checkins:
                    auth_checkins[date_key] = record


class FirestoreMemoryStore:
    """Google Cloud Firestore (Native Mode) 7-day memory store."""

    def __init__(self, project_id: str = "") -> None:
        """Initialize Firestore AsyncClient.

        Args:
            project_id: Optional GCP project ID (uses default ADC if empty).
        """
        self._client = firestore.AsyncClient(
            project=project_id.strip() or None,
        )

    async def get_memory(self, user_id: str) -> MemoryResponse:
        """Fetch user profile and trailing 7-day check-ins from Firestore.

        Args:
            user_id: Validated user identifier.

        Returns:
            MemoryResponse with storage_backend='firestore'.
        """
        validate_storage_key(user_id)
        user_ref = self._client.collection("users").document(user_id)
        user_doc = await user_ref.get()
        profile: SyncedProfile | None = None
        if user_doc.exists:
            raw = user_doc.to_dict() or {}
            raw_profile = raw.get("profile")
            if isinstance(raw_profile, dict):
                profile = SyncedProfile.model_validate(raw_profile)

        cutoff = (datetime.now(UTC).date() - timedelta(days=6)).isoformat()
        query = user_ref.collection("checkins").where("date_key", ">=", cutoff)
        records: list[CheckInRecord] = []
        async for doc in query.stream():
            data = doc.to_dict()
            if isinstance(data, dict):
                records.append(CheckInRecord.model_validate(data))

        return MemoryResponse(
            user_id=user_id,
            storage_backend="firestore",
            profile=profile,
            summary=_build_seven_day_summary(records),
        )

    async def save_profile(
        self,
        user_id: str,
        profile: SyncedProfile,
    ) -> MemoryResponse:
        """Upsert user profile document in Firestore.

        Args:
            user_id: Validated user identifier.
            profile: Profile payload to persist.

        Returns:
            Updated MemoryResponse.
        """
        validate_storage_key(user_id)
        user_ref = self._client.collection("users").document(user_id)
        await user_ref.set(
            {
                "profile": profile.model_dump(),
                "updated_at": datetime.now(UTC).isoformat(),
            },
            merge=True,
        )
        return await self.get_memory(user_id)

    async def log_checkin(
        self,
        user_id: str,
        checkin: CheckInRequest,
    ) -> MemoryResponse:
        """Upsert today's check-in under users/{user_id}/checkins/{date_key}.

        Args:
            user_id: Validated user identifier.
            checkin: Daily exposure and symptom check-in.

        Returns:
            Updated MemoryResponse.
        """
        validate_storage_key(user_id)
        now = datetime.now(UTC)
        date_key = now.date().isoformat()
        record = CheckInRecord(
            **checkin.model_dump(),
            date_key=date_key,
            logged_at=now.isoformat(),
        )
        checkin_ref = (
            self._client.collection("users")
            .document(user_id)
            .collection("checkins")
            .document(date_key)
        )
        await checkin_ref.set(record.model_dump())
        return await self.get_memory(user_id)

    async def get_setup(self, user_id: str) -> UserSetup | None:
        """Fetch rich V1 UserSetup from Firestore, if present."""
        validate_storage_key(user_id)
        user_ref = self._client.collection("users").document(user_id)
        user_doc = await user_ref.get()
        if not user_doc.exists:
            return None
        raw = user_doc.to_dict() or {}
        raw_setup = raw.get("setup")
        if isinstance(raw_setup, dict):
            return UserSetup.model_validate(raw_setup)
        return None

    async def save_setup(self, user_id: str, setup: UserSetup) -> UserSetup:
        """Upsert rich V1 UserSetup document in Firestore."""
        validate_storage_key(user_id)
        stored = setup.model_copy(update={"updated_at": datetime.now(UTC).isoformat()})
        user_ref = self._client.collection("users").document(user_id)
        await user_ref.set(
            {
                "setup": stored.model_dump(),
                "updated_at": stored.updated_at,
            },
            merge=True,
        )
        return stored

    async def migrate_guest_data(
        self,
        guest_user_id: str,
        auth_user_id: str,
    ) -> None:
        """Copy guest setup and check-ins into the authenticated Firestore user."""
        validate_storage_key(guest_user_id)
        validate_storage_key(auth_user_id)
        guest_setup = await self.get_setup(guest_user_id)
        auth_setup = await self.get_setup(auth_user_id)
        if guest_setup is not None and (
            auth_setup is None
            or (guest_setup.updated_at or "") > (auth_setup.updated_at or "")
        ):
            await self.save_setup(auth_user_id, guest_setup)

        guest_mem = await self.get_memory(guest_user_id)
        auth_mem = await self.get_memory(auth_user_id)
        existing_dates = {rec.date_key for rec in auth_mem.summary.checkins}
        auth_ref = self._client.collection("users").document(auth_user_id)
        for rec in guest_mem.summary.checkins:
            if rec.date_key not in existing_dates:
                await (
                    auth_ref.collection("checkins")
                    .document(rec.date_key)
                    .set(rec.model_dump())
                )


def clear_memory_store_cache() -> None:
    """Reset the cached MemoryStore singleton (primarily for tests)."""
    global _store_instance
    _store_instance = None


def get_memory_store(settings: Settings) -> MemoryStore:
    """Return the active MemoryStore based on FIRESTORE_ENABLED.

    Args:
        settings: Application configuration.

    Returns:
        FirestoreMemoryStore when enabled and available, otherwise InMemoryStore.
    """
    global _store_instance
    if _store_instance is not None:
        return _store_instance

    if settings.firestore_enabled:
        try:
            _store_instance = FirestoreMemoryStore(project_id=settings.gcp_project_id)
            logger.info("Initialized FirestoreMemoryStore.")
            return _store_instance
        except Exception as exc:
            logger.warning(
                "Firestore initialization failed (%s); falling back to InMemoryStore.",
                exc,
            )

    _store_instance = InMemoryStore()
    return _store_instance
