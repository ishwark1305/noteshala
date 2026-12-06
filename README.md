# NoteShala

An AI study companion that helps B.Tech students learn from their own notes.

## Features

- Note-based answers with server-validated citations
- Quizzes, weak-topic insights, and revision plans
- Study tools: audio overviews, mind maps, and designed or AI-generated infographics
- Per-user source, subject, topic, asset, and study-tool access controls
- Storage-backed audio and AI infographic assets with signed URLs

## Security

- All backend database reads and writes are scoped to the authenticated user in application code
- Gemini and Sarvam integrations run only on the backend; API keys are never returned to or stored by the mobile app
- Generated tool citations are validated against chunks retrieved from the user's own notes
- Uploads are type-checked and user-scoped; deleted sources mark dependent assets stale
- Study-tool generation is per-user rate limited: audio 5/hour, mindmap 10/hour, infographic 10/hour, and infographic-image 3/hour

## Tech stack

FastAPI, Supabase, Gemini, Sarvam AI, and Expo with React Native, TypeScript, and Expo Router.

**Status: in development**

V1: [campus-buddy](https://github.com/ishwark1305/campus-buddy)
