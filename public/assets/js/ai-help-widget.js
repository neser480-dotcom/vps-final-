"use strict";

(function () {
    if (window.__amaderBillAiWidgetLoaded || !document.body) return;
    window.__amaderBillAiWidgetLoaded = true;

    const API = "/api/ai-help";
    const STORAGE_KEY = "amaderbill_ai_widget_conversation_v1";
    let conversationId = "";
    let sending = false;
    let panel, messages, input, sendButton, statusText;

    function safeStorageGet(key) {
        try { return window.sessionStorage.getItem(key) || ""; } catch (_) { return ""; }
    }
    function safeStorageSet(key, value) {
        try { window.sessionStorage.setItem(key, value); } catch (_) {}
    }
    function makeId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
            const r = Math.random() * 16 | 0;
            return (c === "x" ? r : (r & 3 | 8)).toString(16);
        });
    }
    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }
    function addMessage(text, type) {
        const row = element("div", "ab-ai-message-row " + (type === "user" ? "is-user" : "is-assistant"));
        if (type !== "user") row.appendChild(element("span", "ab-ai-avatar-small", "A"));
        const bubble = element("div", "ab-ai-bubble");
        bubble.textContent = String(text || "");
        row.appendChild(bubble);
        messages.appendChild(row);
        messages.scrollTop = messages.scrollHeight;
        return row;
    }
    function setBusy(value) {
        sending = value;
        sendButton.disabled = value;
        input.disabled = value;
        statusText.textContent = value ? "উত্তর তৈরি হচ্ছে…" : "অনলাইন • Amader Bill AI";
    }
    function pageContext() {
        return {
            path: String(window.location.pathname || "").slice(0, 240),
            title: String(document.title || "").slice(0, 160)
        };
    }
    function friendlyError(data, response) {
        if (data && data.message && !/success\s*:\s*false|internal server|stack trace/i.test(data.message)) return data.message;
        if (response && response.status === 401) return "আপনার লগইন সেশনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।";
        if (response && response.status === 403) return "AI Help এখন চালু নেই। Admin-এর সঙ্গে যোগাযোগ করুন।";
        if (response && response.status === 429) return "অল্প সময়ে অনেক প্রশ্ন করা হয়েছে। এক মিনিট পরে আবার চেষ্টা করুন।";
        return "এই মুহূর্তে উত্তর পাওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।";
    }
    async function request(path, options) {
        const response = await fetch(API + path, Object.assign({
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" }
        }, options || {}));
        const data = await response.json().catch(function () { return {}; });
        if (!response.ok || data.success === false) throw { response: response, data: data };
        return data;
    }
    function render() {
        const launcher = element("button", "ab-ai-launcher");
        launcher.type = "button";
        launcher.setAttribute("aria-label", "Amader Bill AI খুলুন");
        launcher.setAttribute("aria-expanded", "false");
        const launcherMark = element("span", "ab-ai-launcher-mark", "A");
        launcher.appendChild(launcherMark);

        panel = element("section", "ab-ai-panel");
        panel.setAttribute("aria-label", "Amader Bill AI Assistant");
        panel.hidden = true;

        const header = element("header", "ab-ai-header");
        const avatar = element("span", "ab-ai-header-avatar", "A");
        const headerText = element("div", "ab-ai-header-copy");
        headerText.append(element("strong", "", "Amader Bill AI"), element("small", "", "আপনার সফটওয়্যার সহকারী"));
        statusText = element("span", "ab-ai-status", "সংযোগ হচ্ছে…");
        const controls = element("div", "ab-ai-header-controls");
        const minimize = element("button", "ab-ai-icon-button", "−");
        minimize.type = "button";
        minimize.setAttribute("aria-label", "ছোট করুন");
        const close = element("button", "ab-ai-icon-button", "×");
        close.type = "button";
        close.setAttribute("aria-label", "চ্যাট বন্ধ করুন");
        controls.append(minimize, close);
        header.append(avatar, headerText, controls);

        const welcome = element("div", "ab-ai-welcome");
        welcome.append(element("strong", "", "আসসালামু আলাইকুম! 👋"), element("p", "", "Amader Bill-এর যেকোনো ফিচার, পেজ বা কাজ সম্পর্কে বাংলায় প্রশ্ন করুন। আপনি যে পেজে আছেন, সেই অনুযায়ী সাহায্য করার চেষ্টা করব।"));
        messages = element("div", "ab-ai-messages");
        messages.setAttribute("aria-live", "polite");
        messages.appendChild(welcome);

        const suggestions = element("div", "ab-ai-suggestions");
        ["এই পেজে কী কী করা যায়?","Customer billing কীভাবে কাজ করে?","আমার অনুমতি অনুযায়ী কী করতে পারি?"].forEach(function (q) {
            const chip = element("button", "", q);
            chip.type = "button";
            chip.addEventListener("click", function () { input.value = q; send(); });
            suggestions.appendChild(chip);
        });

        const form = element("form", "ab-ai-form");
        input = element("textarea", "");
        input.rows = 1;
        input.maxLength = 4000;
        input.placeholder = "আপনার প্রশ্ন লিখুন…";
        input.setAttribute("aria-label", "আপনার প্রশ্ন");
        sendButton = element("button", "ab-ai-send", "➤");
        sendButton.type = "submit";
        sendButton.setAttribute("aria-label", "পাঠান");
        form.append(input, sendButton);
        form.addEventListener("submit", function (event) { event.preventDefault(); send(); });
        input.addEventListener("keydown", function (event) {
            if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); }
        });

        const footer = element("div", "ab-ai-footer", "AI সহকারী • সংবেদনশীল তথ্য বা পাসওয়ার্ড শেয়ার করবেন না");
        panel.append(header, messages, suggestions, form, footer);
        document.body.append(panel, launcher);

        function openPanel() {
            panel.hidden = false;
            launcher.hidden = true;
            launcher.setAttribute("aria-expanded", "true");
            input.focus();
        }
        function hidePanel() {
            panel.hidden = true;
            launcher.hidden = false;
            launcher.setAttribute("aria-expanded", "false");
        }
        launcher.addEventListener("click", openPanel);
        minimize.addEventListener("click", hidePanel);
        close.addEventListener("click", hidePanel);
    }
    async function loadHistory() {
        if (!conversationId) return;
        try {
            const data = await request("/history?conversation_id=" + encodeURIComponent(conversationId));
            if (!Array.isArray(data.messages) || !data.messages.length) return;
            messages.innerHTML = "";
            data.messages.forEach(function (item) {
                addMessage(item.question, "user");
                addMessage(item.answer, "assistant");
            });
        } catch (_) {}
    }
    async function send() {
        const question = String(input.value || "").trim();
        if (!question || sending) return;
        input.value = "";
        addMessage(question, "user");
        const typing = addMessage("লিখছি…", "assistant");
        typing.classList.add("is-typing");
        setBusy(true);
        try {
            const data = await request("/chat", {
                method: "POST",
                body: JSON.stringify({
                    message: question,
                    conversation_id: conversationId,
                    page_context: pageContext()
                })
            });
            if (data.conversation_id) {
                conversationId = data.conversation_id;
                safeStorageSet(STORAGE_KEY, conversationId);
            }
            typing.remove();
            addMessage(data.answer || "দুঃখিত, উত্তর পাওয়া যায়নি।", "assistant");
        } catch (error) {
            typing.remove();
            addMessage(friendlyError(error.data, error.response), "assistant");
        } finally {
            setBusy(false);
            input.focus();
        }
    }
    let widgetMounted = false;
    let statusCheckRunning = false;

    function removeWidget() {
        if (panel) panel.remove();
        const launcher = document.querySelector(".ab-ai-launcher");
        if (launcher) launcher.remove();
        panel = null;
        messages = null;
        input = null;
        sendButton = null;
        statusText = null;
        widgetMounted = false;
    }

    async function syncGlobalAvailability() {
        if (statusCheckRunning) return;
        statusCheckRunning = true;
        try {
            const status = await request("/status");
            if (!status.enabled || !status.configured) {
                // Remove an already-rendered launcher and open chat immediately
                // after the next status check when Super Admin switches AI OFF.
                removeWidget();
                return;
            }
            if (widgetMounted) return;

            conversationId = safeStorageGet(STORAGE_KEY);
            if (!/^[0-9a-f-]{36}$/i.test(conversationId)) {
                conversationId = makeId();
                safeStorageSet(STORAGE_KEY, conversationId);
            }
            render();
            widgetMounted = true;
            await loadHistory();
        } catch (_) {
            // A temporary status/network failure must not remove a working widget.
        } finally {
            statusCheckRunning = false;
        }
    }

    function start() {
        syncGlobalAvailability();
        // Keep already-open ISP Admin sessions in sync with the Super Admin
        // global switch; the server remains authoritative for every chat request.
        window.setInterval(syncGlobalAvailability, 15000);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
})();
