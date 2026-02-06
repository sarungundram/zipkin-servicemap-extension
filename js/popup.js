document.getElementById('openMap').addEventListener('click', async () => {
  const status = document.getElementById('status');
  const showLatency = document.getElementById('showLatency').checked;
  const showErrorRate = document.getElementById('showErrorRate').checked;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Send message to content script
    chrome.tabs.sendMessage(tab.id, {
      action: 'openServiceMap',
      options: { showLatency, showErrorRate }
    }, (response) => {
      if (chrome.runtime.lastError) {
        status.textContent = 'Please navigate to a Zipkin trace page first';
        status.className = 'status error';
        return;
      }
      if (response && response.success) {
        status.textContent = 'Service map opened!';
        status.className = 'status success';
        window.close();
      } else {
        status.textContent = response?.error || 'Could not extract trace data';
        status.className = 'status error';
      }
    });
  } catch (e) {
    status.textContent = 'Error: ' + e.message;
    status.className = 'status error';
  }
});

// Load saved settings
chrome.storage.sync.get(['showLatency', 'showErrorRate'], (data) => {
  if (data.showLatency !== undefined) {
    document.getElementById('showLatency').checked = data.showLatency;
  }
  if (data.showErrorRate !== undefined) {
    document.getElementById('showErrorRate').checked = data.showErrorRate;
  }
});

// Save settings on change
['showLatency', 'showErrorRate'].forEach(id => {
  document.getElementById(id).addEventListener('change', (e) => {
    chrome.storage.sync.set({ [id]: e.target.checked });
  });
});
