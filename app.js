// ===== State =====
let chats = JSON.parse(localStorage.getItem('ai_chats') || '[]');
let currentChatId = null;
let isStreaming = false;
let uploadedImages = [];
let uploadedImageTypes = [];
let uploadedImageBase64 = null; // For backward compatibility (chat mode single image)
let uploadedImageType = null;
let deferredPrompt = null;
let serviceWorkerRegistration = null;
let isOnline = navigator.onLine;
let offlineQueue = [];

// ===== DOM Elements =====
const sidebar = document.getElementById('sidebar');
const chatMain = document.querySelector('.chat-main');
const messagesContainer = document.getElementById('messagesContainer');
const welcomeScreen = document.getElementById('welcomeScreen');
const messageInput = document.getElementById('messageInput');
const chatMessageInput = document.getElementById('chatMessageInput');
const sendBtn = document.getElementById('sendBtn');
const typingIndicator = document.getElementById('typingIndicator');
const historySection = document.getElementById('historySection');
const chatTitle = document.getElementById('chatTitle');
const imageUpload = document.getElementById('imageUpload');
const imagePreviewBar = document.getElementById('imagePreviewBar');
const uploadedImagePreview = document.getElementById('uploadedImagePreview');
const settingsModal = document.getElementById('settingsModal');
const apiKeyInput = document.getElementById('apiKeyInput');
const modelSelect = document.getElementById('modelSelect');
const notifyToggle = document.getElementById('notifyToggle');
const installBanner = document.getElementById('installBanner');
const offlineIndicator = document.getElementById('offlineIndicator');
const updateBanner = document.getElementById('updateBanner');



// ===== Dynamic Greeting =====
function updateGreeting() {
  const now = new Date();
  const hour = now.getHours();
  const userName = localStorage.getItem('ai_username') || 'User';

  let greeting;
  if (hour >= 5 && hour < 12) {
    greeting = 'Good morning';
  } else if (hour >= 12 && hour < 17) {
    greeting = 'Good afternoon';
  } else if (hour >= 17 && hour < 21) {
    greeting = 'Good evening';
  } else {
    greeting = 'Good night';
  }

  const greetingTime = document.getElementById('greetingTime');
  const greetingName = document.getElementById('greetingName');

  if (greetingTime) greetingTime.textContent = greeting;
  if (greetingName) greetingName.textContent = userName;
}

// ===== Init =====
function init() {
  const savedKey = localStorage.getItem('aihubmix_api_key') || '';
  apiKeyInput.value = savedKey;

  const savedModel = localStorage.getItem('aihubmix_model') || 'gpt-4.1-free';
  modelSelect.value = savedModel;

  // Load notification preference
  const savedNotify = localStorage.getItem('ai_notifications');
  if (savedNotify !== null) {
    notifyToggle.checked = savedNotify === 'true';
  }

  renderHistory();

  if (chats.length > 0) {
    const lastId = localStorage.getItem('ai_current_chat');
    if (lastId && chats.find(c => c.id === lastId)) {
      loadChat(lastId);
    }
  }

  // Auto-resize input (homepage)
  messageInput.addEventListener('input', autoResize);

  // Image upload handler
  imageUpload.addEventListener('change', handleImageUpload);

  // Online/Offline detection
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  updateOnlineStatus();

  // Register Service Worker
  registerServiceWorker();

  // PWA Install prompt
  setupInstallPrompt();

  // Check for API key
  if (!savedKey) {
    setTimeout(() => {
      showToast('Set your API key in Settings to start chatting', 'error');
    }, 1000);
  }

  // Update dynamic greeting
  updateGreeting();

  // Handle home input
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const text = messageInput.value.trim();
      if (text) {
        sendFromHome();
      }
    }
  });

  // Handle chat input
  chatMessageInput.addEventListener('input', autoResizeChat);
  chatMessageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
}

function autoResizeChat() {
  chatMessageInput.style.height = 'auto';
  chatMessageInput.style.height = Math.min(chatMessageInput.scrollHeight, 150) + 'px';
}

function autoResize() {
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 150) + 'px';
}

function handleHomeKeyDown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendFromHome();
  }
}

function sendFromHome() {
  const text = messageInput.value.trim();
  const hasImages = uploadedImages.length > 0;
  
  if (!text && !hasImages) {
    showToast('Type a message or upload an image', 'error');
    return;
  }
  
  const apiKey = getApiKey();
  if (!apiKey) {
    showToast('Please set your API key in Settings', 'error');
    openSettings();
    return;
  }
  
  // Switch to conversation mode
  chatMain.classList.add('conversation-active');
  const chatInputArea = document.getElementById('chatInputArea');
  chatInputArea.classList.remove('hidden');
  
  // Create chat with title
  const title = text ? (text.slice(0, 40) || 'New Chat') : (hasImages ? 'Image Chat' : 'New Chat');
  createChat(title);
  chatTitle.textContent = title;
  welcomeScreen.classList.add('hidden');
  messagesContainer.classList.remove('hidden');
  
  // Clone images for this conversation
  const imagesForChat = [...uploadedImages];
  const typesForChat = [...uploadedImageTypes];
  
  // Clear home inputs
  messageInput.value = '';
  uploadedImages = [];
  uploadedImageTypes = [];
  renderHomeImagePreview();
  
  // Send the message
  sendMessageWithImages(text, imagesForChat, typesForChat);
}

async function sendMessageWithImages(text, images, imageTypes) {
  const apiKey = getApiKey();
  if (!apiKey) return;
  
  if (isStreaming) return;
  
  const chat = getCurrentChat();
  if (!chat) return;
  
  // Add user message
  const userMessage = {
    role: 'user',
    content: text,
    imageUrls: images.length > 0 ? images : null
  };
  chat.messages.push(userMessage);
  
  // Show in DOM
  if (images.length > 0) {
    images.forEach(imgUrl => appendMessageToDOM('user', text, imgUrl, true));
  } else {
    appendMessageToDOM('user', text, null, true);
  }
  
  // Build API messages
  const apiMessages = chat.messages.map(msg => {
    if (msg.imageUrls && msg.imageUrls.length > 0) {
      const contentArray = [];
      if (msg.content) {
        contentArray.push({ type: 'text', text: msg.content });
      } else {
        contentArray.push({ type: 'text', text: 'What do you see in these images?' });
      }
      msg.imageUrls.forEach(imgUrl => {
        contentArray.push({ type: 'image_url', image_url: { url: imgUrl } });
      });
      return { role: msg.role, content: contentArray };
    } else if (msg.imageUrl) {
      return {
        role: msg.role,
        content: [
          { type: 'text', text: msg.content || 'What do you see in this image?' },
          { type: 'image_url', image_url: { url: msg.imageUrl } }
        ]
      };
    }
    return { role: msg.role, content: msg.content };
  });
  
  // Show typing
  isStreaming = true;
  sendBtn.disabled = true;
  typingIndicator.classList.remove('hidden');
  scrollToBottom();
  
  try {
    const response = await fetch('https://aihubmix.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: getModel(),
        messages: apiMessages,
        stream: true
      })
    });
    
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `API error: ${response.status}`);
    }
    
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let assistantContent = '';
    
    const assistantMsg = { role: 'assistant', content: '' };
    chat.messages.push(assistantMsg);
    
    const msgEl = appendMessageToDOM('assistant', '', null, true);
    const bubbleEl = msgEl.querySelector('.message-bubble');
    
    typingIndicator.classList.add('hidden');
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      const chunk = decoder.decode(value, { stream: true });
      const lines = chunk.split('\n');
      
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          
          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              assistantContent += delta;
              bubbleEl.innerHTML = formatMarkdown(assistantContent);
              addCopyButtons(bubbleEl);
              scrollToBottom();
            }
          } catch (parseErr) {}
        }
      }
    }
    
    assistantMsg.content = assistantContent;
    saveChats();
    
  } catch (error) {
    typingIndicator.classList.add('hidden');
    console.error('API Error:', error);
    
    if (chat.messages.length > 0 && chat.messages[chat.messages.length - 1].role === 'assistant' && chat.messages[chat.messages.length - 1].content === '') {
      chat.messages.pop();
    }
    
    appendMessageToDOM('assistant', `⚠️ Error: ${error.message}`, null, true);
    showToast('Failed to get response', 'error');
  } finally {
    isStreaming = false;
    sendBtn.disabled = false;
    saveChats();
  }
}

function autoResize() {
  messageInput.style.height = 'auto';
  messageInput.style.height = Math.min(messageInput.scrollHeight, 150) + 'px';
}

// ===== Service Worker Registration =====
async function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    try {
      serviceWorkerRegistration = await navigator.serviceWorker.register('sw.js');
      console.log('Service Worker registered:', serviceWorkerRegistration);

      // Check for updates
      serviceWorkerRegistration.addEventListener('updatefound', () => {
        const newWorker = serviceWorkerRegistration.installing;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'waiting' && navigator.serviceWorker.controller) {
            updateBanner.classList.remove('hidden');
          }
        });
      });
    } catch (error) {
      console.log('Service Worker registration failed:', error);
    }
  }
}

function updateServiceWorker() {
  if (serviceWorkerRegistration && serviceWorkerRegistration.waiting) {
    serviceWorkerRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    window.location.reload();
  }
}

// ===== PWA Install Prompt =====
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    
    // Only show if user hasn't dismissed
    if (localStorage.getItem('ai_install_dismissed') !== 'true') {
      installBanner.classList.remove('hidden');
    }
  });

  window.addEventListener('appinstalled', () => {
    installBanner.classList.add('hidden');
    deferredPrompt = null;
    localStorage.setItem('ai_install_dismissed', 'true');
  });
}

async function installPWA() {
  if (!deferredPrompt) return;

  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  console.log('Install prompt outcome:', outcome);
  deferredPrompt = null;
  installBanner.classList.add('hidden');
}

function dismissInstall() {
  installBanner.classList.add('hidden');
  localStorage.setItem('ai_install_dismissed', 'true');
}

// ===== Online/Offline Handling =====
function handleOnline() {
  isOnline = true;
  updateOnlineStatus();
  processOfflineQueue();
}

function handleOffline() {
  isOnline = false;
  updateOnlineStatus();
}

function updateOnlineStatus() {
  if (isOnline) {
    offlineIndicator.classList.add('hidden');
  } else {
    offlineIndicator.classList.remove('hidden');
  }
}

async function processOfflineQueue() {
  if (offlineQueue.length === 0) return;

  console.log(`Processing ${offlineQueue.length} queued messages`);
  
  while (offlineQueue.length > 0) {
    const queuedMsg = offlineQueue.shift();
    // Re-send the message
    await resendQueuedMessage(queuedMsg);
  }
  
  saveOfflineQueue();
}

function saveOfflineQueue() {
  localStorage.setItem('ai_offline_queue', JSON.stringify(offlineQueue));
}

function loadOfflineQueue() {
  const saved = localStorage.getItem('ai_offline_queue');
  if (saved) {
    offlineQueue = JSON.parse(saved);
  }
}

// ===== API Key & Settings =====
function openSettings() {
  settingsModal.classList.remove('hidden');
}

function closeSettings() {
  settingsModal.classList.add('hidden');
}

function saveSettings() {
  const key = apiKeyInput.value.trim();
  const model = modelSelect.value;
  const notifications = notifyToggle.checked;

  if (!key) {
    showToast('Please enter an API key', 'error');
    return;
  }

  localStorage.setItem('aihubmix_api_key', key);
  localStorage.setItem('aihubmix_model', model);
  localStorage.setItem('ai_notifications', notifications.toString());
  
  // Request notification permission if enabled
  if (notifications && 'Notification' in window) {
    Notification.requestPermission();
  }

  closeSettings();
  showToast('Settings saved successfully!', 'success');
}

function toggleApiKeyVisibility() {
  const input = apiKeyInput;
  input.type = input.type === 'password' ? 'text' : 'password';
}

function getApiKey() {
  return localStorage.getItem('aihubmix_api_key') || '';
}

function getModel() {
  return localStorage.getItem('aihubmix_model') || 'gpt-4.1-free';
}

// ===== Chat Management =====
function startNewChat() {
  currentChatId = null;
  messagesContainer.innerHTML = '';
  messagesContainer.classList.add('hidden');
  welcomeScreen.classList.remove('hidden');
  chatTitle.textContent = 'New Chat';
  messageInput.value = '';
  chatMessageInput.value = '';
  chatMain.classList.remove('conversation-active');
  const chatInputArea = document.getElementById('chatInputArea');
  chatInputArea.classList.add('hidden');
  uploadedImages = [];
  uploadedImageBase64 = null;
  renderHomeImagePreview();
  removeUploadedImage();
  renderHistory();
  closeSidebarMobile();
}

function goToHome() {
  startNewChat();
}

function createChat(title) {
  const chat = {
    id: 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    title: title,
    messages: [],
    createdAt: new Date().toISOString()
  };
  chats.unshift(chat);
  currentChatId = chat.id;
  saveChats();
  renderHistory();
  return chat;
}

function getCurrentChat() {
  return chats.find(c => c.id === currentChatId);
}

function loadChat(chatId) {
  const chat = chats.find(c => c.id === chatId);
  if (!chat) return;

  currentChatId = chatId;
  localStorage.setItem('ai_current_chat', chatId);
  chatTitle.textContent = chat.title;
  welcomeScreen.classList.add('hidden');
  messagesContainer.classList.remove('hidden');
  chatMain.classList.add('conversation-active');
  const chatInputArea = document.getElementById('chatInputArea');
  chatInputArea.classList.remove('hidden');
  messagesContainer.innerHTML = '';

  chat.messages.forEach(msg => {
    appendMessageToDOM(msg.role, msg.content, msg.imageUrl, false);
  });

  renderHistory();
  closeSidebarMobile();
  scrollToBottom();
}

function deleteChat(chatId, e) {
  if (e) e.stopPropagation();
  chats = chats.filter(c => c.id !== chatId);
  saveChats();

  if (currentChatId === chatId) {
    startNewChat();
  }

  renderHistory();
  showToast('Chat deleted', 'success');
}

function deleteCurrentChat() {
  if (!currentChatId) {
    showToast('No chat to delete', 'error');
    return;
  }
  showConfirm('Delete this chat?', 'This action cannot be undone.', () => {
    deleteChat(currentChatId);
  });
}

function deleteAllHistory() {
  if (chats.length === 0) {
    showToast('No history to delete', 'error');
    return;
  }
  showConfirm('Delete ALL chat history?', 'This will permanently delete all your conversations.', () => {
    chats = [];
    saveChats();
    startNewChat();
    renderHistory();
    showToast('All history deleted', 'success');
  });
}

function saveChats() {
  localStorage.setItem('ai_chats', JSON.stringify(chats));
}

function exportChat() {
  if (!currentChatId) {
    showToast('No chat to export', 'error');
    return;
  }
  
  const chat = getCurrentChat();
  if (!chat) return;

  let exportText = `AI Chat Export - ${chat.title}\n`;
  exportText += `Date: ${new Date().toISOString()}\n`;
  exportText += '='.repeat(50) + '\n\n';

  chat.messages.forEach(msg => {
    const role = msg.role === 'user' ? 'You' : 'AI';
    exportText += `[${role}]: ${msg.content}\n`;
    if (msg.imageUrl) {
      exportText += `[Image attached]\n`;
    }
    exportText += '\n';
  });

  const blob = new Blob([exportText], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ai-chat-${chat.title.replace(/\s+/g, '-')}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  
  showToast('Chat exported!', 'success');
}

function copyChat() {
  if (!currentChatId) {
    showToast('No chat to copy', 'error');
    return;
  }
  
  const chat = getCurrentChat();
  if (!chat) return;

  let text = `AI Chat - ${chat.title}\n${'='.repeat(40)}\n\n`;
  chat.messages.forEach(msg => {
    const role = msg.role === 'user' ? 'You' : 'AI';
    text += `[${role}]: ${msg.content}\n\n`;
  });

  navigator.clipboard.writeText(text).then(() => {
    showToast('Chat copied to clipboard!', 'success');
  }).catch(() => {
    showToast('Failed to copy', 'error');
  });
}

// ===== History Rendering =====
function renderHistory() {
  historySection.innerHTML = '';

  if (chats.length === 0) {
    historySection.innerHTML = '<p style="color:var(--text-muted);font-size:0.82rem;padding:8px 12px;">No conversations yet</p>';
    return;
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

  const todayChats = [];
  const yesterdayChats = [];
  const olderChats = [];

  chats.forEach(chat => {
    const chatDate = new Date(chat.createdAt);
    if (chatDate >= today) {
      todayChats.push(chat);
    } else if (chatDate >= yesterday) {
      yesterdayChats.push(chat);
    } else {
      olderChats.push(chat);
    }
  });

  if (todayChats.length > 0) {
    const group = document.createElement('div');
    group.className = 'history-group';
    group.innerHTML = '<div class="history-group-title">Today</div>';
    todayChats.forEach(chat => {
      group.appendChild(createHistoryItem(chat));
    });
    historySection.appendChild(group);
  }

  if (yesterdayChats.length > 0) {
    const group = document.createElement('div');
    group.className = 'history-group';
    group.innerHTML = '<div class="history-group-title">Yesterday</div>';
    yesterdayChats.forEach(chat => {
      group.appendChild(createHistoryItem(chat));
    });
    historySection.appendChild(group);
  }

  if (olderChats.length > 0) {
    const group = document.createElement('div');
    group.className = 'history-group';
    group.innerHTML = '<div class="history-group-title">Previous 7 Days</div>';
    olderChats.forEach(chat => {
      group.appendChild(createHistoryItem(chat));
    });
    historySection.appendChild(group);
  }
}

function createHistoryItem(chat) {
  const item = document.createElement('div');
  item.className = 'history-item' + (chat.id === currentChatId ? ' active' : '');
  item.onclick = () => loadChat(chat.id);

  const title = document.createElement('span');
  title.className = 'history-item-title';
  title.textContent = chat.title;

  const delBtn = document.createElement('button');
  delBtn.className = 'history-item-delete';
  delBtn.textContent = '🗑️';
  delBtn.onclick = (e) => deleteChat(chat.id, e);

  item.appendChild(title);
  item.appendChild(delBtn);
  return item;
}

// ===== Image Upload =====
function handleImageUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    showToast('Please upload an image file', 'error');
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    showToast('Image must be less than 10MB', 'error');
    return;
  }

  // Store single image for chat mode (backward compatibility)
  uploadedImageType = file.type;
  uploadedImages = [];
  uploadedImageTypes = [];
  
  const reader = new FileReader();
  reader.onload = (ev) => {
    uploadedImageBase64 = ev.target.result;
    uploadedImagePreview.src = uploadedImageBase64;
    uploadedImages = [ev.target.result];
    uploadedImageTypes = [file.type];
    imagePreviewBar.classList.remove('hidden');
  };
  reader.readAsDataURL(file);

  imageUpload.value = '';
}

function removeUploadedImage() {
  uploadedImages = [];
  uploadedImageTypes = [];
  uploadedImagePreview.src = '';
  imagePreviewBar.classList.add('hidden');
}

// ===== Home Image Upload =====
function handleHomeImageUpload(e) {
  const files = e.target.files;
  if (!files || files.length === 0) return;
  
  const maxImages = 5;
  if (files.length > maxImages) {
    showToast(`Maximum ${maxImages} images allowed`, 'error');
    return;
  }
  
  let loadedCount = 0;
  const newImages = [];
  const newTypes = [];
  
  Array.from(files).forEach((file, index) => {
    if (!file.type.startsWith('image/')) {
      showToast('Please upload image files only', 'error');
      return;
    }
    
    if (file.size > 10 * 1024 * 1024) {
      showToast('Image must be less than 10MB', 'error');
      return;
    }
    
    const reader = new FileReader();
    reader.onload = (ev) => {
      newImages.push(ev.target.result);
      newTypes.push(file.type);
      loadedCount++;
      
      if (loadedCount === files.length) {
        uploadedImages = [...uploadedImages, ...newImages];
        uploadedImageTypes = [...uploadedImageTypes, ...newTypes];
        renderHomeImagePreview();
      }
    };
    reader.readAsDataURL(file);
  });
  
  e.target.value = '';
}

function renderHomeImagePreview() {
  const previewContainer = document.getElementById('homeImagePreview');
  const grid = document.getElementById('homeImagesGrid');
  
  if (uploadedImages.length === 0) {
    previewContainer.classList.add('hidden');
    grid.innerHTML = '';
    return;
  }
  
  previewContainer.classList.remove('hidden');
  grid.innerHTML = '';
  
  uploadedImages.forEach((imgData, index) => {
    const thumb = document.createElement('div');
    thumb.className = 'home-image-thumb';
    
    const img = document.createElement('img');
    img.src = imgData;
    img.alt = 'Upload ' + (index + 1);
    
    const removeBtn = document.createElement('button');
    removeBtn.className = 'remove-home-image';
    removeBtn.innerHTML = '✕';
    removeBtn.onclick = () => removeHomeImage(index);
    
    thumb.appendChild(img);
    thumb.appendChild(removeBtn);
    grid.appendChild(thumb);
  });
}

function removeHomeImage(index) {
  uploadedImages.splice(index, 1);
  uploadedImageTypes.splice(index, 1);
  renderHomeImagePreview();
}

// ===== Send Message =====
async function sendMessage() {
  const isConversation = chatMain.classList.contains('conversation-active');
  const input = isConversation ? chatMessageInput : messageInput;
  const text = input.value.trim();
  
  // Handle images from both arrays (homepage + chat mode)
  let imagesToSend = [...uploadedImages];
  if (uploadedImageBase64 && !imagesToSend.includes(uploadedImageBase64)) {
    imagesToSend.push(uploadedImageBase64);
  }
  
  if (!text && imagesToSend.length === 0) return;

  const apiKey = getApiKey();
  if (!apiKey) {
    showToast('Please set your API key in Settings', 'error');
    openSettings();
    return;
  }

  if (isStreaming) return;

  // Enable conversation mode if not already
  if (!isConversation) {
    chatMain.classList.add('conversation-active');
    const chatInputArea = document.getElementById('chatInputArea');
    chatInputArea.classList.remove('hidden');
  }

  // Create chat if needed
  if (!currentChatId) {
    const title = text.slice(0, 50) || 'New Chat';
    createChat(title);
    welcomeScreen.classList.add('hidden');
    messagesContainer.classList.remove('hidden');
    chatTitle.textContent = title;
  }

  const chat = getCurrentChat();
  if (!chat) return;

  // Add user message to chat
  const userMessage = {
    role: 'user',
    content: text,
    imageUrls: imagesToSend.length > 0 ? imagesToSend : null
  };
  chat.messages.push(userMessage);

  // Show in DOM
  if (imagesToSend.length > 0) {
    imagesToSend.forEach(imgUrl => {
      appendMessageToDOM('user', text, imgUrl, true);
    });
  } else {
    appendMessageToDOM('user', text, null, true);
  }

  // Clear input and images
  input.value = '';
  input.style.height = 'auto';
  uploadedImages = [];
  uploadedImageBase64 = null;
  if (!isConversation) {
    renderHomeImagePreview();
  }
  removeUploadedImage();

  // Build messages for API (support multiple images)
  const apiMessages = chat.messages.map(msg => {
    if (msg.imageUrls && msg.imageUrls.length > 0) {
      const contentArray = [];
      if (msg.content) {
        contentArray.push({ type: 'text', text: msg.content });
      } else {
        contentArray.push({ type: 'text', text: 'What do you see in these images?' });
      }
      msg.imageUrls.forEach(imgUrl => {
        contentArray.push({
          type: 'image_url',
          image_url: { url: imgUrl }
        });
      });
      return { role: msg.role, content: contentArray };
    } else if (msg.imageUrl) {
      return {
        role: msg.role,
        content: [
          { type: 'text', text: msg.content || 'What do you see in this image?' },
          {
            type: 'image_url',
            image_url: { url: msg.imageUrl }
          }
        ]
      };
    }
    return { role: msg.role, content: msg.content };
  });

  // Check if offline
  if (!isOnline) {
    // Queue the message
    offlineQueue.push({
      chatId: currentChatId,
      apiMessages: apiMessages,
      timestamp: Date.now()
    });
    saveOfflineQueue();
    showToast('Message queued. Will send when online.', 'success');
    return;
  }

  // Show typing
  isStreaming = true;
  sendBtn.disabled = true;
  typingIndicator.classList.remove('hidden');
  scrollToBottom();

  try {
    const response = await fetch('https://aihubmix.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: getModel(),
        messages: apiMessages,
        stream: true
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `API error: ${response.status}`);
    }

    // Streaming response
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let assistantContent = '';

    // Add assistant message bubble
    const assistantMsg = { role: 'assistant', content: '' };
    chat.messages.push(assistantMsg);

    const msgEl = appendMessageToDOM('assistant', '', null, true);
    const bubbleEl = msgEl.querySelector('.message-bubble');

    typingIndicator.classList.add('hidden');

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value, { stream: true });
      const lines = chunk.split('\n');

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              assistantContent += delta;
              bubbleEl.innerHTML = formatMarkdown(assistantContent);
              addCopyButtons(bubbleEl);
              scrollToBottom();
            }
          } catch (parseErr) {
            // Skip unparseable chunks
          }
        }
      }
    }

    // Save final content
    assistantMsg.content = assistantContent;
    saveChats();

    // Send notification if enabled and tab is not focused
    if (notifyToggle.checked && !document.hasFocus() && 'Notification' in window && Notification.permission === 'granted') {
      const preview = assistantContent.slice(0, 100) + (assistantContent.length > 100 ? '...' : '');
      new Notification('AI Chat', {
        body: preview,
        icon: 'icons/icon-192x192.png'
      });
    }

  } catch (error) {
    typingIndicator.classList.add('hidden');
    console.error('API Error:', error);

    // Remove the empty assistant message
    if (chat.messages.length > 0 && chat.messages[chat.messages.length - 1].role === 'assistant' && chat.messages[chat.messages.length - 1].content === '') {
      chat.messages.pop();
    }

    appendMessageToDOM('assistant', `⚠️ Error: ${error.message}`, null, true);
    showToast('Failed to get response', 'error');
  } finally {
    isStreaming = false;
    sendBtn.disabled = false;
    saveChats();
  }
}

// Resend a queued message when back online
async function resendQueuedMessage(queuedData) {
  const apiKey = getApiKey();
  if (!apiKey) return;

  isStreaming = true;
  sendBtn.disabled = true;

  try {
    const response = await fetch('https://aihubmix.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: getModel(),
        messages: queuedData.apiMessages,
        stream: true
      })
    });

    if (!response.ok) throw new Error('API error');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let assistantContent = '';

    const chat = chats.find(c => c.id === queuedData.chatId);
    if (!chat) return;

    const assistantMsg = { role: 'assistant', content: '' };
    chat.messages.push(assistantMsg);

    // If this chat is currently loaded, show the message
    if (queuedData.chatId === currentChatId) {
      const msgEl = appendMessageToDOM('assistant', '', null, true);
      const bubbleEl = msgEl.querySelector('.message-bubble');

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6).trim();
            if (data === '[DONE]') continue;

            try {
              const parsed = JSON.parse(data);
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) {
                assistantContent += delta;
                bubbleEl.innerHTML = formatMarkdown(assistantContent);
                addCopyButtons(bubbleEl);
                scrollToBottom();
              }
            } catch (parseErr) {}
          }
        }
      }
    } else {
      // Just collect the content
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        // Parse and accumulate...
      }
    }

    assistantMsg.content = assistantContent;
    saveChats();

  } catch (error) {
    console.error('Failed to resend queued message:', error);
    // Re-queue the message
    offlineQueue.unshift(queuedData);
  } finally {
    isStreaming = false;
    sendBtn.disabled = false;
    saveOfflineQueue();
    saveChats();
  }
}

// ===== DOM Helpers =====
function appendMessageToDOM(role, content, imageUrl, animate) {
  const msgDiv = document.createElement('div');
  msgDiv.className = `message ${role}`;
  if (animate) msgDiv.style.animation = 'fadeIn 0.3s ease';

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = role === 'user' ? '👤' : '🤖';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  if (imageUrl) {
    const img = document.createElement('img');
    img.className = 'message-image';
    img.src = imageUrl;
    img.alt = 'Uploaded image';
    img.onclick = () => showImagePreview(imageUrl);
    bubble.appendChild(img);
  }

  if (content) {
    const contentDiv = document.createElement('div');
    if (role === 'assistant') {
      contentDiv.innerHTML = formatMarkdown(content);
    } else {
      contentDiv.textContent = content;
    }
    bubble.appendChild(contentDiv);
  }

  // Add copy button for the entire message
  if (role === 'assistant' && content) {
    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy-btn';
    copyBtn.innerHTML = '📋 Copy';
    copyBtn.onclick = () => {
      navigator.clipboard.writeText(content).then(() => {
        copyBtn.innerHTML = '✅ Copied!';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.innerHTML = '📋 Copy';
          copyBtn.classList.remove('copied');
        }, 2000);
      });
    };
    bubble.appendChild(copyBtn);
  }

  msgDiv.appendChild(avatar);
  msgDiv.appendChild(bubble);
  messagesContainer.appendChild(msgDiv);
  scrollToBottom();

  // Add copy buttons to code blocks and tables
  if (role === 'assistant') {
    addCopyButtons(bubble);
  }

  return msgDiv;
}

function addCopyButtons(container) {
  // Add copy buttons to code blocks
  container.querySelectorAll('pre').forEach(pre => {
    if (pre.querySelector('.copy-btn')) return; // Already has one

    const wrapper = document.createElement('div');
    wrapper.className = 'code-block-wrapper';
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy-btn';
    copyBtn.innerHTML = '📋 Copy';
    copyBtn.onclick = () => {
      const code = pre.textContent;
      navigator.clipboard.writeText(code).then(() => {
        copyBtn.innerHTML = '✅ Copied!';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.innerHTML = '📋 Copy';
          copyBtn.classList.remove('copied');
        }, 2000);
      });
    };
    wrapper.appendChild(copyBtn);
  });

  // Add copy buttons to tables
  container.querySelectorAll('table').forEach(table => {
    if (table.querySelector('.copy-btn')) return;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy-btn';
    copyBtn.innerHTML = '📋 Copy Table';
    copyBtn.style.position = 'relative';
    copyBtn.style.top = '0';
    copyBtn.style.right = '0';
    copyBtn.style.marginBottom = '8px';
    copyBtn.onclick = () => {
      const tableText = tableToText(table);
      navigator.clipboard.writeText(tableText).then(() => {
        copyBtn.innerHTML = '✅ Copied!';
        copyBtn.classList.add('copied');
        setTimeout(() => {
          copyBtn.innerHTML = '📋 Copy Table';
          copyBtn.classList.remove('copied');
        }, 2000);
      });
    };
    table.parentNode.insertBefore(copyBtn, table);
  });
}

function tableToText(table) {
  let text = '';
  const rows = table.querySelectorAll('tr');
  rows.forEach(row => {
    const cells = row.querySelectorAll('th, td');
    const cellTexts = Array.from(cells).map(cell => cell.textContent.trim());
    text += cellTexts.join('\t') + '\n';
  });
  return text.trim();
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  });
}

function focusInput() {
  messageInput.focus();
}

// ===== Markdown Formatting =====
function formatMarkdown(text) {
  if (!text) return '';

  let html = text;

  // Escape HTML first
  html = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Code blocks (```language\n...\n```)
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const langLabel = lang ? `<span style="font-size:0.75rem;color:var(--text-muted);display:block;margin-bottom:4px;">${lang}</span>` : '';
    const lineCount = code.trim().split('\n').length;
    const showLineNumbers = lineCount > 5;
    
    if (showLineNumbers) {
      const lineNumbers = Array.from({length: lineCount}, (_, i) => i + 1).join('\n');
      return `<div class="code-block-wrapper"><div class="code-with-lines"><div class="line-numbers"><pre>${lineNumbers}</pre></div><pre>${langLabel}<code>${code.trim()}</code></pre></div></div>`;
    }
    return `<div class="code-block-wrapper"><pre>${langLabel}<code>${code.trim()}</code></pre></div>`;
  });

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Italic
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Headers
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Horizontal rule
  html = html.replace(/^---$/gm, '<div class="section-separator"></div>');

  // Blockquotes
  html = html.replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>');

  // Unordered lists
  html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
  // Wrap consecutive li elements in ul
  html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');

  // Numbered lists
  html = html.replace(/^\d+\. (.+)$/gm, '<oli>$1</oli>');
  html = html.replace(/((?:<oli>.*<\/oli>\n?)+)/g, '<ol>$1</ol>');
  html = html.replace(/<oli>/g, '<li>');
  html = html.replace(/<\/oli>/g, '</li>');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  // Tables (simple markdown tables)
  html = html.replace(/^(\|.+\|)\n(\|[\s\-:|]+\|)\n((?:\|.+\|\n?)+)/gm, (match, header, separator, body) => {
    const headers = header.split('|').filter(h => h.trim());
    const rows = body.trim().split('\n').map(row => row.split('|').filter(c => c.trim()));
    
    let tableHtml = '<table><thead><tr>';
    headers.forEach(h => { tableHtml += `<th>${h.trim()}</th>`; });
    tableHtml += '</tr></thead><tbody>';
    rows.forEach(row => {
      tableHtml += '<tr>';
      row.forEach(cell => { tableHtml += `<td>${cell.trim()}</td>`; });
      tableHtml += '</tr>';
    });
    tableHtml += '</tbody></table>';
    return tableHtml;
  });

  // Details/summary
  html = html.replace(/<details>\s*<summary>(.+?)<\/summary>\s*(.*?)\s*<\/details>/gs, '<details><summary>$1</summary><div>$2</div></details>');

  // Key takeaways box
  html = html.replace(/### Key Takeaways\n((?:[\-\*] .+\n?)+)/g, '<div class="key-takeaways"><h4>Key Takeaways</h4><ul>$1</ul></div>');

  // Breadcrumb navigation
  html = html.replace(/\[TOC\]/g, '<div class="breadcrumb-nav" id="toc"></div>');

  // Line breaks
  html = html.replace(/\n/g, '<br>');

  return html;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ===== Image Preview =====
function showImagePreview(src) {
  const modal = document.getElementById('imagePreviewModal');
  const img = document.getElementById('previewImage');
  img.src = src;
  modal.classList.remove('hidden');
}

function closeImagePreview() {
  document.getElementById('imagePreviewModal').classList.add('hidden');
}

// ===== Sidebar Toggle =====
function toggleSidebar() {
  const sidebarOverlay = document.getElementById('sidebarOverlay');
  
  if (window.innerWidth <= 768) {
    sidebar.classList.toggle('show-mobile');
    sidebarOverlay.classList.toggle('show');
  } else {
    sidebar.classList.toggle('hidden-sidebar');
  }
}

function closeSidebarMobile() {
  const sidebarOverlay = document.getElementById('sidebarOverlay');
  if (window.innerWidth <= 768) {
    sidebar.classList.remove('show-mobile');
    if (sidebarOverlay) sidebarOverlay.classList.remove('show');
  }
}

// Close sidebar on overlay tap (mobile)
document.addEventListener('click', (e) => {
  if (window.innerWidth <= 768 && sidebar.classList.contains('show-mobile')) {
    if (!sidebar.contains(e.target) && !e.target.classList.contains('hamburger')) {
      sidebar.classList.remove('show-mobile');
    }
  }
});

// ===== Toast Notification =====
function showToast(message, type) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = `toast ${type || ''}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// ===== Confirm Dialog =====
function showConfirm(title, message, onConfirm) {
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';

  overlay.innerHTML = `
    <div class="confirm-dialog">
      <h3>${title}</h3>
      <p>${message}</p>
      <div class="confirm-actions">
        <button class="btn-confirm-cancel">Cancel</button>
        <button class="btn-confirm-delete">Delete</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector('.btn-confirm-cancel').onclick = () => overlay.remove();
  overlay.querySelector('.btn-confirm-delete').onclick = () => {
    overlay.remove();
    onConfirm();
  };
  overlay.onclick = (e) => {
    if (e.target === overlay) overlay.remove();
  };
}

// ===== Initialize =====
loadOfflineQueue();
init();

// ===== Window Resize Handler =====
let resizeTimer;
window.addEventListener('resize', function() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(function() {
    // Recalculate layout on window resize
    const isMobile = window.innerWidth <= 768;
    const chatMain = document.querySelector('.chat-main');
    
    // Adjust welcome screen padding based on screen size
    const welcomeScreen = document.getElementById('welcomeScreen');
    if (welcomeScreen && !welcomeScreen.classList.contains('hidden')) {
      welcomeScreen.style.padding = isMobile ? '16px' : '40px';
    }
  }, 100);
});