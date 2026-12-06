"""Faithfulness spot-check for generated study tools.

Usage:
  python backend/evals/tools_check.py --subject-id <uuid> --topic-id <uuid> (repeat five times)
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import llm
from app.audio import AudioRequest, create_audio_script
from app.infographic import InfographicRequest, create_infographic_spec
from app.mindmap import MindMapRequest, create_mindmap
from app.tools import gather_notes


def _flatten_output(tool: str, output: object) -> list[str]:
    if tool == "audio":
        script = output
        return [str(turn.text) for turn in getattr(script, "turns", [])]
    if tool == "mindmap":
        tree = output
        statements: list[str] = [str(tree.title)]

        def visit(nodes):
            for node in nodes:
                statements.extend([str(node.label), str(node.note)])
                visit(node.children)

        visit(tree.children)
        return statements

    spec = output
    statements = [str(spec.title), str(spec.subtitle)]
    statements.extend(str(point.heading) + ": " + str(point.text) for point in spec.key_points)
    statements.extend(str(formula) for formula in spec.formulas)
    if spec.steps:
        statements.extend(str(step.text) for step in spec.steps)
    if spec.compare:
        statements.extend([str(spec.compare.left), str(spec.compare.right)])
        statements.extend(
            f"{row.label}: {row.left} / {row.right}" for row in spec.compare.rows
        )
    if spec.exam_tip:
        statements.append(str(spec.exam_tip))
    return statements


def _judge(topic: str, tool: str, statements: list[str], chunks: list[dict]) -> dict:
    evidence = "\n\n".join(
        f"[chunk_id={chunk['id']}]\n{chunk['text']}" for chunk in chunks
    )
    prompt = (
        "Topic: " + topic
        + "\nTool: " + tool
        + "\nRetrieved evidence:\n"
        + evidence
        + "\nStatements to judge:\n"
        + json.dumps(statements, ensure_ascii=False)
        + "\nFor every statement, decide whether it is supported by the retrieved evidence. "
        "Do not use outside knowledge. Mark unsupported or fabricated statements as false."
    )
    response = llm.generate_json(
        prompt,
        '{"results":[{"statement":"string","supported":true,"reason":"string"}]}',
    )
    results = response.get("results", []) if isinstance(response, dict) else []
    normalized = [
        {
            "statement": str(row.get("statement", "")),
            "supported": bool(row.get("supported", False)),
            "reason": str(row.get("reason", "")),
        }
        for row in results
    ]
    return normalized


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--subject-id", required=True, type=UUID)
    parser.add_argument("--topic-id", required=True, action="append", type=UUID)
    parser.add_argument("--user-id", required=True, type=UUID)
    args = parser.parse_args()
    if len(args.topic_id) != 5:
        parser.error("Provide exactly five --topic-id values")

    supabase = None
    from app.db import get_supabase_client

    supabase = get_supabase_client()
    topic_rows = (
        supabase.table("topics")
        .select("id,name")
        .eq("user_id", str(args.user_id))
        .eq("subject_id", str(args.subject_id))
        .in_("id", [str(topic_id) for topic_id in args.topic_id])
        .execute()
    )
    names = {str(row["id"]): str(row["name"]) for row in topic_rows.data or []}

    judged: list[dict] = []
    for topic_id in args.topic_id:
        topic = names.get(str(topic_id), str(topic_id))
        chunks = gather_notes(
            args.user_id,
            args.subject_id,
            topic_id=topic_id,
        )
        audio, _ = create_audio_script(
            chunks,
            language_code="en-IN",
            style="narrator",
            length="short",
        )
        mindmap, _ = create_mindmap(chunks)
        infographic, _ = create_infographic_spec(chunks)
        for tool, output in (
            ("audio", audio),
            ("mindmap", mindmap),
            ("infographic", infographic),
        ):
            statements = _flatten_output(tool, output)
            judged.extend(
                {
                    "topic": topic,
                    "tool": tool,
                    **result,
                }
                for result in _judge(topic, tool, statements, chunks)
            )

    total = len(judged)
    supported = sum(1 for result in judged if result["supported"])
    percentage = round((supported / total * 100) if total else 0.0, 2)
    lines = [
        "# Study Tools Faithfulness Evaluation",
        "",
        f"Generated: {datetime.now(timezone.utc).isoformat()}",
        "",
        f"- **Supported:** {supported}/{total} ({percentage}%)",
        "",
        "## Flagged statements",
        "",
    ]
    flagged = [result for result in judged if not result["supported"]]
    if not flagged:
        lines.append("No unsupported statements found.")
    else:
        for result in flagged:
            lines.extend([
                f"- **{result['tool']} / {result['topic']}:** {result['statement']}",
                f"  - Reason: {result['reason']}",
            ])

    output_path = Path(__file__).resolve().parents[2] / "docs" / "tools-evaluation.md"
    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {output_path}")


if __name__ == "__main__":
    main()
