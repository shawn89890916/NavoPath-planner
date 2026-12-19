export function ownsAiRequest(
  request: AbortController,
  workspace: string,
  currentRequest: AbortController | null,
  currentWorkspace: string,
) {
  return request === currentRequest && workspace === currentWorkspace;
}
