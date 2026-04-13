"""
Athena Chatbot — Flask Application
====================================
Provides a /chat REST endpoint that proxies user messages to the
OpenRouter API (OpenAI-compatible) with a curated "Mentor of Sovereignty" (System Architect) persona.
"""

import traceback
import httpx
from flask import Flask, request, jsonify
from flask_cors import CORS
from openai import OpenAI, APIError, RateLimitError, AuthenticationError
from config import Config

# ── App Factory ───────────────────────────────────────────────────────
app = Flask(__name__)
CORS(app, origins=Config.CORS_ORIGINS)

# Validate configuration on startup
for warning in Config.validate():
    print(f"[WARN] {warning}")

# Initialize OpenAI-compatible client pointed at OpenRouter
client = OpenAI(
    api_key=Config.OPENROUTER_API_KEY,
    base_url=Config.OPENROUTER_BASE_URL,
    default_headers={
        "HTTP-Referer": "http://localhost:3000",   # Required by OpenRouter
        "X-Title": "Athena - The Mentor of Sovereignty",       # Optional - shows in OpenRouter dashboard
    },
    http_client=httpx.Client(verify=False)  # Workaround for Python 3.14 SSL hanging issue
) if Config.OPENROUTER_API_KEY else None


# ── Error Catalogue ───────────────────────────────────────────────────

ERROR_RESPONSES = {
    "missing_key": {
        "error": True,
        "code": "CONFIG_MISSING_API_KEY",
        "message": "The server's API key is not configured.",
        "suggestion": "Please contact the administrator to set the OPENROUTER_API_KEY environment variable.",
    },
    "empty_message": {
        "error": True,
        "code": "VALIDATION_EMPTY_MESSAGE",
        "message": "No message was provided in the request body.",
        "suggestion": 'Send a JSON body with a "message" field, e.g. {"message": "Hello"}.',
    },
    "invalid_json": {
        "error": True,
        "code": "VALIDATION_INVALID_JSON",
        "message": "The request body is not valid JSON.",
        "suggestion": "Ensure the Content-Type header is application/json and the body is valid JSON.",
    },
    "rate_limit": {
        "error": True,
        "code": "API_RATE_LIMIT",
        "message": "The AI service is currently rate-limited.",
        "suggestion": "Please wait a moment and try your request again. Rate limits typically reset within 60 seconds.",
    },
    "auth_error": {
        "error": True,
        "code": "API_AUTH_ERROR",
        "message": "Authentication with the AI service failed.",
        "suggestion": "The API key may be invalid or expired. Please contact the administrator.",
    },
    "api_error": {
        "error": True,
        "code": "API_SERVICE_ERROR",
        "message": "The AI service returned an unexpected error.",
        "suggestion": "This is usually temporary. Try rephrasing your question or waiting a few seconds before retrying.",
    },
    "internal": {
        "error": True,
        "code": "INTERNAL_SERVER_ERROR",
        "message": "An unexpected server error occurred.",
        "suggestion": "Please try again. If the problem persists, contact support with error code INTERNAL_SERVER_ERROR.",
    },
}


def error_response(key: str, status: int, detail: str | None = None) -> tuple:
    """Build a structured error response from the catalogue."""
    body = {**ERROR_RESPONSES[key]}
    if detail:
        body["detail"] = detail
    return jsonify(body), status


# ── Global Error Handler ─────────────────────────────────────────────

@app.errorhandler(Exception)
def handle_global_exception(exc):
    """Catch-all handler for unhandled exceptions."""
    traceback.print_exc()
    return error_response("internal", 500, detail=str(exc))


@app.errorhandler(404)
def handle_not_found(_exc):
    return jsonify({
        "error": True,
        "code": "NOT_FOUND",
        "message": "The requested endpoint does not exist.",
        "suggestion": "Available endpoints: POST /chat, GET /health",
    }), 404


@app.errorhandler(405)
def handle_method_not_allowed(_exc):
    return jsonify({
        "error": True,
        "code": "METHOD_NOT_ALLOWED",
        "message": "This HTTP method is not supported for the requested endpoint.",
        "suggestion": "The /chat endpoint only accepts POST requests.",
    }), 405


# ── Routes ────────────────────────────────────────────────────────────

@app.route("/health", methods=["GET"])
def health_check():
    """Simple health-check endpoint for monitoring."""
    return jsonify({
        "status": "healthy",
        "model": Config.OPENROUTER_MODEL,
        "api_configured": bool(Config.OPENROUTER_API_KEY),
    })


@app.route("/chat", methods=["POST"])
def chat():
    """
    Process a user message through the Mentor of Sovereignty / System Architect persona.

    Request Body:
        {
            "message": "How should I design a real-time notification system?",
            "history": [                          // optional
                {"role": "user", "content": "..."},
                {"role": "assistant", "content": "..."}
            ]
        }

    Response Body:
        {
            "reply": "...",
            "model": "gpt-4o-mini",
            "usage": { "prompt_tokens": 42, "completion_tokens": 128, "total_tokens": 170 }
        }
    """
    # ── Guard: API key ────────────────────────────────────────────
    if not client:
        return error_response("missing_key", 503)

    # ── Parse request ─────────────────────────────────────────────
    data = request.get_json(silent=True)
    if data is None:
        return error_response("invalid_json", 400)

    user_message = (data.get("message") or "").strip()
    if not user_message:
        return error_response("empty_message", 400)

    # ── Build conversation history ────────────────────────────────
    messages = [{"role": "system", "content": Config.SYSTEM_PROMPT}]

    # Append optional conversation history (capped at 20 turns)
    history = data.get("history", [])
    if isinstance(history, list):
        for turn in history[-20:]:
            if isinstance(turn, dict) and "role" in turn and "content" in turn:
                messages.append({
                    "role": turn["role"],
                    "content": turn["content"],
                })

    messages.append({"role": "user", "content": user_message})

    # ── Call OpenRouter API ─────────────────────────────────────────
    try:
        completion = client.chat.completions.create(
            model=Config.OPENROUTER_MODEL,
            messages=messages,
            max_tokens=Config.OPENROUTER_MAX_TOKENS,
            temperature=Config.OPENROUTER_TEMPERATURE,
        )

        reply = completion.choices[0].message.content
        usage = {
            "prompt_tokens": completion.usage.prompt_tokens,
            "completion_tokens": completion.usage.completion_tokens,
            "total_tokens": completion.usage.total_tokens,
        }

        return jsonify({
            "reply": reply,
            "model": completion.model,
            "usage": usage,
        })

    except RateLimitError:
        return error_response("rate_limit", 429)
    except AuthenticationError:
        return error_response("auth_error", 401)
    except APIError as exc:
        return error_response("api_error", 502, detail=str(exc))


# ── Entry Point ───────────────────────────────────────────────────────

if __name__ == "__main__":
    print(f"[Athena] is listening on http://{Config.FLASK_HOST}:{Config.FLASK_PORT}")
    app.run(
        host=Config.FLASK_HOST,
        port=Config.FLASK_PORT,
        debug=Config.FLASK_DEBUG,
    )
