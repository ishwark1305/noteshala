from __future__ import annotations

from typing import Any, Iterator
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator
from supabase import Client

from app import llm
from app.db import get_supabase_client
from app.prompts import build_mindmap_prompt
from app.tools import (
    NotEnoughNotes,
    build_citations,
    gather_notes,
    run_asset_job,
    validate_chunk_ids,
)


class MindMapRequest(BaseModel):
    subject_id: UUID
    topic_id: UUID | None = None
    source_ids: list[UUID] | None = None
    max_nodes: int = Field(default=40, ge=2, le=40)


class MindMapNode(BaseModel):
    id: str | None = None
    label: str = Field(min_length=1)
    note: str = Field(min_length=1, max_length=140)
    chunk_ids: list[str] = Field(min_length=1)
    children: list[MindMapNode] = Field(default_factory=list)

    @field_validator("label")
    @classmethod
    def validate_label(cls, value: str) -> str:
        value = value.strip()
        if not value or len(value.split()) > 5:
            raise ValueError("Mind map labels must contain one to five words")
        if "\n" in value or "\r" in value:
            raise ValueError("Mind map labels must be on one line")
        return value

    @field_validator("note")
    @classmethod
    def validate_note(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Mind map notes must be a non-empty single line")
        if len(value) > 140:
            raise ValueError("Mind map notes must be at most 140 characters")
        return value


class MindMapTree(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    children: list[MindMapNode] = Field(min_length=1)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        value = value.strip()
        if not value or "\n" in value or "\r" in value:
            raise ValueError("Mind map title must be a non-empty single line")
        return value

    @model_validator(mode="after")
    def validate_tree_shape(self) -> MindMapTree:
        labels: set[str] = set()
        node_count = 1

        def visit(nodes: list[MindMapNode], depth: int) -> None:
            nonlocal node_count
            if nodes and depth > 3:
                raise ValueError("Mind map depth must not exceed three levels")
            for node in nodes:
                node_count += 1
                if node_count > 40:
                    raise ValueError("Mind map must contain at most 40 nodes")
                normalized_label = node.label.casefold()
                if normalized_label in labels:
                    raise ValueError("Mind map labels must not be duplicated")
                labels.add(normalized_label)
                visit(node.children, depth + 1)

        visit(self.children, 1)
        return self


def create_mindmap(
    chunks: list[dict[str, Any]],
    *,
    max_nodes: int = 40,
) -> tuple[MindMapTree, list[str]]:
    prompt = build_mindmap_prompt(chunks, max_nodes=max_nodes)
    schema_hint = (
        '{"title":"string","children":[{"label":"string","note":"string",'
        '"chunk_ids":["string"],"children":[]}]}; depth <= 3; node count <= '
        f"{max_nodes}, including root"
    )
    generated = MindMapTree.model_validate(llm.generate_json(prompt, schema_hint))
    if _count_nodes(generated) > max_nodes:
        raise ValueError(f"Mind map exceeds the {max_nodes} node limit")

    def clean_node(node: MindMapNode, node_id: str) -> MindMapNode | None:
        chunk_ids = validate_chunk_ids(node.chunk_ids, chunks)
        if not chunk_ids:
            return None
        children = []
        for child in node.children:
            child_id = f"{node_id}.{len(children) + 1}"
            cleaned_child = clean_node(child, child_id)
            if cleaned_child is not None:
                children.append(cleaned_child)
        return MindMapNode(
            id=node_id,
            label=node.label,
            note=node.note,
            chunk_ids=chunk_ids,
            children=children,
        )

    children = []
    for node in generated.children:
        node_id = f"n{len(children) + 1}"
        cleaned_node = clean_node(node, node_id)
        if cleaned_node is not None:
            children.append(cleaned_node)
    if not children:
        raise NotEnoughNotes()

    tree = MindMapTree(title=generated.title, children=children)
    citations: list[str] = []
    for node in _walk_nodes(tree.children):
        citations.extend(node.chunk_ids)
    union = list(dict.fromkeys(citations))
    return tree, union


def generate_mindmap_asset(
    asset_id: UUID,
    user_id: UUID,
    request: MindMapRequest,
) -> None:
    supabase = get_supabase_client()
    chunks = gather_notes(
        user_id,
        request.subject_id,
        topic_id=request.topic_id,
        source_ids=request.source_ids,
    )
    tree, chunk_ids = create_mindmap(chunks, max_nodes=request.max_nodes)
    content = tree.model_dump(exclude_none=True)
    (
        supabase.table("study_assets")
        .update(
            {
                "title": tree.title,
                "content": content,
                "chunk_ids": chunk_ids,
            }
        )
        .eq("id", str(asset_id))
        .eq("user_id", str(user_id))
        .execute()
    )


def run_mindmap_job(
    asset_id: UUID,
    user_id: UUID,
    request: MindMapRequest,
) -> None:
    run_asset_job(
        asset_id,
        lambda: generate_mindmap_asset(asset_id, user_id, request),
        user_id=user_id,
    )


def add_node_citations(
    content: dict[str, Any],
    user_id: UUID,
    supabase: Client,
) -> dict[str, Any]:
    tree = MindMapTree.model_validate(content)
    all_chunk_ids = list(
        dict.fromkeys(
            chunk_id
            for node in _walk_nodes(tree.children)
            for chunk_id in node.chunk_ids
        )
    )
    citation_rows = build_citations(user_id, all_chunk_ids, supabase)
    citations_by_id = {
        citation["chunk_id"]: citation for citation in citation_rows
    }

    def enrich(node: MindMapNode) -> dict[str, Any]:
        data = node.model_dump(exclude_none=True)
        data["citations"] = [
            citations_by_id[chunk_id]
            for chunk_id in node.chunk_ids
            if chunk_id in citations_by_id
        ]
        data["children"] = [enrich(child) for child in node.children]
        return data

    return {
        "title": tree.title,
        "children": [enrich(child) for child in tree.children],
    }


def format_mindmap_outline(content: dict[str, Any]) -> str:
    tree = MindMapTree.model_validate(content)
    lines = [f"# {tree.title}"]

    def append_nodes(nodes: list[MindMapNode], depth: int) -> None:
        for node in nodes:
            lines.append(f'{"  " * depth}- **{node.label}**: {node.note}')
            append_nodes(node.children, depth + 1)

    append_nodes(tree.children, 0)
    return "\n".join(lines)


def _count_nodes(tree: MindMapTree) -> int:
    return 1 + sum(1 for _ in _walk_nodes(tree.children))


def _walk_nodes(nodes: list[MindMapNode]) -> Iterator[MindMapNode]:
    for node in nodes:
        yield node
        yield from _walk_nodes(node.children)

