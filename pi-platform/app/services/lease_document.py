"""Extract plain text from lease PDF/DOCX for LLM parsing."""

from __future__ import annotations

import re
from pathlib import Path

from pypdf import PdfReader


def _normalize_whitespace(text: str) -> str:
    text = text.replace("\x00", " ")
    return re.sub(r"[ \t]+\n", "\n", text)


def pdf_to_text(path: Path) -> str:
    reader = PdfReader(str(path))
    parts: list[str] = []
    for page in reader.pages:
        parts.append(page.extract_text() or "")
    text = _normalize_whitespace("\n".join(parts))
    if len(text.strip()) < 120:
        try:
            import pdfplumber

            with pdfplumber.open(str(path)) as pdf:
                alt = _normalize_whitespace("\n".join((p.extract_text() or "") for p in pdf.pages))
            if len(alt.strip()) > len(text.strip()):
                text = alt
        except Exception:
            pass
    return text


def docx_to_text(path: Path) -> str:
    import docx

    doc = docx.Document(str(path))
    parts: list[str] = []
    for p in doc.paragraphs:
        t = (p.text or "").strip()
        if t:
            parts.append(t)
    for table in doc.tables:
        for row in table.rows:
            cells = [(c.text or "").strip() for c in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    return _normalize_whitespace("\n".join(parts))


def document_to_text(path: Path) -> str:
    lower = path.name.lower()
    if lower.endswith(".pdf"):
        return pdf_to_text(path)
    if lower.endswith(".docx"):
        return docx_to_text(path)
    raise ValueError("Expected .pdf or .docx")


def clip_text_for_llm(text: str, max_chars: int = 28000) -> str:
    t = text.strip()
    if len(t) <= max_chars:
        return t
    head = t[: 22000]
    tail = t[-6000:]
    return head + "\n\n--- [middle of document omitted] ---\n\n" + tail
