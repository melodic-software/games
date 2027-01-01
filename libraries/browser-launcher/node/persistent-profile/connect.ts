/** To the browser whose DevToolsActivePort file says this. It fails where another program has the port. */
export function connectTo(port: number | string, path: string): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  return new Promise((resolve, reject) => {
    socket.onopen = () => resolve(socket);
    socket.onerror = () => reject(new Error("No browser answers there."));
  });
}

export const portFile = "DevToolsActivePort";
