export function ownsAiRequest(
  request: AbortController,
  workspace: string,
  currentRequest: AbortController | null,
  currentWorkspace: string,
) {
  return request === currentRequest && workspace === currentWorkspace;
}

export async function loadOwnedAiAudit<T>(
  requestRef: { current: AbortController | null },
  getWorkspace: () => string,
  load: (signal: AbortSignal) => Promise<T>,
  update: { loading: (value: boolean) => void; result: (value: T) => void; error: (error: unknown) => void },
) {
  requestRef.current?.abort();
  const request = new AbortController();
  const workspace = getWorkspace();
  requestRef.current = request;
  const owns = () => ownsAiRequest(request, workspace, requestRef.current, getWorkspace());
  update.loading(true);
  try {
    const result = await load(request.signal);
    if (owns()) update.result(result);
  } catch (error) {
    if (owns()) update.error(error);
  } finally {
    if (owns()) {
      requestRef.current = null;
      update.loading(false);
    }
  }
}
