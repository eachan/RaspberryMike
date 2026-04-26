"""SSH/SFTP helpers for the deploy manager."""

from __future__ import annotations

import io
import os
import shlex
from pathlib import Path
from typing import Callable

import paramiko
from paramiko import SSHClient
from scp import SCPClient


ProgressCallback = Callable[[str], None]


def _skip_data_upload_dir(rel: Path, local_root: Path) -> bool:
    """Do not upload SQLite DB / uploads: monorepo layout or pi-platform-only layout."""
    parts = rel.parts
    if not parts:
        return False
    root_name = local_root.resolve().name
    if root_name == "pi-platform" and parts[0] in ("data", "uploads"):
        return True
    for i in range(len(parts) - 1):
        if parts[i] == "pi-platform" and parts[i + 1] in ("data", "uploads"):
            return True
    return False


def connect_ssh(
    host: str,
    port: int,
    username: str,
    *,
    password: str | None = None,
    key_path: str | None = None,
) -> SSHClient:
    client = SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    pkey = None
    if key_path and Path(key_path).is_file():
        for loader in (
            paramiko.RSAKey.from_private_key_file,
            paramiko.Ed25519Key.from_private_key_file,
            paramiko.ECDSAKey.from_private_key_file,
        ):
            try:
                pkey = loader(key_path)
                break
            except Exception:
                continue
    client.connect(
        hostname=host,
        port=port,
        username=username,
        password=password if pkey is None else None,
        pkey=pkey,
        look_for_keys=False,
        allow_agent=False,
        timeout=20,
    )
    return client


def run_remote(
    client: SSHClient,
    command: str,
    log: ProgressCallback | None = None,
) -> tuple[int, str, str]:
    if log:
        log(f"$ {command}")
    stdin, stdout, stderr = client.exec_command(command, get_pty=True)
    _ = stdin
    out = stdout.read().decode(errors="replace")
    err = stderr.read().decode(errors="replace")
    code = stdout.channel.recv_exit_status()
    if log:
        if out.strip():
            log(out.rstrip())
        if err.strip():
            log(err.rstrip())
    return code, out, err


def upload_folder_sftp(
    client: SSHClient,
    local_root: Path,
    remote_root: str,
    log: ProgressCallback | None = None,
) -> str:
    """Upload a directory tree. Ensures remote_root exists via shell ``mkdir -p``.

    Returns the absolute remote path used for uploads (``~`` expanded, etc.).
    """

    rr = remote_root.rstrip("/")
    inner = f"mkdir -p {shlex.quote(rr)} && cd {shlex.quote(rr)} && pwd"
    mkdir_cmd = "bash -lc " + shlex.quote(inner)
    if log:
        log(f"$ {mkdir_cmd}")
    _stdin, stdout, stderr = client.exec_command(mkdir_cmd, get_pty=True)
    _ = _stdin
    mkdir_code = stdout.channel.recv_exit_status()
    mkdir_out = stdout.read().decode(errors="replace")
    mkdir_err = stderr.read().decode(errors="replace")
    if mkdir_code != 0:
        raise RuntimeError(
            f"Cannot create or enter remote directory {rr!r} (exit {mkdir_code}). "
            "Use a path under your SSH user's home (e.g. ~/morgan) if you cannot create the requested path. "
            f"{(mkdir_err or mkdir_out).strip()}"
        )
    lines = [ln.strip() for ln in mkdir_out.splitlines() if ln.strip()]
    rr_abs = lines[-1].rstrip("/") if lines else rr

    write_check = "bash -lc " + shlex.quote(f"test -w {shlex.quote(rr_abs)} && echo ok")
    if log:
        log(f"$ {write_check}")
    _stdin2, stdout2, stderr2 = client.exec_command(write_check, get_pty=True)
    _ = _stdin2
    w_code = stdout2.channel.recv_exit_status()
    w_err = stderr2.read().decode(errors="replace")
    w_out = stdout2.read().decode(errors="replace")
    if w_code != 0:
        raise PermissionError(
            f"Remote directory is not writable: {rr_abs!r} (SSH user cannot create files there). "
            f"Use a directory you own, e.g. ~/morgan or /home/<your_username>/morgan — not /home/pi/... unless you log in as pi. "
            f"{(w_err or w_out).strip()}"
        )

    sftp = client.open_sftp()

    def ensure_remote_dir(remote_dir: str) -> None:
        parts = remote_dir.strip("/").split("/")
        cur = ""
        for p in parts:
            if not p:
                continue
            cur = f"{cur}/{p}" if cur else f"/{p}"
            try:
                sftp.stat(cur)
            except OSError:
                try:
                    sftp.mkdir(cur)
                except OSError as exc:
                    raise RuntimeError(
                        f"SFTP could not create directory {cur!r}: {exc}. "
                        f"Parent should exist after mkdir -p {rr_abs!r}; check permissions."
                    ) from exc

    ensure_remote_dir(rr_abs)

    if log:
        log(
            "Skipping data/ and uploads/ under pi-platform (any layout) so the Pi keeps SQLite, API keys, and lease files."
        )

    skip_dirs = {".git", "__pycache__", "node_modules", ".venv", "dist"}
    for dirpath, dirnames, filenames in os.walk(local_root):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs]
        rel = Path(dirpath).relative_to(local_root)
        if _skip_data_upload_dir(rel, local_root):
            dirnames[:] = []
            continue
        rel_parts = [str(x) for x in rel.parts if x not in (".",)]
        remote_dir = "/".join([rr_abs] + rel_parts) if rel_parts else rr_abs
        ensure_remote_dir(remote_dir)
        for name in filenames:
            if name.endswith((".pyc", ".pyo")):
                continue
            if name == ".env":
                continue
            lp = Path(dirpath) / name
            if name == "app.db":
                if log:
                    log(f"skip {lp} (never overwrite remote SQLite from deploy)")
                continue
            if not lp.is_file():
                continue
            rp = f"{remote_dir}/{name}".replace("//", "/")
            if log:
                log(f"upload {lp} -> {rp}")
            try:
                sftp.put(str(lp), rp)
            except OSError as exc:
                if getattr(exc, "errno", None) == 13:
                    raise PermissionError(
                        f"Permission denied writing {rp!r}. The SSH user cannot upload to {rr_abs!r}. "
                        "Set Remote project path to a writable folder (e.g. ~/morgan)."
                    ) from exc
                raise

    sftp.close()
    return rr_abs


def scp_put_file(
    client: SSHClient,
    local_path: Path,
    remote_path: str,
    log: ProgressCallback | None = None,
) -> None:
    with SCPClient(client.get_transport()) as scp:
        if log:
            log(f"scp put {local_path} -> {remote_path}")
        scp.put(str(local_path), remote_path)


def scp_get_file(
    client: SSHClient,
    remote_path: str,
    local_path: Path,
    log: ProgressCallback | None = None,
) -> None:
    local_path.parent.mkdir(parents=True, exist_ok=True)
    with SCPClient(client.get_transport()) as scp:
        if log:
            log(f"scp get {remote_path} -> {local_path}")
        scp.get(remote_path, str(local_path))


def scp_put_stream(
    client: SSHClient,
    data: bytes,
    remote_path: str,
    log: ProgressCallback | None = None,
) -> None:
    bio = io.BytesIO(data)
    with SCPClient(client.get_transport()) as scp:
        if log:
            log(f"scp put (stream) -> {remote_path}")
        scp.putfo(bio, remote_path)
