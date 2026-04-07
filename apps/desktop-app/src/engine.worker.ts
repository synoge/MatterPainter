import { MatterPainterWorkerRuntime } from "@matterpainter/engine-worker";
import { type EngineWorkerRequest } from "@matterpainter/engine-worker";

const runtime = new MatterPainterWorkerRuntime();

self.onmessage = async (event: MessageEvent<EngineWorkerRequest>) => {
  const response = await runtime.handle(event.data);
  self.postMessage(response);
};
