import { handleApiRequest, type WorkerEnv } from '../../worker';

export async function onRequest(context: { request: Request; env: WorkerEnv }): Promise<Response> {
  return handleApiRequest(context.request, context.env);
}
