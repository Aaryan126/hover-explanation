const termElement = document.getElementById('term');
const explanationElement = document.getElementById('explanation');
const depth = document.getElementById('depth');
const retry = document.getElementById('retry');
const save = document.getElementById('save');
const feedback = document.getElementById('feedback');
let payload;
let explanation = '';

async function explain() {
  retry.disabled = true;
  depth.disabled = true;
  save.disabled = true;
  feedback.textContent = '';
  explanationElement.textContent = 'Loading the local model and explanation… The first request may take a few minutes.';
  try {
    const response = await chrome.runtime.sendMessage({
      action: 'getExplanation', term: payload.term, context: '', depth: depth.value
    });
    if (!response?.success) throw new Error(response?.error || 'No response. Please try again.');
    explanation = response.explanation;
    explanationElement.textContent = explanation;
    save.textContent = 'Save to dictionary';
    save.disabled = false;
  } catch (error) {
    explanationElement.textContent = error.message;
  } finally {
    retry.disabled = false;
    depth.disabled = false;
  }
}

save.addEventListener('click', async () => {
  save.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({
      action: 'toggleSaveTerm',
      entry: { ...payload, explanation, context: '', timestamp: Date.now() }
    });
    if (!response || response.error) throw new Error(response?.error || 'Unable to save.');
    save.textContent = response.saved ? 'Remove from dictionary' : 'Save to dictionary';
    feedback.textContent = response.saved ? 'Saved to dictionary.' : 'Removed from dictionary.';
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    save.disabled = false;
  }
});
retry.addEventListener('click', explain);
depth.addEventListener('change', explain);

try {
  payload = JSON.parse(decodeURIComponent(location.hash.slice(1)));
  if (typeof payload.term !== 'string' || !payload.term.trim()) throw new Error('Select text in a PDF, then right-click and choose “Explain selected text”.');
  termElement.textContent = payload.term;
  document.getElementById('source').textContent = payload.title || '';
  explain();
} catch (error) {
  explanationElement.textContent = error.message;
  retry.disabled = true;
  depth.disabled = true;
}
