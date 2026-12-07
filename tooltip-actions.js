// ============================================
// WordWise Tooltip Footer Actions
// Follow-up prompt buttons, copy-to-clipboard, text-to-speech.
// Loaded before content.js via manifest content_scripts, so its
// globals are shared with the content script (same isolated world).
// ============================================

// ============================================
// Follow-up action definitions
// IDs must mirror FOLLOWUP_STYLES in explanation-styles.js
// ============================================
const WORDWISE_FOLLOWUPS = [
  { id: "simplify", label: "Simplify" },
  { id: "example", label: "Example" },
  { id: "more", label: "More detail" }
];

// ============================================
// Icons (Lucide-style, inherit color from the button)
// ============================================
const WORDWISE_ICONS = {
  copy:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>' +
    '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>',
  check:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M20 6 9 17l-5-5"></path></svg>',
  volumeOn:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path>' +
    '<path d="M16 9a5 5 0 0 1 0 6"></path>' +
    '<path d="M19.364 18.364a9 9 0 0 0 0-12.728"></path></svg>',
  volumeOff:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path>' +
    '<line x1="22" x2="16" y1="9" y2="15"></line>' +
    '<line x1="16" x2="22" y1="9" y2="15"></line></svg>'
};

// ============================================
// Footer module
// ============================================
const WordWiseFooter = (() => {
  // State
  let explanationText = "";
  let isSpeaking = false;

  // Keep a strong reference to the current utterance — Chrome garbage
  // collects unreferenced utterances and cuts the speech off mid-sentence
  let currentUtterance = null;

  // Buttons whose icons swap with state
  let copyBtn = null;
  let speakBtn = null;
  let copyResetTimer = null;

  // --------------------------------------------
  // Helpers
  // --------------------------------------------

  // Strip markdown markers so copy/TTS output is plain text
  function stripMarkdown(text) {
    return (text || "")
      .replace(/[*`_#>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function createIconButton(className, title, iconSvg) {
    const btn = document.createElement("button");
    btn.className = "wordwise-icon-btn " + className;
    btn.title = title;
    btn.innerHTML = iconSvg;
    return btn;
  }

  // --------------------------------------------
  // Copy to clipboard
  // --------------------------------------------
  async function copyExplanation() {
    const text = stripMarkdown(explanationText);
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      // Fallback for pages that restrict the async clipboard API
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch (fallbackError) {
        console.error("[WordWise Footer] Copy failed:", fallbackError);
        return;
      }
    }

    // Brief visual confirmation
    if (copyBtn) {
      clearTimeout(copyResetTimer);
      copyBtn.innerHTML = WORDWISE_ICONS.check;
      copyResetTimer = setTimeout(() => {
        if (copyBtn) copyBtn.innerHTML = WORDWISE_ICONS.copy;
      }, 1200);
    }
  }

  // --------------------------------------------
  // Text-to-speech
  // --------------------------------------------
  function setSpeaking(speaking) {
    isSpeaking = speaking;
    if (speakBtn) {
      speakBtn.innerHTML = speaking ? WORDWISE_ICONS.volumeOff : WORDWISE_ICONS.volumeOn;
      speakBtn.title = speaking ? "Stop reading" : "Read aloud";
    }
  }

  function toggleSpeech() {
    if (!("speechSynthesis" in window)) {
      console.warn("[WordWise Footer] Speech synthesis not available");
      return;
    }

    if (isSpeaking) {
      stopSpeech();
      return;
    }

    speakExplanation().catch((error) => {
      console.error("[WordWise Footer] Failed to start speech:", error);
    });
  }

  // Build and start the utterance, applying the speaking speed
  // chosen in the popup (stored as ttsRate)
  async function speakExplanation() {
    const text = stripMarkdown(explanationText);
    if (!text) return;

    let rate = 1;
    try {
      const settings = await chrome.storage.local.get(['ttsRate']);
      rate = typeof settings.ttsRate === 'number' ? settings.ttsRate : 1;
    } catch (error) {
      console.warn("[WordWise Footer] Could not read speech settings, using defaults");
    }

    currentUtterance = new SpeechSynthesisUtterance(text);
    currentUtterance.rate = rate;

    currentUtterance.onend = () => {
      currentUtterance = null;
      setSpeaking(false);
    };
    currentUtterance.onerror = () => {
      currentUtterance = null;
      setSpeaking(false);
    };

    // Only cancel if something is actually speaking — Chrome's
    // cancel() is async and can cut off a speak() issued right after it
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
    window.speechSynthesis.speak(currentUtterance);
    setSpeaking(true);
  }

  function stopSpeech() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    currentUtterance = null;
    setSpeaking(false);
  }

  // --------------------------------------------
  // Public API
  // --------------------------------------------

  // Add the copy + read-aloud buttons to a container
  function appendUtilityButtons(container) {
    copyBtn = createIconButton("wordwise-copy-btn", "Copy explanation", WORDWISE_ICONS.copy);
    copyBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      copyExplanation();
    });
    container.appendChild(copyBtn);

    speakBtn = createIconButton("wordwise-speak-btn", "Read aloud", WORDWISE_ICONS.volumeOn);
    speakBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleSpeech();
    });
    container.appendChild(speakBtn);
  }

  // Add the follow-up prompt buttons to a container
  function appendFollowupButtons(container, onFollowup) {
    WORDWISE_FOLLOWUPS.forEach(({ id, label }) => {
      const btn = document.createElement("button");
      btn.className = "wordwise-followup-btn";
      btn.textContent = label;
      btn.title = label;
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        onFollowup(id);
      });
      container.appendChild(btn);
    });
  }

  // Called by the content script whenever a new explanation completes
  function setExplanation(text) {
    explanationText = text || "";
  }

  return {
    appendUtilityButtons,
    appendFollowupButtons,
    setExplanation,
    stopSpeech
  };
})();
