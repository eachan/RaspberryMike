"""Use OpenAI to translate natural language into safe remote shell steps."""

from __future__ import annotations

import json
import re
from typing import Any

from openai import OpenAI

SYSTEM = """You are an expert Linux sysadmin for Raspberry Pi OS (Debian-based).
The user controls their home server via SSH from a Windows desktop app.
You must propose shell commands that are appropriate for a non-root user with sudo where needed.

Rules:
- Prefer idempotent, safe commands (systemctl, journalctl, apt, pip in venv, ls, df, etc.).
- Never delete user home directories or run `rm -rf /`.
- Avoid interactive prompts (use `-y` for apt when needed).
- If the request is dangerous or unclear, return an empty commands list and explain why.

Respond with JSON only, no markdown fences, using this shape:
{"explanation":"short text for the user","commands":["first command","second command"]}
Each command is executed sequentially in the same remote login shell (bash -lc) so you may use `cd` in one command and it will NOT persist; chain with `&&` in a single command string when order matters.
Keep the list small (usually 1-3 strings)."""


def natural_language_to_commands(
    client: OpenAI,
    model: str,
    user_text: str,
) -> tuple[str, list[str]]:
    resp = client.chat.completions.create(
        model=model,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": user_text.strip()},
        ],
        temperature=0.2,
    )
    raw = resp.choices[0].message.content or "{}"
    data: dict[str, Any]
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        m = re.search(r"\{[\s\S]*\}", raw)
        if not m:
            return "Could not parse model output.", []
        data = json.loads(m.group(0))
    explanation = str(data.get("explanation", "")).strip()
    cmds = data.get("commands")
    if not isinstance(cmds, list):
        return explanation or "No commands returned.", []
    out_cmds = [str(c).strip() for c in cmds if str(c).strip()]
    return explanation, out_cmds
