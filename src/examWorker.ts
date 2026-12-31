import { compile } from "../shared/compile";
import { runExam } from "../shared/engine";

const reply = self.postMessage.bind(self);
self.onmessage = async (event: MessageEvent<string>) => {
  try {
    reply({ report: await runExam(compile(event.data)) });
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : String(error) });
  }
};
