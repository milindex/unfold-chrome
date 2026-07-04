console.log('##%UNFOLD loaded: sw_stubs.js');

var currentTabId = null;

function sendMessageToClient(msg) {
  if (currentTabId) {
    chrome.tabs.sendMessage(currentTabId, msg).catch(() => {});
  } else {
    // Fallback if no tab is registered
    chrome.runtime.sendMessage(msg).catch(() => {});
  }
}

function updateLoadingUI() {
  sendMessageToClient({ type: "PROGRESS_UPDATE", payload: state.fetchProgress });
}

function renderModal() {}
function closeModal() {}
function setBgBadge() {}
function invalidateFilterCache() {}
function clearNotices() {}

function setNotices(notices) {
  sendMessageToClient({ type: "SET_NOTICES", payload: notices });
}

function updateModalContent() {}
function showToast() {}

function trackProgressUpdate(update) {
  if (update.type === "followers") {
    state.fetchProgress.followers.count = update.count;
    state.fetchProgress.followers.page = update.page;
    state.fetchProgress.followers.done = update.done;
  } else {
    state.fetchProgress.following.count = update.count;
    state.fetchProgress.following.page = update.page;
    state.fetchProgress.following.done = update.done;
  }
  updateLoadingUI();
}

function endBackground() {
  if (state.error) {
    sendMessageToClient({ type: "ANALYSIS_ERROR", payload: state.error });
  } else {
    sendMessageToClient({ type: "ANALYSIS_COMPLETE", payload: state.result });
  }
}

if (typeof formatNumber === 'undefined') {
  globalThis.formatNumber = (n) => new Intl.NumberFormat().format(n);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "GET_CACHE") {
    getCachedAnalysis(msg.username).then(sendResponse);
    return true; // keep channel open for async
  }
  if (msg.type === "GET_HISTORY") {
    getHistory(msg.username).then(sendResponse);
    return true;
  }
  if (msg.type === "CLEAR_CACHE") {
    clearStorage().then(sendResponse);
    return true;
  }

  if (msg.type === "START_ANALYSIS") {
    if (sender.tab && sender.tab.id) {
      currentTabId = sender.tab.id;
    }
    
    if (msg.settings) {
      state.settings = { ...state.settings, ...msg.settings };
    }
    
    runAnalysis().then(() => {
      if (state.error) {
        sendMessageToClient({ type: "ANALYSIS_ERROR", payload: state.error });
      } else {
        sendMessageToClient({ type: "ANALYSIS_COMPLETE", payload: state.result });
      }
    }).catch(err => {
      sendMessageToClient({ type: "ANALYSIS_ERROR", payload: err.message });
    });
  }
});
