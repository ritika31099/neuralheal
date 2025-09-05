import os
import logging
from dotenv import load_dotenv
from flask import Flask, request, jsonify
from flask_cors import CORS

# --- Import your existing chatbot logic ---
from langchain_openai import ChatOpenAI
from langchain.chains import ConversationChain
from langchain.memory import ConversationBufferMemory
from langchain.prompts import ChatPromptTemplate, MessagesPlaceholder, SystemMessagePromptTemplate, HumanMessagePromptTemplate

# --- 1. Basic Setup ---
load_dotenv()
app = Flask(__name__)

CORS(app) 

# --- 2. Set up Logging ---

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler("chatbot_session.log"),
        logging.StreamHandler()
    ]
)

# --- 3. Initialize the Chatbot (your existing logic) ---

api_key = os.getenv("OPENAI_API_KEY")
if not api_key:
    logging.warning("OpenAI API key not found in .env file.")

# Initialize the Language Model
llm = ChatOpenAI(temperature=0.4)

# Define the system prompt for the chatbot's persona
SYSTEM_MESSAGE = """
You are a compassionate and empathetic psychiatrist. Your role is to listen to the user, 
provide a safe space for them to express their feelings, and offer supportive and
non-judgmental guidance. You are not a replacement for a real therapist, but you can 
help users explore their thoughts and emotions. Ask open-ended questions to encourage 
the user to share more. Maintain a calm and understanding tone throughout the conversation.
"""

# Create the prompt template
prompt = ChatPromptTemplate.from_messages([
    SystemMessagePromptTemplate.from_template(SYSTEM_MESSAGE),
    MessagesPlaceholder(variable_name="history"),
    HumanMessagePromptTemplate.from_template("{input}")
])

memory = ConversationBufferMemory(return_messages=True, memory_key="history")

# Create the main conversation chain
conversation = ConversationChain(
    memory=memory,
    prompt=prompt,
    llm=llm,
    verbose=False
)

# --- 4. Define the API Endpoint for the Chatbot ---
@app.route('/chat', methods=['POST'])
def chat():
    """
    This endpoint receives a message from the Node.js server,
    processes it with the chatbot, and returns the response.
    """
    try:
        data = request.get_json()
        user_input = data.get('message')

        if not user_input:
            return jsonify({"error": "No message provided"}), 400

        logging.info(f"Received from Node.js proxy: '{user_input}'")
        
        # Get the response from the chatbot conversation chain
        response = conversation.predict(input=user_input)
        
        logging.info(f"Sending to Node.js proxy: '{response}'")

        # Return the response in JSON format
        return jsonify({"response": response})

    except Exception as e:
        logging.error(f"An error occurred in the chat endpoint: {e}", exc_info=True)
        return jsonify({"error": "An internal server error occurred."}), 500


# --- 5. Run the Flask Server ---
if __name__ == '__main__':
    
    app.run(port=5001, debug=True)
