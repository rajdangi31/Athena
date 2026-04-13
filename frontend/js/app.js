/**
 * ══════════════════════════════════════════════════════════════════════
 * ATHENA — The Academy of Athens · Chat Application
 * ──────────────────────────────────────────────────────────────────────
 *
 * ARCHITECTURAL PHILOSOPHY:
 * This module follows the principle of a single governing class —
 * AthenaChat — which manages all state, DOM updates, and API
 * communication. Like the Athenian polis, there is one governing
 * body (the class) that delegates to specialized methods (citizens).
 *
 * STATE MANAGEMENT:
 * All mutable state lives inside the AthenaChat class instance.
 * DOM reads/writes are funneled through dedicated methods, keeping
 * the data layer (state) and presentation layer (DOM) cleanly
 * separated — a pattern Aristotle himself would endorse.
 *
 * NO FRAMEWORKS. Only the Fetch API, DOM APIs, and classical logic.
 * ══════════════════════════════════════════════════════════════════════
 */

(() => {
    "use strict";

    // ── Configuration ────────────────────────────────────────────────
    const API_BASE = `http://${window.location.hostname}:5000`;


    /**
     * ═══════════════════════════════════════════════════════════════
     * AthenaChat — The Governing Class
     * ═══════════════════════════════════════════════════════════════
     *
     * Responsibilities:
     *   1. Manage conversation history (state.history)
     *   2. Handle form submission & API communication
     *   3. Render messages, typing indicators, and error states
     *   4. Control the "Oracle" persona transitions
     *   5. Manage the Fate modal for error recovery
     */
    class AthenaChat {

        // ── Constructor: Initialize state & bind DOM ─────────────────

        constructor() {
            /**
             * STATE OBJECT
             * All mutable application state is centralized here.
             * Nothing is stored in the DOM as a source of truth.
             */
            this.state = {
                history: [],           // Array of { role, content } turns
                isProcessing: false,   // Lock to prevent concurrent API calls
                lastUserMessage: "",   // Stored for retry functionality
            };

            /**
             * DOM CACHE
             * All DOM lookups happen once at construction time.
             * Methods reference this cache rather than re-querying.
             */
            this.dom = {
                chatMessages:  document.getElementById("chat-messages"),
                chatForm:      document.getElementById("chat-form"),
                chatInput:     document.getElementById("chat-input"),
                btnSend:       document.getElementById("btn-send"),
                oracleName:    document.getElementById("oracle-name"),
                oracleState:   document.getElementById("oracle-state"),
                welcomePanel:  document.getElementById("welcome-panel"),
                // Fate modal elements
                fateModal:     document.getElementById("fate-modal"),
                fateMessage:   document.getElementById("fate-message"),
                fateSuggestion:document.getElementById("fate-suggestion"),
                fateRetry:     document.getElementById("fate-retry"),
                fateDismiss:   document.getElementById("fate-dismiss"),
            };

            this._bindEvents();
            this._checkHealth();
        }


        // ══════════════════════════════════════════════════════════════
        //  EVENT BINDING
        // ══════════════════════════════════════════════════════════════

        _bindEvents() {
            // Form submission — the primary action
            this.dom.chatForm.addEventListener("submit", (e) => this._handleSubmit(e));

            // Textarea auto-resize + send button state
            this.dom.chatInput.addEventListener("input", () => this._handleInputChange());

            // Keyboard: Enter sends, Shift+Enter adds newline
            this.dom.chatInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!this.state.isProcessing && this.dom.chatInput.value.trim()) {
                        this.dom.chatForm.requestSubmit();
                    }
                }
            });

            // Welcome panel prompt stones (quick-start questions)
            document.querySelectorAll(".prompt-stone").forEach((btn) => {
                btn.addEventListener("click", () => {
                    this.dom.chatInput.value = btn.dataset.prompt;
                    this._handleInputChange();
                    this.dom.chatForm.requestSubmit();
                });
            });

            // Fate modal buttons
            this.dom.fateRetry.addEventListener("click", () => this._retryLastMessage());
            this.dom.fateDismiss.addEventListener("click", () => this._dismissFateModal());

            // Close modal on backdrop click
            this.dom.fateModal.querySelector(".fate-modal__backdrop")
                .addEventListener("click", () => this._dismissFateModal());

            // Close modal on Escape key
            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape" && !this.dom.fateModal.hidden) {
                    this._dismissFateModal();
                }
            });
        }


        // ══════════════════════════════════════════════════════════════
        //  HEALTH CHECK
        // ══════════════════════════════════════════════════════════════

        async _checkHealth() {
            try {
                const res = await fetch(`${API_BASE}/health`, {
                    signal: AbortSignal.timeout(5000),
                });

                if (res.ok) {
                    const data = await res.json();
                    this._setOracleState("ready");

                    if (!data.api_configured) {
                        this._setOracleState("warning", "API Key Unset");
                    }
                } else {
                    this._setOracleState("offline");
                }
            } catch {
                this._setOracleState("offline");
            }
        }


        // ══════════════════════════════════════════════════════════════
        //  CHAT SUBMISSION
        // ══════════════════════════════════════════════════════════════

        /**
         * Handles the form submission lifecycle:
         *   1. Validate & extract user input
         *   2. Render user message immediately
         *   3. Show "Oracle is thinking" state
         *   4. Call the /chat API
         *   5. Render bot response (or show Fate modal on error)
         */
        async _handleSubmit(e) {
            e.preventDefault();

            const message = this.dom.chatInput.value.trim();
            if (!message || this.state.isProcessing) return;

            // Store for potential retry
            this.state.lastUserMessage = message;

            // Dismiss welcome panel on first message
            if (this.dom.welcomePanel) {
                this.dom.welcomePanel.remove();
                this.dom.welcomePanel = null;
            }

            // Render user message to the scroll
            this._appendMessage("user", message);

            // Clear the input
            this.dom.chatInput.value = "";
            this._handleInputChange();

            // Enter the "Oracle is thinking" state
            const typingEl = this._showTypingIndicator();
            this._setOracleState("thinking");
            this.state.isProcessing = true;

            try {
                const res = await fetch(`${API_BASE}/chat`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        message: message,
                        history: this.state.history,
                    }),
                });

                const data = await res.json();
                typingEl.remove();

                if (!res.ok || data.error) {
                    // The Fates have intervened — show the error modal
                    this._showFateModal(data);
                    this._setOracleState("error");
                    return;
                }

                // Success — render the Oracle's response
                this._appendMessage("bot", data.reply);

                // Update conversation history for context continuity
                this.state.history.push(
                    { role: "user",      content: message },
                    { role: "assistant", content: data.reply },
                );

                this._setOracleState("ready");

            } catch (err) {
                // Network failure
                typingEl.remove();
                this._showFateModal({
                    code: "NETWORK_ERROR",
                    message: "The connection to the study could not be established.",
                    suggestion: `Verify that the backend is running at ${API_BASE}. Check your network connection.`,
                });
                this._setOracleState("error");

            } finally {
                this.state.isProcessing = false;
            }
        }


        // ══════════════════════════════════════════════════════════════
        //  MESSAGE RENDERING
        // ══════════════════════════════════════════════════════════════

        /**
         * Appends a message bubble to the chat scroll.
         * @param {"user"|"bot"} role — Determines styling and avatar
         * @param {string} content — Raw text (markdown for bot)
         */
        _appendMessage(role, content) {
            const msgDiv = document.createElement("div");
            msgDiv.classList.add("message", `message--${role}`);

            const avatar = document.createElement("div");
            avatar.classList.add("message__avatar");
            avatar.textContent = role === "user" ? "YOU" : "AΘ";

            const bubble = document.createElement("div");
            bubble.classList.add("message__bubble");
            bubble.innerHTML = role === "bot"
                ? this._renderMarkdown(content)
                : this._escapeHtml(content);

            msgDiv.appendChild(avatar);
            msgDiv.appendChild(bubble);
            this.dom.chatMessages.appendChild(msgDiv);
            this._scrollToBottom();
        }


        // ══════════════════════════════════════════════════════════════
        //  TYPING INDICATOR
        // ══════════════════════════════════════════════════════════════

        /**
         * Shows the animated typing dots alongside the Oracle's medallion.
         * Returns the DOM element so it can be removed when done.
         */
        _showTypingIndicator() {
            const el = document.createElement("div");
            el.classList.add("typing-indicator");
            el.innerHTML = `
                <div class="message__avatar">AΘ</div>
                <div class="typing-dots">
                    <span></span><span></span><span></span>
                </div>
            `;
            this.dom.chatMessages.appendChild(el);
            this._scrollToBottom();
            return el;
        }


        // ══════════════════════════════════════════════════════════════
        //  ORACLE STATE MANAGEMENT
        // ══════════════════════════════════════════════════════════════

        /**
         * Updates the header to reflect the Oracle's current state.
         * During API calls, the bot's name changes to "The Oracle"
         * and the status shows "Consulting the Heavens…"
         *
         * @param {"ready"|"thinking"|"error"|"offline"|"warning"} mode
         * @param {string} [detail] — Optional custom state text
         */
        _setOracleState(mode, detail) {
            const { oracleName, oracleState } = this.dom;

            oracleName.classList.remove("is-thinking");

            switch (mode) {
                case "ready":
                    oracleName.textContent  = "Athena";
                    oracleState.textContent = "Awaiting Inquiry";
                    break;

                case "thinking":
                    oracleName.textContent  = "Athena";
                    oracleName.classList.add("is-thinking");
                    oracleState.textContent = "Reflecting…";
                    break;

                case "error":
                    oracleName.textContent  = "Athena";
                    oracleState.textContent = "A Momentary Pause";
                    break;

                case "offline":
                    oracleName.textContent  = "Athena";
                    oracleState.textContent = detail || "Study Unreachable";
                    break;

                case "warning":
                    oracleName.textContent  = "Athena";
                    oracleState.textContent = detail || "Incomplete Input";
                    break;
            }
        }


        // ══════════════════════════════════════════════════════════════
        //  FATE MODAL (ERROR HANDLING)
        // ══════════════════════════════════════════════════════════════

        /**
         * Shows the "Fate Has Intervened" modal with context-aware
         * error information and a retry option.
         *
         * @param {Object} errData — { code, message, suggestion }
         */
        _showFateModal(errData) {
            this.dom.fateMessage.textContent =
                errData.message || "An unknown interruption occurred.";

            this.dom.fateSuggestion.textContent =
                errData.suggestion || "Try your inquiry again in a moment.";

            // Add error code as a data attribute for debugging
            if (errData.code) {
                this.dom.fateSuggestion.textContent =
                    `[${errData.code}] ${this.dom.fateSuggestion.textContent}`;
            }

            this.dom.fateModal.hidden = false;
            this.dom.fateRetry.focus();
        }

        /**
         * Hides the Fate modal and returns focus to the input.
         */
        _dismissFateModal() {
            this.dom.fateModal.hidden = true;
            this.dom.chatInput.focus();
        }

        /**
         * Retries the last user message by re-submitting it.
         */
        _retryLastMessage() {
            this._dismissFateModal();

            if (this.state.lastUserMessage && !this.state.isProcessing) {
                this.dom.chatInput.value = this.state.lastUserMessage;
                this._handleInputChange();
                this.dom.chatForm.requestSubmit();
            }
        }


        // ══════════════════════════════════════════════════════════════
        //  MARKDOWN RENDERER (Lightweight, Zero-Dependency)
        // ══════════════════════════════════════════════════════════════

        /**
         * Converts a subset of Markdown to HTML for bot responses.
         * Supports: headers, bold, italic, code blocks, inline code,
         * unordered lists, ordered lists, blockquotes, horizontal rules.
         *
         * Design decision: A custom renderer keeps the dependency
         * count at zero, which is critical for this project's
         * "Modular Minimalist" constraint.
         *
         * @param {string} text — Raw markdown string
         * @returns {string} — Sanitized HTML string
         */
        _renderMarkdown(text) {
            if (!text) return "";

            let html = this._escapeHtml(text);

            // Fenced code blocks (```lang\n...\n```)
            html = html.replace(
                /```(\w*)\n([\s\S]*?)```/g,
                (_m, lang, code) =>
                    `<pre><code class="language-${lang}">${code.trim()}</code></pre>`
            );

            // Inline code (`...`)
            html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

            // Bold (**...**)
            html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

            // Italic (*...*)
            html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<em>$1</em>");

            // Headers (### → h3, ## → h2, # → h1)
            html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
            html = html.replace(/^## (.+)$/gm,  "<h2>$1</h2>");
            html = html.replace(/^# (.+)$/gm,   "<h1>$1</h1>");

            // Horizontal rules
            html = html.replace(/^---$/gm, "<hr/>");

            // Unordered list items
            html = html.replace(/^[*\-] (.+)$/gm, "<li>$1</li>");
            html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, "<ul>$1</ul>");

            // Ordered list items
            html = html.replace(/^\d+\. (.+)$/gm, "<li>$1</li>");

            // Blockquotes (> ...)
            html = html.replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>");

            // Paragraphs — wrap remaining loose text lines
            html = html.replace(
                /^(?!<[a-z/])((?!<\/?\w).+)$/gm,
                "<p>$1</p>"
            );

            // Clean up excessive blank lines
            html = html.replace(/\n{2,}/g, "\n");

            return html;
        }


        // ══════════════════════════════════════════════════════════════
        //  UTILITY METHODS
        // ══════════════════════════════════════════════════════════════

        /**
         * Escapes HTML special characters to prevent XSS.
         * This is the first step before any markdown processing.
         */
        _escapeHtml(str) {
            const map = {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;",
            };
            return str.replace(/[&<>"']/g, (c) => map[c]);
        }

        /**
         * Smoothly scrolls the chat display to the bottom.
         * Uses requestAnimationFrame for performance.
         */
        _scrollToBottom() {
            requestAnimationFrame(() => {
                this.dom.chatMessages.scrollTop =
                    this.dom.chatMessages.scrollHeight;
            });
        }

        /**
         * Handles textarea input changes:
         *   - Auto-resizes the textarea height
         *   - Enables/disables the drachma (send) button
         */
        _handleInputChange() {
            const textarea = this.dom.chatInput;

            // Auto-resize
            textarea.style.height = "auto";
            textarea.style.height =
                Math.min(textarea.scrollHeight, 120) + "px";

            // Toggle send button state
            const hasContent = textarea.value.trim().length > 0;
            this.dom.btnSend.classList.toggle("is-active", hasContent);
            this.dom.btnSend.disabled = !hasContent;
        }
    }


    // ══════════════════════════════════════════════════════════════════
    //  BOOT — Instantiate the governing class when the DOM is ready
    // ══════════════════════════════════════════════════════════════════

    document.addEventListener("DOMContentLoaded", () => {
        window.athena = new AthenaChat();
    });

})();
