let currentThreadId = null;
let currentMessage = null;
let isStreaming = false;

function addMessage(content, isUser = false) {
    const messagesContainer = document.getElementById('chatMessages');
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${isUser ? 'user-message' : 'bot-message'}`;
    
    if (isUser) {
        messageDiv.innerHTML = `<div class="message-content">${content}</div>`;
    } else {
        messageDiv.innerHTML = `<div class="message-content" id="streaming-content"></div>`;
    }
    
    messagesContainer.appendChild(messageDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    
    return messageDiv;
}

function updateStreamingMessage(content) {
    const streamingContent = document.getElementById('streaming-content');
    if (streamingContent) {
        streamingContent.innerHTML = content;
        document.getElementById('chatMessages').scrollTop = document.getElementById('chatMessages').scrollHeight;
    }
}

function finishStreamingMessage() {
    const streamingContent = document.getElementById('streaming-content');
    if (streamingContent) {
        streamingContent.removeAttribute('id');
    }
    isStreaming = false;
}

function parseCharacterData(jsonString) {
    try {
        const characters = JSON.parse(jsonString);
        if (Array.isArray(characters)) {
            return characters.map(char => {
                if (char.image && char.image.trim() !== '') {
                    return `<div class="character-card">
                        <img src="${char.image}" alt="${char.name}" class="character-image" onerror="this.style.display='none'">
                        <div class="character-info">
                            <h3>${char.name}</h3>
                            <p><strong>House:</strong> ${char.house || 'Unknown'}</p>
                            <p><strong>Species:</strong> ${char.species || 'Unknown'}</p>
                            ${char.actor ? `<p><strong>Actor:</strong> ${char.actor}</p>` : ''}
                        </div>
                    </div>`;
                }
                return `<div class="character-info">
                    <h3>${char.name}</h3>
                    <p><strong>House:</strong> ${char.house || 'Unknown'}</p>
                    <p><strong>Species:</strong> ${char.species || 'Unknown'}</p>
                    ${char.actor ? `<p><strong>Actor:</strong> ${char.actor}</p>` : ''}
                </div>`;
            }).join('');
        }
    } catch (e) {
        return jsonString;
    }
    return jsonString;
}

function parseCharacterResponse(jsonString) {
    try {
        const response = JSON.parse(jsonString);
        if (response.character_name && response.character_response) {
            return `<div class="character-response">
                <div class="character-response-header">
                    <span class="character-response-icon">🎭</span>
                    <span class="character-response-name">${response.character_name}</span>
                </div>
                <div class="character-response-content">
                    ${marked.parse(response.character_response)}
                </div>
            </div>`;
        }
    } catch (e) {
        return null;
    }
    return null;
}

function sendMessage() {
    const input = document.getElementById('messageInput');
    const message = input.value.trim();
    
    if (!message || isStreaming) return;
    
    // Add user message
    addMessage(message, true);
    input.value = '';
    
    // Add bot message container
    currentMessage = addMessage('', false);
    isStreaming = true;
    
    // Prepare request body
    const requestBody = {
        search: message,
        thread_id: currentThreadId
    };
    
    // Start SSE connection
    fetch('https://nfactorial-llm-backend.onrender.com/chat/stream', {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody)
    })
    .then(response => {
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let accumulatedText = '';
        let toolResults = [];
        
        function readStream() {
            reader.read().then(({ done, value }) => {
                if (done) {
                    finishStreamingMessage();
                    return;
                }
                
                const chunk = decoder.decode(value);
                const lines = chunk.split('\n');
                
                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        try {
                            const data = JSON.parse(line.substring(6));
                            
                            // Update thread_id
                            if (data.thread_id) {
                                currentThreadId = data.thread_id;
                            }
                            
                            // Handle different content types
                            if (data.content !== null && data.content !== undefined) {
                                if (typeof data.content === 'string' && data.content.trim() !== '' && data.content.trim() !== 'null') {
                                    // Check if it's character response JSON
                                    if (data.content.includes('character_name') && data.content.includes('character_response')) {
                                        const characterResponseHtml = parseCharacterResponse(data.content);
                                        if (characterResponseHtml) {
                                            toolResults.push(characterResponseHtml);
                                        }
                                        // Don't add to accumulatedText - we only want to show the UI component
                                    }
                                    // Check if it's JSON character data
                                    else if (data.content.startsWith('[{') || data.content.startsWith('{')) {
                                        const characterHtml = parseCharacterData(data.content);
                                        toolResults.push(characterHtml);
                                    } else {
                                        // Regular text content
                                        accumulatedText += data.content;
                                    }
                                } else if (Array.isArray(data.content)) {
                                    // Handle array content (text chunks, tool calls, etc.)
                                    for (const item of data.content) {
                                        if (item.type === 'text' && item.text) {
                                            accumulatedText += item.text;
                                        } else if (item.type === 'tool_use') {
                                            // Tool use detected, we'll get results later
                                            console.log('Tool use:', item.name);
                                        }
                                    }
                                }
                                
                                // Update the UI with accumulated content
                                let displayContent = '';
                                if (toolResults.length > 0) {
                                    displayContent += '<div class="characters-container">' + toolResults.join('') + '</div>';
                                }
                                if (accumulatedText) {
                                    const markdownHtml = marked.parse(accumulatedText);
                                    displayContent += '<div class="text-content">' + markdownHtml + '</div>';
                                }
                                
                                updateStreamingMessage(displayContent);
                            }
                        } catch (e) {
                            console.error('Error parsing SSE data:', e);
                        }
                    }
                }
                
                readStream();
            }).catch(error => {
                console.error('Stream reading error:', error);
                updateStreamingMessage('Error occurred while streaming response.');
                finishStreamingMessage();
            });
        }
        
        readStream();
    })
    .catch(error => {
        console.error('Fetch error:', error);
        updateStreamingMessage('Error connecting to the server. Please check if the API is running.');
        finishStreamingMessage();
    });
}

// Enter key support
document.getElementById('messageInput').addEventListener('keypress', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

// Auto-focus input
document.getElementById('messageInput').focus();