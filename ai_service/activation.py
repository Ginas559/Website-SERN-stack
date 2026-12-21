import argparse
import json
from pathlib import Path
from typing import Any

from .faiss_index import BookFaissIndex, IndexLoadError
from .index_builder import ArtifactValidationError, validate_artifacts


class ActivationValidationError(Exception):
    pass


def validate_activation_candidate(data_dir: Path) -> dict[str, Any]:
    data_dir = Path(data_dir)
    try:
        manifest = validate_artifacts(data_dir)
        runtime_index = BookFaissIndex.load(data_dir)
    except (ArtifactValidationError, IndexLoadError) as error:
        raise ActivationValidationError(str(error)) from error

    if runtime_index.indexed_books != manifest["vector_count"]:
        raise ActivationValidationError(
            "Validated artifact count does not match the runtime index."
        )

    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate an immutable AI index candidate without activating it."
    )
    parser.add_argument("data_dir", type=Path)
    args = parser.parse_args(argv)

    try:
        manifest = validate_activation_candidate(args.data_dir)
    except ActivationValidationError as error:
        parser.error(str(error))

    print(
        json.dumps(
            {
                "build_id": manifest["build_id"],
                "vector_count": manifest["vector_count"],
                "data_dir": str(args.data_dir.resolve()),
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
