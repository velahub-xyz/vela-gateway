# pip install openai
# export VELA_API_KEY=vl-...   (from: vela keys add my-script)
import os

from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8377/v1", api_key=os.environ["VELA_API_KEY"])

reply = client.chat.completions.create(
    model="deepseek/deepseek-v4.1-flash",
    messages=[{"role": "user", "content": "Explain what a local AI gateway does, in one sentence."}],
)
print(reply.choices[0].message.content)

# Streaming works the same way
stream = client.chat.completions.create(
    model="z-ai/glm-5.3",
    messages=[{"role": "user", "content": "Count to five."}],
    stream=True,
)
for chunk in stream:
    if chunk.choices and chunk.choices[0].delta.content:
        print(chunk.choices[0].delta.content, end="", flush=True)
print()
