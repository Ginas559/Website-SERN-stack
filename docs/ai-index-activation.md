# AI index activation and rollback

The Python service loads `AI_DATA_DIR` once at startup. The default remains
`<project-root>/ai-data`, so existing deployments continue to use the current
production index.

No candidate is activated automatically. A candidate must be immutable,
validated, and explicitly selected by setting `AI_DATA_DIR`.

## Validation

Before selecting a candidate, validate it:

```text
python -m ai_service.activation <candidate-directory>
```

The command validates:

- manifest schema and model configuration;
- metadata and embedding artifact checksums;
- metadata IDs and source snapshot checksum;
- embedding shape, dtype, finite values and L2 normalization;
- FAISS index type, dimension, metric, vector count and ID mapping;
- FAISS vectors against the embedding matrix;
- runtime loader compatibility.

The command does not activate the candidate and does not modify any index.

## Windows development

In PowerShell:

```powershell
$env:AI_DATA_DIR = 'D:\path\to\ai-data-versions\<build-id>'
python -m ai_service.activation $env:AI_DATA_DIR
python -m uvicorn ai_service.app:app --host 127.0.0.1 --port 8001
```

Use an absolute path. Remove the override after testing:

```powershell
Remove-Item Env:AI_DATA_DIR
```

## Linux deployment

```bash
export AI_DATA_DIR=/srv/bookstore/ai-data-versions/<build-id>
python -m ai_service.activation "$AI_DATA_DIR"
python -m uvicorn ai_service.app:app --host 127.0.0.1 --port 8001
```

The deployment should set `AI_DATA_DIR` in its service environment and perform
a controlled service restart. Do not overwrite `ai-data` or a currently loaded
version directory.

## Rollback

Keep the previous validated immutable version directory available.

1. Set `AI_DATA_DIR` to the previous validated build directory.
2. Run `python -m ai_service.activation "$AI_DATA_DIR"`.
3. Perform the controlled service restart.
4. Confirm `/health` reports `indexLoaded=true` and the expected
   `indexedBooks`.

If validation fails, do not change the running service environment. Restore the
previous environment value and restart only through the normal deployment
procedure.
