# Semantic search quality evaluation

`ai_service/evaluation.py` scores stored rankings against an approved
ground-truth file. It never calls the AI provider, so the score can be
reproduced offline once the rankings exist.

The dataset is `ai-data-staging/ground-truth-approved.json` (force-added: the
folder is gitignored for bulky checkpoints). It holds 20 mappings, each with the
description snippet that justifies the book ID. `evaluation.py` refuses to score
anything whose `evaluation_status` is not `approved`, so a draft file cannot
produce a number.

## Running it

```bash
.venv-ai/bin/python -m ai_service.rank_queries \
    --dataset ai-data-staging/ground-truth-approved.json \
    --output server/.dev-tools/rankings.json
.venv-ai/bin/python -m ai_service.evaluation \
    --dataset ai-data-staging/ground-truth-approved.json \
    --rankings server/.dev-tools/rankings.json
```

The first command posts each query to the running Python service (topK 10) and
writes the `{rankings: [{query_id, ranked_ids}]}` shape the harness expects. The
service must be up and the index current; run `npm run ai:reconcile` first if the
catalog changed.

## Measured result

With the index at 100 books and every query embedded by the live provider:

| metric | value |
| --- | --- |
| queries | 20 |
| recall@1 | 1.00 |
| recall@5 | 1.00 |
| recall@10 | 1.00 |
| MRR | 1.00 |

## What the number does and does not prove

Each query was written from the target book's own description, and the same
description is what gets embedded. The score therefore proves the retrieval path
is consistent end to end (export, embedding, index, search, ranking) and that no
document drowns out another. It does not prove that free-form customer phrasing
always works.

For that, eight queries were written without reusing any description wording.
All eight returned the intended book first: fear of judgement → *Dám bị ghét*,
understanding a partner → *Đọc Vị Tâm Lý Đàn Ông*, statistics basics → *Phân Tích
Dữ Liệu Với R*, parenting a teenager → *What's my teenager thinking?*, French
children's classic → *Không Gia Đình*, why men go silent → *Đọc Vị Tâm Lý Đàn
Ông*, older readers → *Đàn Ông U50*, speaking in meetings → *Nói Chuyện Là Bản
Năng*.

## Re-approval after a reseed

Book IDs are the ground truth, and a reseed renumbers them. The previous draft,
`ai-data-staging/ground-truth-review-5c.json`, pointed at titles that no longer
exist in the catalog (Dune, Sapiens, Clean Code, 1984, ...), so eight of its
twenty rows were reusable and twelve were rewritten. Any later reseed invalidates
the file the same way: re-check each `expected_book_ids` before trusting a score.
