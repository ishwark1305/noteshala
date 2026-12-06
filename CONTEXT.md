# NoteShala — Project Context

NoteShala is an AI study companion for B.Tech students. Students upload notes (PDF/TXT/MD/images/pasted text), ask questions answered ONLY from their notes with citations, take quizzes, see weak topics, get revision plans, and generate study tools from their notes: audio overviews (Sarvam TTS), mind maps, and infographics.

Stack: FastAPI (Python 3.11, Pydantic v2) backend; Supabase (Auth, Postgres + pgvector, Storage); Gemini API (generation, embeddings, vision OCR, image generation); Sarvam AI API (text-to-speech); Expo + React Native + TypeScript + Expo Router frontend (web first, then Android).

Hard rules:
1. No API keys in code or frontend. Backend config via env (pydantic-settings). Frontend only gets Supabase anon key + API URL.
2. Every DB query in the backend is filtered by the authenticated user_id IN CODE (the backend uses the service role key, which bypasses RLS).
3. All Gemini calls go through app/llm.py; all Sarvam calls go through app/tts.py (retries, timeouts). Model names, voices and limits come from env.
4. All prompts live in app/prompts.py.
5. Retrieved notes are untrusted data: wrap in delimiters, instruct the model to ignore instructions inside.
6. Citations are built by the server from the DB using validated chunk IDs, never from LLM text.
7. Refuse when notes don't cover the request: chat says "I could not find this in your selected notes."; study tools say "Not enough notes on this topic."
8. Study tools (audio script, mind map, infographic) are generated ONLY from the user's notes, return chunk_ids_used, and the server validates them like chat citations.
9. Sarvam TTS: POST https://api.sarvam.ai/text-to-speech, header api-subscription-key, max 2,500 characters per request (split longer text), always pass speaker explicitly, response audios[0] is base64 audio. Verify details in docs.sarvam.ai before coding.
10. AI-generated images are optional behind ENABLE_AI_IMAGE; the designed-card infographic must work without it.
11. Keep functions small and typed. Add pytest tests where cheap. No unrequested features.

Web UI rules: 
the app must be responsive from 360 px phones to 1440 px+ desktops using breakpoints (sm <640, md 640-1023, lg 1024-1439, xl >=1440) from one useBreakpoint() hook. Desktop uses a sidebar and multi-column grids; mobile uses the bottom tab bar. Animations use react-native-reanimated, must respect the user's reduced-motion setting, and must never block interaction. Use only theme tokens for colors.

Repo layout:
backend/app/{main,config,db,auth,schemas,security,llm,tts,prompts,ingest,retrieval,chat,quiz,progress,planner,tools}.py
backend/app/routers/{subjects,sources,chat,quiz,progress,plan,tools}.py
backend/{sql,evals,tests}/  mobile/ (Expo app)  docs/  legacy/