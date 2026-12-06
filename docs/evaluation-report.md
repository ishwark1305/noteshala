# Chat Evaluation Report

No live evaluation has been run yet. Fill in the 40 questions in
`backend/evals/questions.json`, configure the backend Supabase and Gemini
environment, then run:

```text
python backend/evals/run_eval.py --subject-id <uuid> --user-id <uuid>
```

Faithfulness and answer accuracy use an LLM judge. `--limit N` runs only the
first N questions. Each run replaces this report with a hybrid+threshold
baseline and an ablation comparison.
