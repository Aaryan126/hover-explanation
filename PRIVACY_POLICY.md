# Privacy Policy for Explain It

**Last Updated:** December 7, 2026

## Introduction

Explain It ("we," "our," or "the extension") is a Chrome browser extension that provides AI-generated explanations for technical terms. All AI processing happens **locally on your device**. This Privacy Policy explains how we handle (and do not handle) your information.

## The Short Version

**Explain It sends nothing anywhere.** There is no server, no API, no analytics, and no telemetry. All AI inference runs in your browser via WebGPU.

## Information Processing

### 1. Selected Text
- **What happens:** When you select text, it is passed to an AI model running locally in your own browser.
- **Where it goes:** Nowhere. It never leaves your device.
- **Storage:** Not stored, except that explanations of looked-up terms are cached locally (see below).

### 2. Cached Explanations
- **What we collect:** AI-generated explanations for terms you've looked up.
- **Where it's stored:** Locally in your browser's Chrome storage — never on any server.
- **How long we keep it:** 7 days, after which cached items expire automatically.
- **Your control:** You can clear the cache at any time via the extension popup.

### 3. Saved Terms (Dictionary)
- **What we collect:** When you choose to save a term, the explanation, the selected term, the surrounding sentence, and the page's URL and title are stored so you can find the entry later.
- **Where it's stored:** Locally in your browser's Chrome storage — never on any server.
- **Your control:** Saving happens only when you explicitly click Save. You can remove entries from the Dictionary page at any time, and export them to a file on your device.

### 4. Extension Settings
- **What we collect:** Your preferences — theme, detail level, tooltip text size, speech speed, sentence-context setting, memory option, chosen AI model tier, and a per-site on/off list.
- **Where it's stored:** Locally in your browser's Chrome storage only.
- **No transmission:** These settings never leave your device.

The extension also reads total physical RAM locally to choose the initial AI model. This hardware value is held only in memory and is not transmitted or stored persistently. Manual model choices take priority.

### 4. AI Model Download
The only network activity Explain It ever performs is a **one-time download of the AI model files** (roughly 0.5–1.8 GB depending on the quality tier you choose) from a public model CDN (Hugging Face), performed by the WebLLM runtime. Your text selections are never included in this or any other request. When you switch to a different model tier, the previous tier's cached files are removed from your device.

## What We DO NOT Collect

- ❌ Browsing history
- ❌ Personal information (name, email, etc.)
- ❌ Cookies or tracking identifiers
- ❌ Website URLs you visit
- ❌ Selected text (it stays on your device)
- ❌ Keyboard input or passwords
- ❌ Financial or health information
- ❌ Analytics or telemetry of any kind

## Network Permissions

The extension requests **no network permissions** in its manifest. It cannot make requests to any website.

## Changes to This Policy

We will update this page if the extension's data practices ever change.

## Contact

If you have questions about this privacy policy, please open an issue on the project's GitHub repository.
