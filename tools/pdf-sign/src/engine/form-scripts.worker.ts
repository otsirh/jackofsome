import { runForm, type Answer, type Question, type ScriptedForm } from './form-scripts.ts';

/** First comes the form, with the folder that the engine is in and its program. */
export type Order = { form: ScriptedForm; programs: string; program: ArrayBuffer } | { question: Question };
export type Reply = { answer: Answer } | { error: string };

const reply = (message: Reply) => postMessage(message);
let running: ReturnType<typeof runForm> | undefined;

self.onmessage = async ({ data }: MessageEvent<Order>) => {
  try {
    if ('question' in data) return reply({ answer: (await running!).ask(data.question) });
    // The engine fetches its program by itself, and only that. The page has it already, and the connection may be gone by now.
    self.fetch = async () => new Response(data.program, { headers: { 'Content-Type': 'application/wasm' } });
    running = runForm(data.form, data.programs);
    reply({ answer: (await running).opened });
  } catch (error) {
    reply({ error: String(error) });
  }
};
