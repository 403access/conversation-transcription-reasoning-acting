"""Persistence for user-defined profiles.

Built-in profiles stay in Python modules. Custom profiles are written to
``<data_dir>/profiles.json`` by the dashboard and loaded on startup, so a
profile survives restarts without editing the repository or environment.
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
from collections.abc import Iterable
from pathlib import Path

from ctra.profiles.base import Profile

log = logging.getLogger(__name__)

PROFILES_FILENAME = "profiles.json"


class ProfileRegistry:
    """Built-in profiles plus the custom profiles loaded from disk."""

    def __init__(
        self,
        builtin: Iterable[Profile],
        custom: Iterable[Profile] = (),
        path: Path | None = None,
    ) -> None:
        self._builtin = tuple(builtin)
        self._builtin_ids = {profile.id for profile in self._builtin}
        self._custom: list[Profile] = []
        self._path = path
        for profile in custom:
            if profile.id in self._builtin_ids:
                log.warning("Custom profile id '%s' is reserved; ignoring", profile.id)
                continue
            self._replace(profile, persist=False)

    @classmethod
    def load(cls, builtin: Iterable[Profile], data_dir: Path) -> ProfileRegistry:
        path = Path(data_dir) / PROFILES_FILENAME
        custom: list[Profile] = []
        if path.exists():
            try:
                raw = json.loads(path.read_text())
                if not isinstance(raw, list):
                    raise ValueError("profiles.json must contain a list")
                for item in raw:
                    if not isinstance(item, dict):
                        continue
                    try:
                        custom.append(Profile.from_dict(item))
                    except (KeyError, TypeError, ValueError) as exc:
                        log.warning("Skipping invalid custom profile: %s", exc)
            except (OSError, ValueError) as exc:
                log.warning("Could not read %s: %s", path, exc)
        return cls(builtin, custom, path=path)

    @property
    def builtin(self) -> tuple[Profile, ...]:
        return self._builtin

    @property
    def custom(self) -> tuple[Profile, ...]:
        return tuple(self._custom)

    @property
    def profiles(self) -> tuple[Profile, ...]:
        return self._builtin + tuple(self._custom)

    def get(self, profile_id: str | None) -> Profile | None:
        if not profile_id:
            return None
        for profile in self._builtin:
            if profile.id == profile_id:
                return profile
        for profile in self._custom:
            if profile.id == profile_id:
                return profile
        return None

    def is_builtin(self, profile_id: str) -> bool:
        return profile_id in self._builtin_ids

    def add(self, profile: Profile) -> Profile:
        if self.is_builtin(profile.id):
            raise ValueError(f"Profile id '{profile.id}' is reserved")
        for existing in self._custom:
            if existing.id == profile.id:
                raise ValueError(f"Profile id '{profile.id}' already exists")
        self._custom.append(profile)
        self._persist()
        return profile

    def remove(self, profile_id: str) -> bool:
        if self.is_builtin(profile_id):
            raise ValueError(f"Profile id '{profile_id}' is built in")
        for index, profile in enumerate(self._custom):
            if profile.id == profile_id:
                del self._custom[index]
                self._persist()
                return True
        return False

    def _replace(self, profile: Profile, *, persist: bool = True) -> None:
        for index, existing in enumerate(self._custom):
            if existing.id == profile.id:
                self._custom[index] = profile
                break
        else:
            self._custom.append(profile)
        if persist:
            self._persist()

    def _persist(self) -> None:
        if self._path is None:
            return
        payload = [profile.to_dict() for profile in self._custom]
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                "w",
                dir=self._path.parent,
                prefix=".profiles-",
                suffix=".json",
                delete=False,
            ) as handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                temporary = Path(handle.name)
            os.replace(temporary, self._path)
        except OSError as exc:
            log.warning("Could not write %s: %s", self._path, exc)
