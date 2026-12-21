"use strict";

// Local launcher for the Python search service. A machine-level GEMINI_API_KEY or
// GOOGLE_GEMINI_BASE_URL (another tool can export them) outranks .env.ai inside
// google-genai, so every embedding call then fails with HTTP 404. This script
// starts uvicorn with those names removed from the child environment only.

const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.resolve(__dirname, "../../..");
const ENV_FILE = path.join(ROOT, ".env.ai");
const SHADOWING = ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GEMINI_BASE_URL"];

function pythonBinary(root = ROOT) {
    const candidates = [
        path.join(root, ".venv-ai", "Scripts", "python.exe"),
        path.join(root, ".venv-ai", "bin", "python"),
    ];
    return candidates.find((candidate) => fs.existsSync(candidate));
}

function readFileKeys(file) {
    if (!fs.existsSync(file)) {
        return {};
    }
    const values = {};
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
        if (match) {
            values[match[1]] = match[2].trim();
        }
    }
    return values;
}

function buildChildEnv(environ, shadowing = SHADOWING) {
    const env = { ...environ };
    const cleared = shadowing.filter((name) => env[name] !== undefined && env[name] !== "");
    for (const name of cleared) {
        delete env[name];
    }
    return { env, cleared };
}

module.exports = { buildChildEnv, pythonBinary, readFileKeys, SHADOWING };

if (require.main === module) {
    main();
}

function main() {
    const python = pythonBinary();
    if (!python) {
        console.error(`No virtualenv python under ${ROOT}${path.sep}.venv-ai.`);
        console.error("Create it with: python -m venv .venv-ai && .venv-ai/Scripts/pip install -r requirements.txt");
        process.exit(1);
    }

    const fileKeys = readFileKeys(ENV_FILE);
    if (!fileKeys.GEMINI_API_KEY && !fileKeys.GOOGLE_API_KEY) {
        console.error(`${ENV_FILE} has no GEMINI_API_KEY. Add the key there before starting.`);
        process.exit(1);
    }

    const { env, cleared } = buildChildEnv(process.env);
    const host = process.env.AI_SERVICE_HOST || "127.0.0.1";
    const port = process.env.AI_SERVICE_PORT || "8001";

    console.log(`AI data dir      : ${env.AI_DATA_DIR || path.join(ROOT, "ai-data")}`);
    console.log("Gemini key from  : .env.ai");
    console.log(`Internal token   : ${env.AI_INTERNAL_TOKEN || fileKeys.AI_INTERNAL_TOKEN ? "set" : "MISSING (index writes stay off)"}`);
    if (cleared.length) {
        console.log(`Shadowing vars   : removed from this process -> ${cleared.join(", ")}`);
    }
    console.log(`Listening on     : http://${host}:${port}`);

    const child = spawn(python, ["-m", "uvicorn", "ai_service.app:app", "--host", host, "--port", port], {
        cwd: ROOT,
        env,
        stdio: "inherit",
    });

    child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
    for (const event of ["SIGINT", "SIGTERM"]) {
        process.on(event, () => child.kill(event));
    }
}

