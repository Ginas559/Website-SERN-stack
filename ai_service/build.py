import argparse
import json
from pathlib import Path

from .document_embedding import GeminiDocumentEmbedder
from .index_builder import IndexBuildError, build_staging_index


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build an immutable AI index candidate from a book snapshot JSON."
    )
    parser.add_argument("snapshot", type=Path, help="File produced by server/src/scripts/exportAiBooks.js")
    parser.add_argument("output_dir", type=Path, help="New directory outside AI_DATA_DIR")
    args = parser.parse_args(argv)

    try:
        with GeminiDocumentEmbedder() as embedder:
            manifest = build_staging_index(args.snapshot, args.output_dir, embedder)
    except (IndexBuildError, OSError) as error:
        print(f"Index build failed: {error}")
        return 1

    print(
        json.dumps(
            {
                "build_id": manifest["build_id"],
                "vector_count": manifest["vector_count"],
                "output_dir": str(args.output_dir.resolve()),
            }
        )
    )
    print("Validate it with: python -m ai_service.activation <output_dir>")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
