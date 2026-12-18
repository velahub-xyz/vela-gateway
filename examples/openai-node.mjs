// npm i openai
// export VELA_API_KEY=vl-...   (from: vela keys add my-script)
import OpenAI from 'openai';

const client = new OpenAI({ baseURL: 'http://127.0.0.1:8377/v1', apiKey: process.env.VELA_API_KEY });

const reply = await client.chat.completions.create({
  model: 'deepseek/deepseek-v4.1-flash',
  messages: [{ role: 'user', content: 'Explain what a local AI gateway does, in one sentence.' }],
});
console.log(reply.choices[0].message.content);
