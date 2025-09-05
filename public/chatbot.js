document.addEventListener('DOMContentLoaded', () => {
    const chatToggle = document.querySelector('.chat-toggle');
    const chatContainer = document.querySelector('.chat-container');
    const closeChat = document.querySelector('.close-chat');
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const chatBody = document.querySelector('.chat-body');

    // --- Event Listeners ---
    chatToggle.addEventListener('click', toggleChat);
    closeChat.addEventListener('click', () => toggleChat(false));
    chatForm.addEventListener('submit', handleUserMessage);

    /**
     * Toggles the chat window's visibility.
     * @param {boolean|undefined} forceState - Optional: true to open, false to close.
     */
    function toggleChat(forceState) {
        if (forceState === undefined) {
            chatContainer.classList.toggle('open');
        } else {
            chatContainer.classList.toggle('open', forceState);
        }
        
        // If we are opening the chat and it's the first time, add a welcome message.
        if (chatContainer.classList.contains('open') && chatBody.children.length === 0) {
            addMessageToChat('bot', 'Hello! How can I help you today?');
        }
    }

    /**
     * Handles the user submitting a message.
     * @param {Event} e - The form submission event.
     */
    async function handleUserMessage(e) { // Make the function async
        e.preventDefault();
        const message = chatInput.value.trim();
        if (!message) return;

        addMessageToChat('user', message);
        chatInput.value = '';

        // Disable the form while waiting for the bot's response
        chatInput.disabled = true;

        // Get the response from your server and add it to the chat
        try {
            const botResponse = await generateBotResponse(message); // Use await
            addMessageToChat('bot', botResponse);
        } catch (error) {
            console.error("Chatbot request failed:", error);
            addMessageToChat('bot', "Sorry, I'm having trouble connecting. Please try again later.");
        } finally {
            // Re-enable the form
            chatInput.disabled = false;
            chatInput.focus();
        }
    }

    /**
     * Adds a message to the chat body.
     * @param {'user' | 'bot'} sender - Who sent the message.
     * @param {string} text - The message content.
     */
    function addMessageToChat(sender, text) {
        const messageElement = document.createElement('div');
        messageElement.classList.add('chat-message', sender);
        messageElement.textContent = text;
        chatBody.appendChild(messageElement);

        // Scroll to the bottom of the chat
        chatBody.scrollTop = chatBody.scrollHeight;
    }

    /**
     * Sends the user's message to the server and returns the AI's response.
     * @param {string} userInput - The user's message.
     */
    async function generateBotResponse(userInput) {
        // This function now sends the data to your Node.js proxy
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ message: userInput }),
        });

        if (!response.ok) {
            throw new Error(`Network response was not ok: ${response.statusText}`);
        }

        const data = await response.json();

        // Your Flask server returns a JSON object like { "response": "..." }
        // so we return the 'response' property.
        return data.response;
    }
});