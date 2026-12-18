// npm i ai @ai-sdk/openai-compatible
// export VELA_API_KEY=vl-...   (from: vela keys add my-app)
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText } from 'ai';

const vela = createOpenAICompatible({
  name: 'vela',
  baseURL: 'http://127.0.0.1:8377/v1',
  apiKey: process.env.VELA_API_KEY,
});

const { text } = await generateText({
  model: vela('deepseek/deepseek-v4.1-flash'),
  prompt: 'Explain what a local AI gateway does, in one sentence.',
});
console.log(text);
