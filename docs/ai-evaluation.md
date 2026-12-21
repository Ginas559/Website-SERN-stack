# Semantic search quality evaluation

`ai_service/evaluation.py` scores stored rankings against an approved
ground-truth file. It never calls the AI provider, so the score can be
reproduced offline once the rankings exist.

The dataset is `ai-data-staging/ground-truth-approved.json` (force-added: the
folder is gitignored for bulky checkpoints). It holds 32 mappings, each with the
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

| metric | all 32 | metadata rows (20) | plot-recall rows (12) |
| --- | --- | --- | --- |
| recall@1 | 0.969 | 1.000 | 0.917 |
| recall@5 | 1.000 | 1.000 | 1.000 |
| recall@10 | 1.000 | 1.000 | 1.000 |
| MRR | 0.975 | 1.000 | 0.933 |

## What the number does and does not prove

The 20 `metadata` rows were written from the target book's own description, and
that same description is what gets embedded, so a perfect score there only proves
the retrieval path is consistent end to end (export, embedding, index, search,
ranking) and that no document drowns out another. It says nothing about real
customer phrasing.

The 12 `plot_recall` rows are the meaningful ones: the query describes a story or
subject from memory and borrows no wording from the catalog, which is how people
search when they cannot remember a title ("the boy sold to a street performer with
a dog and a monkey, looking for his family in France" → *Không Gia Đình*; "secret
talks outside Paris with Kissinger" → *Các Cuộc Thương Lượng Giữa Lê Đức Thọ &
Kissinger Tại Paris*). Eleven of twelve hit at rank 1. The miss is `gt-43`
("my child learns slower than the class"): *Niềm vui của đứa trẻ khác biệt* landed
5th behind *Tâm Lý Học Đồng Hành*, which is thematically adjacent, so this is a
ranking-order gap rather than a retrieval failure.

## No confidence cutoff exists

`/search` returns the nearest topK books whatever the cosine score, so a query for
a book the store does not carry still gets a confident answer: "a robot cat from
the 22nd century helping a failing schoolboy" returns *Husky Và Sư Tôn Mèo Trắng
Của Hắn* at 0.637, and a boy-wizard-with-a-lightning-scar query returns *Kẻ Trộm Cà
Chua* at 0.630. A fixed threshold does not fix this — the good plot-recall hits
score 0.623-0.758 while non-matches reach 0.698, so the bands overlap. The honest
options are to surface `score` in the results and let the client show "không tìm
thấy cuốn nào thật khớp, thử tìm theo từ khóa", or to tune the cutoff against a
larger labelled set.


## Re-approval after a reseed

Book IDs are the ground truth, and a reseed renumbers them. The previous draft,
`ai-data-staging/ground-truth-review-5c.json`, pointed at titles that no longer
exist in the catalog (Dune, Sapiens, Clean Code, 1984, ...), so eight of its
twenty rows were reusable and twelve were rewritten. Any later reseed invalidates
the file the same way: re-check each `expected_book_ids` before trusting a score.
