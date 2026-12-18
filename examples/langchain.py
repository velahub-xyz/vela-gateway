# pip install langchain-openai
# export VELA_API_KEY=vl-...   (from: vela keys add my-chain)
import os

from langchain_openai import ChatOpenAI

llm = ChatOpenAI(
    base_url="http://127.0.0.1:8377/v1",
    api_key=os.environ["VELA_API_KEY"],
    model="z-ai/glm-5.3",
)
print(llm.invoke("Hello from LangChain").content)
