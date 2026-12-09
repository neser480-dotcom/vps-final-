"use strict";

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("aiHelpSettingsForm");
    const messageBox = document.getElementById("settingsMessage");
    const saveButton = document.getElementById("saveAiSettings");
    const providerList = document.getElementById("aiProviderList");
    const providerSummary = document.getElementById("providerSummary");
    const aiHelpEnabled = document.getElementById("aiHelpEnabled");

    if (!form || !providerList) return;

    const definitions = [
        { id: "groq", label: "Groq (Free API)", model: "openai/gpt-oss-120b" },
        { id: "gemini", label: "Google Gemini", model: "gemini-2.5-flash" },
        { id: "openrouter", label: "OpenRouter", model: "openrouter/free" },
        { id: "sambanova", label: "SambaNova", model: "Meta-Llama-3.3-70B-Instruct" },
        { id: "nvidia", label: "NVIDIA NIM", model: "meta/llama-3.1-8b-instruct" },
        { id: "zai", label: "Z.ai", model: "glm-4.7-flash" },
        { id: "openai", label: "OpenAI", model: "gpt-4.1-mini" }
    ];

    let providers = [];
    let busy = false;

    function showMessage(text, success = false) {
        messageBox.textContent = text;
        messageBox.className = success
            ? "ai-message ai-message-success"
            : "ai-message ai-message-error";
    }

    async function api(url, options = {}) {
        const response = await fetch(url, {
            credentials: "same-origin",
            ...options,
            headers: { Accept: "application/json", ...(options.headers || {}) }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Request failed.");
        }
        return data;
    }

    async function csrfToken() {
        const data = await api("/api/csrf-token");
        return data.csrf_token;
    }

    function renderProviders() {
        providerList.replaceChildren();

        providers.forEach(provider => {
            const definition = definitions.find(item => item.id === provider.id);
            if (!definition) return;

            const card = document.createElement("article");
            card.className = "ai-provider-card";
            card.dataset.id = provider.id;

            const heading = document.createElement("div");
            heading.className = "ai-provider-heading";

            const title = document.createElement("h3");
            title.textContent = provider.label || definition.label;

            const status = document.createElement("span");
            status.className = "ai-provider-key-status" +
                (provider.key_configured ? " is-configured" : "");
            status.textContent = provider.key_configured ? "Token saved" : "Token not added";

            heading.append(title, status);

            const fields = document.createElement("div");
            fields.className = "ai-provider-fields";

            const label = document.createElement("label");
            label.textContent = "API Token";

            const input = document.createElement("input");
            input.type = "password";
            input.className = "p-key";
            input.autocomplete = "new-password";
            input.maxLength = 1000;
            input.placeholder = provider.key_configured
                ? "Saved token • leave blank to keep"
                : "Paste provider API token";
            label.append(input);
            fields.append(label);
            card.append(heading, fields);
            providerList.append(card);
        });

        const configured = providers.filter(provider => provider.key_configured).length;
        providerSummary.textContent = configured + " provider token(s) saved. " +
            "All saved providers are enabled automatically.";
    }

    async function loadSettings() {
        const data = await api("/api/ai-help/settings");
        providers = data.settings?.providers || [];
        if (aiHelpEnabled) aiHelpEnabled.checked = data.settings?.enabled === true;
        renderProviders();
        showMessage("Provider token settings loaded. Saved tokens remain encrypted.", true);
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (busy) return;

        busy = true;
        saveButton.disabled = true;
        saveButton.textContent = "Saving…";

        try {
            const token = await csrfToken();
            const payload = [...providerList.querySelectorAll(".ai-provider-card")].map(card => ({
                id: card.dataset.id,
                api_key: card.querySelector(".p-key").value.trim()
            }));

            const result = await api("/api/ai-help/settings", {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "X-CSRF-Token": token
                },
                body: JSON.stringify({
                    enabled: Boolean(aiHelpEnabled?.checked),
                    providers: payload
                })
            });

            await loadSettings();
            showMessage(result.message || "API tokens saved.", true);
        } catch (error) {
            showMessage(error.message || "Unable to save API tokens.");
        } finally {
            busy = false;
            saveButton.disabled = false;
            saveButton.textContent = "Save API Tokens";
        }
    });

    loadSettings().catch(error => showMessage(error.message));
});
